"""Personalised station timing. Causal cheap-station cohort and feature models."""
from pathlib import Path
from types import SimpleNamespace
import argparse,json,sys,warnings
import numpy as np
import pandas as pd
from scipy.special import expit,logit as odds
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score,brier_score_loss
from threadpoolctl import threadpool_limits
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"phase4"))
from adaptive import (Data,GRADES,DEV,FOLDS,SEED,BASE,H,field,extra_features,fit_pair,predict,
                      model,logit,rolling,lag,oracle,policy_metric,purchase,paired,market_context)
from ablation import Expanded
warnings.filterwarnings("ignore",message="Mean of empty slice")
PROTOCOL=json.loads((Path(__file__).parent/"protocol.json").read_text())
NAMES=["local_near_cheapest_share180","local_near_cheapest_share60","local_comparable_days180",
       "own_days_since_jump","own_last_completed_cycle_gap","own_age_over_typical_gap",
       "own_days_since_meaningful_change","own_last_hike_size","own_mean_completed_gap3",
       "own_peer_follow_hazard180","own_peer_follow_samples180",
       "own_7d_rise_when_near_cheapest180","own_7d_save_when_near_cheapest180",
       "own_near_cheapest_mature_samples180","own_weekday_next_jump_rate180",
       "own_weekday_next_save_rate180","own_weekday_samples180",
       "peer_reset_without_own_hike","own_near_cheapest_streak"]
def require(ok,msg):
    if not ok:raise ValueError(msg)

def local_cohort(d):
    """All cohorts are defined only by information available on arrival day."""
    p=d.p;gap=field(d,"local_min_gap");count=field(d,"local_count")
    eligible=np.isfinite(p)&np.isfinite(gap)&(count>=5)
    near=eligible&(gap>=-2.001)
    n=np.stack([rolling(x.astype(np.float32),180,"sum",1) for x in eligible])
    a=np.stack([rolling(x.astype(np.float32),180,"sum",1) for x in near])
    share=np.divide(a,n,out=np.full_like(a,np.nan),where=n>0)
    cheap=(n>=60)&(share>=.60)
    return {"primary":cheap,"strict":(n>=60)&(share>=.80),
            "legacy":field(d,"own_cheap_share_180")>=.25,"share":share,"support":n,"eligible":eligible,"near":near}

def cycle_history(p):
    # Reset interval only learned when another jump is actually observed.
    # Unobserved days break a potential interval. No future end-of-cycle label.
    t,s=p.shape;prev=lag(p,1);delta=p-prev;ok=np.isfinite(delta);jump=ok&(delta>=9.999)
    meaningful=ok&(np.abs(delta)>=.999)
    out=np.full((t,s,6),np.nan,np.float32)
    last=np.full(s,-1,int);last_change=last.copy();last_gap=last.astype(np.float32);size=last_gap.copy()
    last_gap[:]=np.nan;size[:]=np.nan;gaps=np.full((3,s),np.nan,np.float32)
    broken=np.ones(s,bool)
    for day in range(t):
        broken |= ~ok[day]
        j=jump[day];duration=day-last
        completed=j&(last>=0)&~broken&(duration>=2)&(duration<=180)
        if completed.any():
            gaps[:,completed]=np.roll(gaps[:,completed],1,axis=0)
            gaps[0,completed]=duration[completed];last_gap[completed]=duration[completed]
        last[j]=day;size[j]=delta[day,j];broken[j]=False
        last_change[meaningful[day]]=day
        age=np.where((last>=0)&~broken,day-last,np.nan)
        typ=np.nanmean(gaps,axis=0)
        val=[age,last_gap,np.divide(age,typ,out=np.full(s,np.nan),where=typ>0),
             np.where(last_change>=0,day-last_change,np.nan),size.copy(),typ]
        out[day]=np.stack(val,axis=-1)
    return out

