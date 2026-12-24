"""Short-horizon decision and risk backtest (1–5 daily closes)."""
from pathlib import Path
import argparse,json,sys
import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score,brier_score_loss
from threadpoolctl import threadpool_limits
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"phase5"))
from personalized import (Data,GRADES,DEV,FOLDS,SEED,BASE,Expanded,extra_features,local_cohort,station_features,
                          fit_pair,predict,model,logit,route,purchase,policy_metric,oracle,paired,
                          slice_data,slice_pred,station_comparison)
from direct_cost import wait_outcome
H=tuple(range(1,6))
PC=json.loads((Path(__file__).parent/"protocol.json").read_text())
def require(ok,msg):
    if not ok:raise ValueError(msg)
def teacher(d,base,c,fe,cs,ce,start,end):
    # Identical numerical recipe to Phase 4/5.
    with threadpool_limits(limits=2):
        fit,_=fit_pair(base,"logistic",fe,cs,ce);p=predict(base,fit,start,end)
    z,groups,i,j=slice_data(d,start,end,c);b=slice_pred(p,i,j)
    acts={0:(z.p.copy(),np.zeros(z.p.shape,np.int8))}
    acts.update({h:purchase(z,b,h,BASE) for h in range(1,8)})
    return z,groups,i,j,acts,b

def measures(z,acts,scope):
    row={}
    for h in H:
        m=policy_metric(z,*acts[h],scope,h);op=oracle(z,h)
        for g,grade in enumerate(GRADES):
            sel=scope[g];reg=acts[h][0][g][sel]-op[g][sel]
            m[grade]["within_point1"]=float((reg<=.1001).mean())
            m[grade]["distinct_stations"]=int(sel.any(0).sum())
        row[str(h)]=m
    return row
def objective(m,penalty=20):
    return float(np.mean([v["regret"]+penalty*v["expensive10"] for h in H for v in m[str(h)].values()]))

def wait_decision(z,teacher_acts,value,cheap,threshold,risk=None,risk_cap=1):
    out={}
    for h in H:
        wp,wd=wait_outcome(z,teacher_acts,h)
        wait=cheap&np.isfinite(value[h-1])&(value[h-1]<=threshold)
        if risk is not None:wait &= np.isfinite(risk[h-1])&(risk[h-1]<=risk_cap)
        buy=cheap&~wait
        out[h]=(np.where(wait,wp,np.where(buy,z.p,teacher_acts[h][0])),
                np.where(wait,wd,np.where(buy,0,teacher_acts[h][1])).astype(np.int8))
    return out

def regressor():
    return HistGradientBoostingRegressor(max_iter=100,learning_rate=.075,max_leaf_nodes=24,min_samples_leaf=70,
                   l2_regularization=2,max_bins=63,early_stopping=False,random_state=SEED)

def fit_cost_models(d,rich,ready,delta,cheap):
    ix=d.sample(ready,150000,SEED);g,t,s=np.unravel_index(ix,d.shape)
    w=np.where(cheap.reshape(-1)[ix],2.,1.)
    out={}
    for name,highest,penalty in (("phase5_direct",7,10),("short_direct",5,10),("signed",5,0)):
        h=np.random.default_rng(SEED).integers(1,highest+1,len(ix));v=delta[h-1,g,t,s]
        require(np.isfinite(v).all(),"teacher outcome missing")
        y=(v+penalty*(v>=9.999)).astype(np.float32);m=regressor();m.fit(rich.feat(ix,h),y,sample_weight=w);out[name]=m
    # Probability of ACTUALLY paying 10c more after wait-one-then-teacher.
    # Calibrate on the last 90 prior calendar days, never current fold.
    latest=d.dates[np.where(ready.any(axis=(0,2)))[0][-1]]
    cut=latest-pd.Timedelta(days=90)
    fi=d.sample(ready&(np.asarray(d.dates<=cut-pd.Timedelta(days=7))[None,:,None]),150000,SEED)
    ci=d.sample(ready&(np.asarray(d.dates>cut)[None,:,None]),50000,SEED+1)
    require(len(fi)>0 and len(ci)>0,"missing risk calibration split")
    h=np.random.default_rng(SEED).integers(1,6,len(fi));g,t,s=np.unravel_index(fi,d.shape)
    m=model("boosted_expanding")
    m.fit(rich.feat(fi,h),delta[h-1,g,t,s]>=9.999,sample_weight=np.where(cheap.reshape(-1)[fi],2.,1.))
    gg,tt,ss=np.unravel_index(ci,d.shape);cc=[]
    for h in H:
        y=delta[h-1,gg,tt,ss]>=9.999
        require(len(np.unique(y))==2,"risk calibration only one class")
        cal=LogisticRegression(C=10,max_iter=100);cal.fit(logit(m.predict_proba(rich.feat(ci,h))[:,1]),y,
                  sample_weight=np.where(cheap.reshape(-1)[ci],2.,1.));cc.append(cal)
    out["risk"]=(m,cc)
    return out,{"fit_cost_n":len(ix),"risk_fit_n":len(fi),"risk_cal_n":len(ci),"risk_cal_start":str((cut+pd.Timedelta(days=1)).date()),"risk_cal_end":str(latest.date())}

