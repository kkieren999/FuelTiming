"""Point-in-time adaptive market intelligence. Never use an immature outcome."""
from pathlib import Path
from types import SimpleNamespace
import argparse,json,sys
import numpy as np
import pandas as pd
from scipy.special import expit,logit as odds
from sklearn.linear_model import LogisticRegression
from threadpoolctl import threadpool_limits
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"phase2"))
sys.path.insert(0,str(ROOT/"phase3"))
from train import (Data,GRADES,DEV,FOLDS,SEED,fit_pair,predict,model,logit,
                   purchase,policy_metric,oracle,prediction_metrics,alert_stats)
from features import rolling,lag
from challenger import portable_forecasts
import warnings
warnings.filterwarnings("ignore",message="All-NaN slice encountered")
PROTOCOL=json.loads((Path(__file__).parent/"protocol.json").read_text())
PC=PROTOCOL["candidates"]
H=(3,5,7)
BASE=[0,1,3]
def require(condition,msg):
    if not condition:raise ValueError(msg)

def past_sum(a,window,delay=8):
    """a is [grade, date, ...]. At t only use inclusive t-delay and older."""
    a=np.asarray(a,dtype=np.float64)
    cs=np.concatenate([np.zeros_like(a[:,:1]),np.cumsum(a,axis=1)],axis=1)
    end=np.maximum(0,np.arange(a.shape[1])-delay+1)
    start=np.maximum(0,end-window)
    return cs[:,end]-cs[:,start]

def field(d,name):
    return d.X[...,list(d.names).index(name)]

def market_context(d):
    # Region-wide direction, including rapid, broad repricing. Low-price/regular
    # station type is based solely on its trailing 180-day observed behaviour.
    b=field(d,"other_breadth")
    trend=field(d,"median_change_7")
    broad=field(d,"other_reversal")
    regime=np.where((b>=.10)|(trend>=5),2,np.where((trend<=-5)|(broad>=.10),1,0))
    cheap=(field(d,"own_cheap_share_180")>=.25).astype(np.int8)
    return (regime*2+cheap).astype(np.int8)

def extra_features(d):
    """Eight extra causal regime signals per grade and site."""
    fs=[]
    for p in d.p:
        med=np.nanmedian(p,axis=1).astype(np.float32)[:,None]
        change=med-lag(med,1)
        # trailing realized 7-day outcomes are defined by yesterday or earlier,
        # not the forward label at today's date.
        prev=lag(p,7);hi=rolling(p,7,"max");lo=rolling(p,7,"min")
        complete=np.isfinite(prev)&np.isfinite(hi)&np.isfinite(lo)
        rise=np.where(complete,(hi-prev>=9.999).astype(np.float32),np.nan)
        save=np.where(complete,(prev-lo>=2.999).astype(np.float32),np.nan)
        vals=[med-lag(med,28),rolling(np.abs(change),14,"mean",7),
              rolling(np.abs(change),60,"mean",20),
              rolling(np.nanmean(rise,axis=1)[:,None],28,"mean",7),
              rolling(np.nanmean(save,axis=1)[:,None],28,"mean",7),
              rolling(rise,42,"mean",10),rolling(save,42,"mean",10),
              rolling(p-lag(p,1),14,"mean",7)]
        fs.append(np.stack([np.broadcast_to(v,p.shape) for v in vals],axis=-1).astype(np.float32))
    return np.stack(fs)

class Extended:
    def __init__(self,d,extra):
        self.d=d;self.extra=extra.reshape(-1,extra.shape[-1])
    def __getattr__(self,key):return getattr(self.d,key)
    def feat(self,ix,h):
        return np.column_stack([self.d.Xflat[ix],self.extra[ix],np.broadcast_to(h,(len(ix),)).astype(np.float32)])