def station_features(d,c):
    """19 station-specific features, in addition to Phase 4's 69 features."""
    out=[]
    breadth=field(d,"local_breadth");own_above=field(d,"own_above_low_7")
    for g,p in enumerate(d.p):
        near=c["near"][g];eligible=c["eligible"][g];n60=rolling(eligible.astype(np.float32),60,"sum",1)
        sh60=np.divide(rolling(near.astype(np.float32),60,"sum",1),n60,out=np.full_like(p,np.nan),where=n60>0)
        hist=cycle_history(p)
        prev=lag(p,1);change=p-prev;ok=np.isfinite(change);jump=ok&(change>=9.999);save=ok&(change<=-2.999)
        follow=ok&(lag(breadth[g],1)>=.10)&(lag(own_above[g],1)<9.999)
        follow_n=rolling(follow.astype(np.float32),180,"sum",1)
        follow_j=rolling((follow&jump).astype(np.float32),180,"sum",1)
        # Smooth rare events rather than report 0 or 100% from a few observations.
        follow_rate=(follow_j+1)/(follow_n+20)
        # 7-day labels already matured at current close, conditioned on a
        # historically cheap quote AT THE START of that seven-day window.
        high=rolling(p,7,"max");low=rolling(p,7,"min");start=lag(p,7)
        valid7=np.isfinite(start)&np.isfinite(high)&np.isfinite(low)
        wasnear=lag(near.astype(np.float32),7)==1
        m=valid7&wasnear
        n=rolling(m.astype(np.float32),180,"sum",1)
        j=rolling((m&(high-start>=9.999)).astype(np.float32),180,"sum",1)
        s=rolling((m&(start-low>=2.999)).astype(np.float32),180,"sum",1)
        rise_rate=(j+2)/(n+15);save_rate=(s+3)/(n+15)
        # Event from yesterday to today teaches yesterday's weekday risk.
        dow=np.asarray(d.dates.dayofweek)
        weekday_n=np.zeros_like(p);weekday_r=np.zeros_like(p);weekday_s=np.zeros_like(p)
        for day in range(7):
            past=(dow-1)%7==day
            m=ok&past[:,None]
            nn=rolling(m.astype(np.float32),180,"sum",1)
            jj=rolling((m&jump).astype(np.float32),180,"sum",1)
            ss=rolling((m&save).astype(np.float32),180,"sum",1)
            today=dow==day
            weekday_n[today]=nn[today];weekday_r[today]=(jj[today]+.5)/(nn[today]+10)
            weekday_s[today]=(ss[today]+1.5)/(nn[today]+10)
        reset_without=(breadth[g]>=.10)&(own_above[g]<9.999)&np.isfinite(p)
        streak=np.zeros_like(p)
        for t in range(len(p)):
            streak[t]=np.where(near[t],(streak[t-1] if t else 0)+1,0)
        parts=[c["share"][g],sh60,c["support"][g],*(hist[:,:,i] for i in range(6)),
               follow_rate,follow_n,rise_rate,save_rate,n,weekday_r,weekday_s,weekday_n,
               np.where(np.isfinite(breadth[g])&np.isfinite(own_above[g]),reset_without,np.nan),streak]
        out.append(np.stack(parts,axis=-1).astype(np.float32))
    result=np.stack(out);require(result.shape[-1]==len(NAMES),"feature schema mismatch")
    return result

def fit_specialist(d,rich,cheap,fe,cs,ce):
    ix=d.sample(d.scope(str(d.dates[0].date()),fe),150000,SEED)
    ci=d.sample(d.scope(cs,ce),70000,SEED+1)
    h=np.random.default_rng(SEED).integers(1,8,len(ix))
    x=rich.feat(ix,h)
    w=np.where(cheap.reshape(-1)[ix],3.,1.)
    cw=np.where(cheap.reshape(-1)[ci],3.,1.)
    out={}
    for k in ("rise","save"):
        m=model("logistic")
        m.fit(x,d.labels(k,ix,h),logisticregression__sample_weight=w)
        c=[]
        for horizon in range(1,8):
            clf=LogisticRegression(C=10,max_iter=100)
            clf.fit(logit(m.predict_proba(rich.feat(ci,horizon))[:,1]),d.labels(k,ci,horizon),sample_weight=cw)
            c.append(clf)
        out[k]=(m,c)
    return out

def site_offsets(d,rich,fit,cs,ce):
    """Shrunk station intercepts learned from prior held-out calibration days."""
    ci=d.sample(d.scope(cs,ce),70000,SEED+1)
    g,_,s=np.unravel_index(ci,d.shape);site=g*d.shape[2]+s;ng=d.shape[0]*d.shape[2]
    counts=np.bincount(site,minlength=ng)
    offsets={}
    for k,(m,cal) in fit.items():
        vals=[]
        for h in range(1,8):
            p=cal[h-1].predict_proba(logit(m.predict_proba(rich.feat(ci,h))[:,1]))[:,1]
            y=d.labels(k,ci,h)
            yy=np.bincount(site,weights=y,minlength=ng);pp=np.bincount(site,weights=p,minlength=ng)
            obs=(yy+.5)/(counts+1);pred=(pp+.5)/(counts+1)
            delta=np.clip(odds(obs)-odds(pred),-1.25,1.25)*counts/(counts+120)
            vals.append(delta.reshape(d.shape[0],d.shape[2]))
        offsets[k]=np.stack(vals).astype(np.float32)
    return offsets

def correct_site(pred,offsets):
    return {k:np.maximum.accumulate(np.where(np.isfinite(v),expit(odds(np.clip(v,1e-5,1-1e-5))+
                 offsets[k][:,:,None,:]),np.nan).astype(np.float32),axis=0) for k,v in pred.items()}