def cost_preds(d,rich,z,i,j,models):
    ix=np.flatnonzero(np.isfinite(d.p)&d.dates_mask(z.dates[0],z.dates[-1])[None,:,None])
    g,t,s=np.unravel_index(ix,d.shape);out={k:np.full((5,)+z.shape,np.nan,np.float32) for k in models}
    for h in H:
        xx=rich.feat(ix,h)
        for name,m in models.items():
            if name=="risk":v=m[1][h-1].predict_proba(logit(m[0].predict_proba(xx)[:,1]))[:,1]
            else:v=m.predict(xx)
            out[name][h-1,g,t-i,s]=v
    # Costly purchase under different deadlines is NOT a nested event.
    # Do not force probabilities to increase with deadline.
    return out

def fit_events(d,rich,fe,cs,ce,start,end,i,j):
    """Short-event HGB models plus dedicated next-day hike head."""
    ix=d.sample(d.scope(str(d.dates[0].date()),fe),150000,SEED)
    ci=d.sample(d.scope(cs,ce),70000,SEED+1)
    h=np.random.default_rng(SEED).integers(1,6,len(ix))
    xx=rich.feat(ix,h);px=np.flatnonzero(np.isfinite(d.p)&d.dates_mask(start,end)[None,:,None])
    g,t,s=np.unravel_index(px,d.shape);shape=(5,d.shape[0],j-i,d.shape[2]);out={}
    for k in ("rise","save"):
        mm=model("boosted_expanding");mm.fit(xx,d.labels(k,ix,h))
        v=np.full(shape,np.nan,np.float32)
        for hh in H:
            c=LogisticRegression(C=10,max_iter=100)
            c.fit(logit(mm.predict_proba(rich.feat(ci,hh))[:,1]),d.labels(k,ci,hh))
            v[hh-1,g,t-i,s]=c.predict_proba(logit(mm.predict_proba(rich.feat(px,hh))[:,1]))[:,1]
        if k=="rise":
            # Dedicated 24h classifier; a short cut-off is essential for real
            # early warning. Fit and calibrate solely on pre-evaluation dates.
            one=model("boosted_expanding");one.fit(rich.feat(ix,1),d.labels("rise",ix,1))
            cal=LogisticRegression(C=10,max_iter=100);cal.fit(logit(one.predict_proba(rich.feat(ci,1))[:,1]),d.labels("rise",ci,1))
            v[0,g,t-i,s]=cal.predict_proba(logit(one.predict_proba(rich.feat(px,1))[:,1]))[:,1]
        out[k]=np.maximum.accumulate(v,axis=0)
    return out

def score_prob(y,p):
    y=np.asarray(y,bool);p=np.asarray(p);require(np.isfinite(p).all(),"non-finite probability")
    q=[]
    for a in np.linspace(0,.9,10):
        s=(p>=a)&((p<a+.1) if a<.899 else (p<=1))
        if s.any():q.append((int(s.sum()),float(p[s].mean()),float(y[s].mean())))
    n=max(1,int(np.ceil(.05*len(y))))
    # Deterministic tie break by original order; report coverage and event rate
    # not a selected live threshold.
    top=np.argsort(-p,kind="stable")[:n];hits=int(y[top].sum())
    return {"n":len(y),"base_rate":float(y.mean()),"ap":float(average_precision_score(y,p)),
            "brier":float(brier_score_loss(y,p)),"ece":sum(a*abs(b-c) for a,b,c in q)/len(y),
            "top5_precision":hits/n,"top5_recall":hits/int(y.sum()) if y.sum() else None}