def rolling_forecast(d,extra,start,end):
    cfg=PC["rolling"];z=Extended(d,extra)
    out={k:np.full((7,)+d.shape,np.nan,np.float32) for k in ("rise","save")}
    updates=[]
    first,last=pd.Timestamp(start),pd.Timestamp(end)
    for t in pd.date_range(first,last,freq=f"{cfg['refit_days']}D"):
        # Calibration through yesterday; scope() enforces seven-day maturity.
        ce=t-pd.Timedelta(days=1)
        cs=ce-pd.Timedelta(days=cfg["calibration_days"]-1)
        fe=cs-pd.Timedelta(days=1)
        fs=fe-pd.Timedelta(days=cfg["fit_days"]-1)
        ix=d.sample(d.scope(fs,fe),cfg["fit_rows"],SEED)
        ci=d.sample(d.scope(cs,ce),cfg["calibration_rows"],SEED+1)
        h=np.random.default_rng(SEED).integers(1,8,len(ix));x=z.feat(ix,h)
        _,days,_=np.unravel_index(ix,d.shape)
        weights=np.exp2(-(fe-d.dates[days]).days.to_numpy()/cfg["recency_half_life_days"])
        e=min(t+pd.Timedelta(days=cfg["refit_days"]-1),last)
        px=np.flatnonzero(np.isfinite(d.p)&d.dates_mask(t,e)[None,:,None])
        for k in out:
            m=model("logistic")
            m.fit(x,d.labels(k,ix,h),logisticregression__sample_weight=weights)
            for horizon in range(1,8):
                cal=LogisticRegression(C=10,max_iter=100)
                cy=d.labels(k,ci,horizon)
                if len(np.unique(cy))<2:raise ValueError("insufficient calibration classes")
                cal.fit(logit(m.predict_proba(z.feat(ci,horizon))[:,1]),cy)
                pr=cal.predict_proba(logit(m.predict_proba(z.feat(px,horizon))[:,1]))[:,1]
                out[k][horizon-1].reshape(-1)[px]=pr
        updates.append({"decision":str(t.date()),"fit_start":str(fs.date()),"fit_end":str(fe.date()),
                        "cal_start":str(cs.date()),"cal_end":str(ce.date()),"fit_n":len(ix),"cal_n":len(ci)})
        print("Rolling refit",str(t.date()),len(ix),len(ci),flush=True)
    return {k:np.maximum.accumulate(v,axis=0) for k,v in out.items()},updates

def sliced(d,pred,start,end,context):
    idx=np.where(d.dates_mask(start,end))[0];i,j=idx[0],idx[-1]+1
    z=SimpleNamespace(p=d.p[:,i:j],complete=d.complete[:,i:j],rise=d.rise[:,:,i:j],
                      save=d.save[:,:,i:j],schedule=d.schedule[:,i:j],lead=d.lead[:,i:j],
                      dates=d.dates[i:j],shape=d.p[:,i:j].shape)
    return z,{k:v[:,:,i:j].copy() for k,v in pred.items()},context[:,i:j],i,j

def correction(y,p,valid,context,window,strength):
    """Empirical-Bayes log-odds correction by grade, context, probability and station.

    Day t's calibration only sees complete outcomes from t-8 and older. Counts
    shrink local corrections toward grade baseline; cap shifts to avoid
    extreme extrapolation. No predictions are changed when no history exists.
    """
    v=valid&np.isfinite(p)
    residual_y=np.where(v,y,0);residual_p=np.where(v,p,0)
    def stat(mask,station=False):
        axis=() if station else (2,)
        n=past_sum(np.sum(mask,axis=axis),window)
        a=past_sum(np.sum(np.where(mask,residual_y,0),axis=axis),window)
        b=past_sum(np.sum(np.where(mask,residual_p,0),axis=axis),window)
        # Jeffreys pseudocount + clipping prevents explosive rare-event offsets.
        def prob(s):return np.clip((s+.5)/(n+1),1e-5,1-1e-5)
        return n,np.clip(odds(prob(a))-odds(prob(b)),-1.5,1.5)
    n,g=stat(v);g=g*n/(n+1500);delta=np.broadcast_to(g[...,None],p.shape).copy()
    buckets=np.digitize(np.nan_to_num(p,nan=-1),[.05,.20,.50,.80])
    # Bucket + market regime + whether this is a historically cheap station.
    for group in range(6):
        for bucket in range(5):
            select=(context==group)&(buckets==bucket)
            n,adj=stat(v&select);w=n/(n+1000)
            adj=(1-w)*g+w*adj
            delta=np.where(select,adj[...,None],delta)
    n,s=stat(v,True);w=n/(n+60)
    delta=(1-w)*delta+w*s
    corrected=expit(odds(np.clip(p,1e-5,1-1e-5))+strength*delta)
    return np.where(np.isfinite(p),corrected,np.nan).astype(np.float32)

def recalibrate(z,base,context,cfg):
    out={}
    for k,v in base.items():
        adj=np.stack([correction(getattr(z,k)[:,h],v[h],z.complete,context,cfg["window"],cfg["strength"]) for h in range(7)])
        out[k]=np.maximum.accumulate(adj,axis=0)
    return out