def buy(p,remain,lag,params):
    th,wl,ws=params
    save=p["save"][remain-1,:,lag:];rise=p["rise"][remain-1,:,lag:];soon=p["rise"][0,:,lag:]
    return (save-wl*rise-ws*soon<=th)|~np.isfinite(save)|~np.isfinite(rise)|~np.isfinite(soon)

def route(z,base,alt,cheap,h,params):
    """Use personalised decision only when the station qualifies *today*."""
    p=z.p;paid=np.full_like(p,np.nan);delay=np.full(p.shape,-1,np.int8)
    for lagday in range(h+1):
        rem=h-lagday;tail=p.shape[1]-lagday
        if rem==0:action=np.ones((p.shape[0],tail,p.shape[2]),bool)
        else:action=np.where(cheap[:,lagday:],buy(alt,rem,lagday,params),buy(base,rem,lagday,BASE))
        dest=paid[:,:tail];ds=delay[:,:tail];sel=(ds<0)&action
        dest[sel]=p[:,lagday:][sel];ds[sel]=lagday
    return paid,delay

def measures(z,actions,scope):
    result={}
    for h in H:
        m=policy_metric(z,*actions[h],scope,h)
        op=oracle(z,h)
        for g,grade in enumerate(GRADES):
            sc=scope[g];v=actions[h][0][g][sc];reg=v-op[g][sc]
            m[grade]["within_point1"]=float((reg<=.1001).mean())
            m[grade]["distinct_stations"]=int(sc.any(0).sum())
        result[str(h)]=m
    return result

def objective(m):
    return float(np.mean([v["regret"]+10*v["expensive10"] for h in H for v in m[str(h)].values()]))

def station_comparison(z,base,alt,scope,h=7):
    out={}
    for g,grade in enumerate(GRADES):
        n=scope[g].sum(0);eligible=n>=30
        diff=np.where(scope[g],alt[h][0][g]-base[h][0][g],0)
        delta=np.divide(diff.sum(0),n,out=np.zeros_like(n,dtype=float),where=n>0)
        x=delta[eligible]
        out[grade]={"sites_min30":int(eligible.sum()),"mean_station_delta":float(x.mean()) if len(x) else None,
                   "improved_sites":int((x<-.001).sum()),"worse_sites":int((x>.001).sum()),"same_sites":int((np.abs(x)<=.001).sum())}
    return out

def prob_metrics(z,p,scope):
    row={}
    for g,grade in enumerate(GRADES):
        row[grade]={}
        for k,v in p.items():
            row[grade][k]={}
            for h in (1,3,5,7):
                m=scope[g];y=getattr(z,k)[g,h-1][m];pr=v[h-1,g][m]
                require(np.isfinite(pr).all(),"nonfinite price forecast")
                ece=0.
                for a in np.linspace(0,.9,10):
                    sel=(pr>=a)&((pr<a+.1) if a<.899 else (pr<=1))
                    if sel.any():ece+=sel.sum()*abs(float(pr[sel].mean()-y[sel].mean()))
                row[grade][k][str(h)]={"n":int(len(y)),"ap":float(average_precision_score(y,pr)),
                    "brier":float(brier_score_loss(y,pr)),"ece":float(ece/len(y)),"base_rate":float(y.mean())}
    return row

def slice_data(d,start,end,cohorts):
    idx=np.where(d.dates_mask(start,end))[0];i,j=idx[0],idx[-1]+1
    z=SimpleNamespace(p=d.p[:,i:j],complete=d.complete[:,i:j],rise=d.rise[:,:,i:j],save=d.save[:,:,i:j],
        dates=d.dates[i:j],shape=d.p[:,i:j].shape)
    scope=d.scope(start,end)[:,i:j]
    groups={"all":scope}
    for k in ("primary","strict","legacy"):groups[k]=scope&cohorts[k][:,i:j]
    return z,groups,i,j

def slice_pred(p,i,j):return {k:v[:,:,i:j].copy() for k,v in p.items()}