def event_metrics(z,base,p,scope):
    return {name:{g:{k:{str(h):score_prob(getattr(z,k)[i,h-1][scope[i]],v[k][h-1,i][scope[i]]) for h in H} for k in ("rise","save")} for i,g in enumerate(GRADES)} for name,v in (("phase4",base),("short_event",p))}
def cost_metrics(z,teacher_acts,p,scope,base):
    row={}
    for i,g in enumerate(GRADES):
        row[g]={}
        for h in H:
            wp,_=wait_outcome(z,teacher_acts,h);y=(wp[i]-z.p[i]>=9.999)[scope[i]]
            row[g][str(h)]={"actual_costly_wait_probability":score_prob(y,p["risk"][h-1,i][scope[i]]),
                 "phase4_any_hike_proxy_ap":float(average_precision_score(y,base["rise"][h-1,i][scope[i]]))}
    return row
def main():
    ap=argparse.ArgumentParser(description=__doc__);ap.add_argument("--data",type=Path,default=Path(".data/phase2"))
    ap.add_argument("--out",type=Path,default=Path(".data/phase6/results.json"));a=ap.parse_args()
    a.out.parent.mkdir(parents=True,exist_ok=True)
    d=Data(a.data);c=local_cohort(d);x=extra_features(d);s=station_features(d,c)
    base_model=Expanded(d,x);rich=Expanded(d,np.concatenate([x,s],axis=-1))
    delta=np.full((7,)+d.shape,np.nan,np.float32);ready=np.zeros(d.shape,bool)
    prior=json.loads((ROOT/"phase5/results/direct-cost.json").read_text())
    result={"protocol":PC,"development":{},"folds":{}};locked=None
    def update(z,groups,i,j,acts,b):
        ready[:,i:j]=groups["all"]
        for h in range(1,8):delta[h-1,:,i:j]=wait_outcome(z,acts,h)[0]-z.p
    def save():a.out.write_text(json.dumps(result,indent=2,allow_nan=False)+"\n")
    def evaluate(year,fe,cs,ce,start,end):
        nonlocal locked
        dev=year=="development"
        mm,meta=fit_cost_models(d,rich,ready,delta,c["primary"])
        z,groups,i,j,teacher_acts,b=teacher(d,base_model,c,fe,cs,ce,start,end)
        cheap=c["primary"][:,i:j];scope=groups["primary"]
        cp=cost_preds(d,rich,z,i,j,mm);del mm
        # HGB event radar uses only the stable Phase 4 feature set.
        ep=fit_events(d,base_model,fe,cs,ce,start,end,i,j)
        base={h:teacher_acts[h] for h in H}
        p5=wait_decision(z,teacher_acts,cp["phase5_direct"],cheap,1.0)
        bpm=measures(z,base,scope);p5m=measures(z,p5,scope)
        # The previous research measured 3/5/7, preserve matched 3/5
        # exact comparators; numerical thread differences are checked separately.
        for h in ("3","5"):
            old=prior["folds"][year]["phase4"]["primary"][h]
            require(bpm[h]==old,"Phase 4 comparator mismatch "+year+" "+h)
        p5_diffs=[]
        for h in ("3","5"):
            old=prior["folds"][year]["direct_cost"]["primary"][h]
            for g in GRADES:
                if p5m[h][g]!=old[g]:p5_diffs.append({"h":h,"grade":g,"regret_difference":p5m[h][g]["regret"]-old[g]["regret"],"risk_difference":p5m[h][g]["expensive10"]-old[g]["expensive10"]})
        families={"phase4":{"params":None,"objective":objective(bpm)},"phase5_direct":{"params":{"threshold":1.0},"objective":objective(p5m)}}
        actions={"phase4":base,"phase5_direct":p5}
        def tune(name,options,make):
            if not dev:options=[locked["params"][name]]
            best=None;trials=[]
            for cfg in options:
                act=make(cfg);met=measures(z,act,scope);score=objective(met)
                if dev:trials.append({"params":cfg,"objective":score})
                if best is None or score<best[0]:best=(score,cfg,act)
            score,cfg,act=best;families[name]={"params":cfg,"objective":score}
            if dev:families[name]["trials"]=trials
            actions[name]=act
        tune("short_direct",[{"threshold":v} for v in PC["short_direct_thresholds"]],
             lambda q:wait_decision(z,teacher_acts,cp["short_direct"],cheap,q["threshold"]))
        configs=[{"threshold":t,"penalty":p,"risk_cap":r} for t in PC["two_head"]["cost_thresholds"]
            for p in PC["two_head"]["risk_penalties"] for r in PC["two_head"]["risk_caps"]]
        tune("two_head",configs,lambda q:wait_decision(z,teacher_acts,cp["signed"]+q["penalty"]*cp["risk"],cheap,q["threshold"],cp["risk"],q["risk_cap"]))
        options=[{"policy":v} for v in PC["event_policies"]]
        tune("short_event",options,lambda q:{h:route(z,b,ep,cheap,h,q["policy"]) for h in H})
        mix={"rise":ep["rise"],"save":b["save"][:5]}
        tune("short_hike_guard",options,lambda q:{h:route(z,b,mix,cheap,h,q["policy"]) for h in H})
        if dev:
            family=min(families,key=lambda k:families[k]["objective"])
            locked={"family":family,"params":{k:v["params"] for k,v in families.items()}}
            result["locked"]=locked
        for k,v in families.items():
            v["metrics"]={g:measures(z,actions[k],m) for g,m in groups.items()}
            v["objective_penalty10"]=objective(v["metrics"]["primary"],10)
        row={"start":start,"end":end,"training":meta,"scope":{g:{grade:{"n":int(m[n].sum()),"stations":int(m[n].any(0).sum())} for n,grade in enumerate(GRADES)} for g,m in groups.items()},
             "families":families,"phase5_replay_differences":p5_diffs,
             "event_probability":event_metrics(z,b,ep,scope),"costly_wait_probability":cost_metrics(z,teacher_acts,cp,scope,b),
             "paired_primary":{k:{str(h):paired(z,v[h][0],base[h][0],scope) for h in H} for k,v in actions.items() if k!="phase4"},
             "station_equal_weight_5d":{k:station_comparison(z,base,v,scope,5) for k,v in actions.items() if k!="phase4"}}
        if year=="2026":
            cases={}
            for sid,name in [("61401545","Freedom Fuels Mt Gravatt"),("61477691","Liberty Annerley")]:
                where=np.where(d.sites==sid)[0]
                if not len(where):continue
                mask=np.zeros_like(groups["all"]);mask[:,:,where[0]]=groups["all"][:,:,where[0]]
                if all(mask[g].any() for g in range(2)):
                    cases[sid]={"name":name,"eligible_arrivals":{g:int((mask[n]&cheap[n]).sum()) for n,g in enumerate(GRADES)},
                            "families":{k:measures(z,v,mask) for k,v in actions.items()}}
            row["named_cases"]=cases
        if dev:result["development"]=row
        else:result["folds"][year]=row
        save();print("SHORT",year,{k:round(v["objective"],4) for k,v in families.items()},"LOCK",locked,flush=True)
        return z,groups,i,j,teacher_acts,b
    with threadpool_limits(limits=3):
        for year in (2021,2022):
            update(*teacher(d,base_model,c,f"{year-1}-06-30",f"{year-1}-07-01",f"{year-1}-12-31",f"{year}-01-01",f"{year}-12-31"))
            print("Mature teacher",year,int(ready.sum()),flush=True)
        evaluate("development","2022-12-31","2023-01-01","2023-04-30",*DEV)
        update(*teacher(d,base_model,c,"2022-06-30","2022-07-01","2022-12-31","2023-01-01","2023-12-31"))
        for y,fe,cs,ce,start,end in FOLDS:
            row=evaluate(y,fe,cs,ce,start,end)
            if y!="2026":update(*row)
if __name__=="__main__":main()