def purchases(z,pp,params=BASE):
    return {h:purchase(z,pp,h,params) for h in H}

def measures(z,actions,scope):
    return {str(h):policy_metric(z,*actions[h],scope,h) for h in H}

def objective(metrics):
    return float(np.mean([v["regret"]+10*v["expensive10"] for h in H for v in metrics[str(h)].values()]))

def expert_actions(z,experts,context,cfg):
    """Select a policy at the start of each wait session and commit to it.

    Fit expert selection on matured historical differences in realized prices.
    Do not select today's expert using its future outcome, or switch a
    historical transaction midway based on knowing which expert later wins.
    """
    actions={};usage={};history={}
    names=list(experts);window=cfg["window"]
    for h in H:
        base=experts["phase2"][h][0]
        select=np.zeros(z.p.shape,np.int16)
        best=np.zeros(z.p.shape,np.float32)
        valid=z.complete&np.isfinite(base)
        # Current result arrays are counterfactual replay costs. Before
        # aggregation all immature current and future arrivals are excluded
        # via past_sum's strict maturity lag.
        for k,name in enumerate(names[1:],1):
            paid=experts[name][h][0]
            ok=valid&np.isfinite(paid)
            diff=(paid-base)+10*((paid-z.p>=9.999).astype(np.float32)-(base-z.p>=9.999).astype(np.float32))
            diff=np.where(ok,diff,0)
            n=past_sum(ok.sum(axis=2),window);total=past_sum(diff.sum(axis=2),window)
            g=total/(n+1500)
            score=np.broadcast_to(g[...,None],z.p.shape).copy()
            for group in range(6):
                m=context==group
                nn=past_sum((ok&m).sum(axis=2),window);ss=past_sum(np.where(m,diff,0).sum(axis=2),window)
                adjusted=(ss+1000*g)/(nn+1000)
                score=np.where(m,adjusted[...,None],score)
            if cfg["station"]:
                nn=past_sum(ok,window);ss=past_sum(diff,window)
                score=(ss+60*score)/(nn+60)
            change=(score<best)&(score<-cfg["margin_c"])
            best=np.where(change,score,best);select=np.where(change,k,select)
        paid=np.empty_like(z.p);delay=np.empty(z.p.shape,np.int8)
        for k,name in enumerate(names):
            m=select==k;paid[m]=experts[name][h][0][m];delay[m]=experts[name][h][1][m]
        actions[h]=(paid,delay);history[h]=select
        usage[str(h)]={name:int(((select==k)&z.complete).sum()) for k,name in enumerate(names)}
    return actions,usage,history

def paired(z,cand,base,scope):
    """Market-wide paired contiguous 42-day block bootstrap; descriptive."""
    rng=np.random.default_rng(SEED);ret={}
    for g,grade in enumerate(GRADES):
        ds=np.where(scope[g].any(1))[0];blocks=[]
        p=z.p[g];a=cand[g];b=base[g]
        for t in range(ds[0],ds[-1]+1,42):
            m=scope[g,t:t+42];x=a[t:t+42][m];y=b[t:t+42][m];start=p[t:t+42][m]
            if len(x):blocks.append([len(x),np.sum(x-y),np.sum((x-start>=9.999).astype(int)-(y-start>=9.999).astype(int))])
        blocks=np.array(blocks);v=[]
        for _ in range(1000):
            s=blocks[rng.integers(0,len(blocks),len(blocks))].sum(0);v.append(s[1:]/s[0])
        lo,hi=np.quantile(v,[.025,.975],axis=0)
        ret[grade]={"blocks":len(blocks),"regret_difference_ci":[float(lo[0]),float(hi[0])],"costly_wait_difference_ci":[float(lo[1]),float(hi[1])]}
    return ret