def named_case(d,z,scope,cheap,base,alt):
    # This station was named by the user before the experiment, so no
    # retrospective cherry-picking. Report only if all grade windows exist.
    where=np.where(d.sites=="61401545")[0]
    if not len(where):return {}
    s=where[0];m=scope.copy();mask=np.zeros_like(m);mask[:,:,s]=m[:,:,s]
    if not all(mask[g].any() for g in range(2)):return {}
    return {"station_id":"61401545","name":"Freedom Fuels Mt Gravatt",
            "primary_cheap_arrivals":{grade:int((mask[g]&cheap[g]).sum()) for g,grade in enumerate(GRADES)},
            "phase4":measures(z,base,mask),"candidate":measures(z,alt,mask)}

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--data",type=Path,default=Path(".data/phase2"))
    p.add_argument("--out",type=Path,default=Path(".data/phase5/results.json"));a=p.parse_args();a.out.parent.mkdir(parents=True,exist_ok=True)
    d=Data(a.data);c=local_cohort(d);x=extra_features(d);station=station_features(d,c)
    baseline=Expanded(d,x);rich=Expanded(d,np.concatenate([x,station],axis=-1))
    recorded=json.loads((ROOT/"phase4/results/ablation.json").read_text())
    result={"protocol":PROTOCOL,"station_features":NAMES,"development":{},"folds":{}}
    locked=None
    def write():a.out.write_text(json.dumps(result,indent=2,allow_nan=False)+"\n")
    with threadpool_limits(limits=4):
        for year,fe,cs,ce,start,end in [("development","2022-12-31","2023-01-01","2023-04-30",*DEV)]+FOLDS:
            dev=year=="development";print("START",year,flush=True)
            z,groups,i,j=slice_data(d,start,end,c);cheap=c["primary"][:,i:j]
            # Exact stable Phase 4 ablation comparator.
            with threadpool_limits(limits=2):
                m,_=fit_pair(baseline,"logistic",fe,cs,ce);raw=predict(baseline,m,start,end);del m
            b=slice_pred(raw,i,j);del raw
            ba={h:purchase(z,b,h,BASE) for h in H}
            reference=recorded["periods"][year]["annual_plus_regime"]
            recomputed={str(h):policy_metric(z,*ba[h],groups["all"],h) for h in H}
            if recomputed!=reference:
                print("COMPARATOR DIFFERENCES",[(h,g,k,recomputed[h][g][k],reference[h][g][k]) for h in reference for g in GRADES for k in reference[h][g] if recomputed[h][g][k]!=reference[h][g][k]],flush=True)
                raise ValueError("Phase 4 comparator did not reproduce exactly: "+year)
            fit,_=fit_pair(rich,"logistic",fe,cs,ce)
            raw=predict(rich,fit,start,end);pp=slice_pred(raw,i,j);del raw
            offsets=site_offsets(d,rich,fit,cs,ce);sp=correct_site(pp,offsets);del fit
            fit=fit_specialist(d,rich,c["primary"],fe,cs,ce)
            wp=slice_pred(predict(rich,fit,start,end),i,j);del fit
            print("fitted personalised heads",year,flush=True)
            model_preds={"phase4":b,"phase4_policy":b,"pooled":pp,"station_calibrated":sp,"cheap_weighted":wp}
            families={};actions={}
            for name,pred in model_preds.items():
                candidates=[]
                choices=[BASE] if name=="phase4" else (PROTOCOL["policies"] if dev else [locked["params"][name]])
                for param in choices:
                    act=ba if name=="phase4" else {h:route(z,b,pred,cheap,h,param) for h in H}
                    mm=measures(z,act,groups["primary"]);candidates.append((objective(mm),param,act,mm))
                _,param,act,m=min(candidates,key=lambda v:v[0])
                families[name]={"params":param,"objective":objective(m),"groups":{k:measures(z,act,mask) for k,mask in groups.items()}}
                if dev:families[name]["trials"]=[{"params":v[1],"objective":v[0]} for v in candidates]
                actions[name]=act
            if dev:
                family=min(families,key=lambda k:families[k]["objective"])
                locked={"family":family,"params":{k:v["params"] for k,v in families.items()}}
                result["locked"]=locked
            selected=actions[locked["family"]]
            row={"start":start,"end":end,"scopes":{k:{g:{"n":int(mask[n].sum()),"stations":int(mask[n].any(0).sum())} for n,g in enumerate(GRADES)} for k,mask in groups.items()},
                 "families":families,"paired_7d_primary":{name:paired(z,act[7][0],ba[7][0],groups["primary"]) for name,act in actions.items() if name!="phase4"},
                 "station_equal_weight":{name:station_comparison(z,ba,act,groups["primary"]) for name,act in actions.items() if name!="phase4"},
                 "primary_probability_metrics":{name:prob_metrics(z,pred,groups["primary"]) for name,pred in model_preds.items() if name!="phase4_policy"},
                 "named_case":named_case(d,z,groups["all"],cheap,ba,selected)}
            if dev:result["development"]=row
            else:result["folds"][year]=row
            write();print("RESULT",year,{k:round(v["objective"],4) for k,v in families.items()},"LOCK",locked,flush=True)
            del actions,model_preds,pp,sp,wp,b
    print("FINISHED",a.out,flush=True)
if __name__=="__main__":main()