def slice_prediction(p,i,j):return {k:v[:,:,i:j].copy() for k,v in p.items()}

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--data",type=Path,default=Path(".data/phase2"));p.add_argument("--out",type=Path,default=Path(".data/phase4/results.json"))
    a=p.parse_args();a.out.parent.mkdir(parents=True,exist_ok=True)
    d=Data(a.data);context=market_context(d);extra=extra_features(d)
    artifact=json.loads((ROOT/"phase2/results/replay-model-2026.json").read_text())
    require(artifact["policy_params"]==BASE,"baseline parameters changed")
    result={"protocol":PROTOCOL,"context_names":["normal/regular","normal/cheap","falling/regular","falling/cheap","rising/regular","rising/cheap"],
            "development":{},"folds":{}}
    def save():a.out.write_text(json.dumps(result,indent=2,allow_nan=False)+"\n")
    periods=[("development","2022-12-31","2023-01-01","2023-04-30",*DEV)]+FOLDS
    locked=None
    with threadpool_limits(limits=4):
        for year,fe,cs,ce,start,end in periods:
            dev=year=="development";print("START",year,flush=True)
            if year=="2026":raw=portable_forecasts(d,artifact,start,end)
            else:
                m,_=fit_pair(d,"logistic",fe,cs,ce);raw=predict(d,m,start,end);del m
            z,base,ctx,i,j=sliced(d,raw,start,end,context);del raw
            scope=d.scope(start,end)[:,i:j];base_act=purchases(z,base)
            rolling_p,updates=rolling_forecast(d,extra,start,end);rp=slice_prediction(rolling_p,i,j);del rolling_p
            roll_act=purchases(z,rp)
            b=measures(z,base_act,scope);r=measures(z,roll_act,scope)
            row={"start":start,"end":end,"scope":{g:int(scope[k].sum()) for k,g in enumerate(GRADES)},
                 "phase2":b,"rolling":r,"rolling_updates":updates}
            # Select just one calibration variant on development; lock it for all evaluations.
            cchoices=[]
            for cfg in (PC["calibration"] if dev else [locked["calibration"]]):
                cp=recalibrate(z,base,ctx,cfg);ca=purchases(z,cp);cm=measures(z,ca,scope)
                cchoices.append((objective(cm),cfg,cm,cp,ca))
            _,cc,cm,cp,ca=min(cchoices,key=lambda x:x[0])
            row["calibrated"]=cm
            if dev:row["calibration_trials"]=[{"objective":v[0],"config":v[1],"metrics":v[2]} for v in cchoices]
            # Expert pool contains the fixed Phase 2 rule and variants plus the
            # two adaptively generated predictions; no test-period hyperparameter tuning.
            experts={"phase2":base_act}
            for name,param in PC["fixed_experts"].items():
                if name=="phase2":continue
                experts[name]={h:(z.p.copy(),np.zeros(z.p.shape,np.int8)) for h in H} if param is None else purchases(z,base,param)
            experts.update(calibrated=ca,rolling=roll_act)
            row["fixed_experts"]={name:measures(z,v,scope) for name,v in experts.items() if name not in ("phase2","calibrated","rolling")}
            echoices=[]
            for cfg in (PC["expert"] if dev else [locked["expert"]]):
                ea,_,history=expert_actions(z,experts,ctx,cfg);em=measures(z,ea,scope)
                echoices.append((objective(em),cfg,em,ea,history))
            _,ec,em,ea,history=min(echoices,key=lambda x:x[0]);row["expert"]=em
            row["expert_usage"]={str(h):{name:{grade:int(((history[h][g]==k)&scope[g]).sum()) for g,grade in enumerate(GRADES)}
                for k,name in enumerate(experts)} for h in H}
            if dev:
                row["expert_trials"]=[{"objective":v[0],"config":v[1],"metrics":v[2]} for v in echoices]
                family=min(("phase2","calibrated","rolling","expert"),key=lambda f:objective(row[f]))
                locked={"family":family,"calibration":cc,"expert":ec}
                result["locked"]=locked
            row["objectives"]={name:objective(row[name]) for name in ("phase2","calibrated","rolling","expert")}
            row["paired_vs_phase2_7d"]={name:paired(z,act[7][0],base_act[7][0],scope) for name,act in (("calibrated",ca),("rolling",roll_act),("expert",ea))}
            row["probability_metrics"]={name:prediction_metrics(z,p,scope) for name,p in (("phase2",base),("calibrated",cp),("rolling",rp))}
            row["regimes"]={}
            for label,rc in (("normal",0),("falling",1),("rising",2)):
                mask=scope&((ctx//2)==rc)
                if all(mask[g].any() for g in range(len(GRADES))):
                    row["regimes"][label]={name:policy_metric(z,*act[7],mask,7) for name,act in (("phase2",base_act),("calibrated",ca),("rolling",roll_act),("expert",ea))}
            (result["development"] if dev else result["folds"])[year]=row
            save()
            print("RESULT",year,row["objectives"],"LOCK",locked,flush=True)
            del base,rp,cp,experts,cchoices,echoices,ea,base_act,ca,roll_act
    print("FINISHED",a.out,flush=True)
if __name__=="__main__":main()
