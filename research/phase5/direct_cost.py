"""Supplementary one-step policy improvement; predict cost of waiting.

Predeclare thresholds before this experiment; select only on 2023 development.
Not part of the earlier locked main selection. Historical teacher labels use
actual closes, with a Phase 4 policy fitted BEFORE each teacher year.
"""
from pathlib import Path
import argparse,json
import numpy as np
from sklearn.ensemble import HistGradientBoostingRegressor
from threadpoolctl import threadpool_limits
from personalized import (Data,GRADES,DEV,FOLDS,SEED,BASE,H,ROOT,Expanded,extra_features,
    local_cohort,station_features,fit_pair,predict,purchase,policy_metric,measures,
    objective,paired,station_comparison,slice_data,slice_pred)
THRESHOLDS=(-.5,0.,.5,1.)
def teacher(d,rich,c,fe,cs,ce,start,end):
    with threadpool_limits(limits=2):
        fit,_=fit_pair(rich,"logistic",fe,cs,ce);pr=predict(rich,fit,start,end)
    z,groups,i,j=slice_data(d,start,end,c);base=slice_pred(pr,i,j)
    acts={0:(z.p.copy(),np.zeros(z.p.shape,np.int8))}
    acts.update({h:purchase(z,base,h,BASE) for h in range(1,8)})
    return z,groups,i,j,acts

def wait_outcome(z,teacher,h):
    # If we deliberately wait one full day, then obey teacher for remaining
    # h-1 days. This is the action the regressor values; no oracle shopping.
    paid=np.full_like(z.p,np.nan);delay=np.full(z.p.shape,-1,np.int8)
    paid[:,:-1]=teacher[h-1][0][:,1:]
    delay[:,:-1]=teacher[h-1][1][:,1:]+1
    return paid,delay

def target(z,acts,h):
    p,_=wait_outcome(z,acts,h)
    return (p-z.p)+10*(p-z.p>=9.999)

def predictions(d,rich,m,z,i,j):
    ix=np.flatnonzero(np.isfinite(d.p)&d.dates_mask(z.dates[0],z.dates[-1])[None,:,None])
    g,t,s=np.unravel_index(ix,d.shape)
    out=np.full((7,)+z.shape,np.nan,np.float32)
    for h in range(1,8):out[h-1,g,t-i,s]=m.predict(rich.feat(ix,h))
    return out

def act(z,teacher,val,cheap,threshold):
    out={}
    for h in H:
        wp,wd=wait_outcome(z,teacher,h)
        wait=cheap&np.isfinite(val[h-1])&(val[h-1]<=threshold)
        buy=cheap&~wait
        # Non-cheap arrival uses teacher; eligible arrival chooses either
        # immediate true quote or wait-one-then-teacher, based on forecast only.
        p=np.where(wait,wp,np.where(buy,z.p,teacher[h][0]))
        delay=np.where(wait,wd,np.where(buy,0,teacher[h][1])).astype(np.int8)
        out[h]=(p,delay)
    return out

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--data",type=Path,default=Path(".data/phase2"))
    p.add_argument("--out",type=Path,default=Path(".data/phase5/direct-cost.json"));a=p.parse_args()
    d=Data(a.data);c=local_cohort(d);x=extra_features(d);rich=Expanded(d,np.concatenate([x,station_features(d,c)],axis=-1))
    baseline=Expanded(d,x)
    # Each year has teacher weights fitted and calibrated before Jan 1.
    # 2020 excluded due short prior history. All 7-day windows must mature
    # before year-end, independently of target horizon.
    labels=np.full((7,)+d.shape,np.nan,np.float32);ready=np.zeros(d.shape,bool)
    result={"status":"supplementary 2023-selected historical experiment, not independent or part of locked main model",
       "threshold_grid":list(THRESHOLDS),"target":"paid price if wait one day then Phase4 for remaining time minus today's price + 10c costly-wait penalty",
       "training":"annual expanding teacher years 2021–2025; no outcome from current evaluation year; 2x cheap sample weight","folds":{}}
    def update(z,groups,i,j,acts):
        ready[:,i:j]=groups["all"]
        for h in range(1,8):labels[h-1,:,i:j]=target(z,acts,h)
    def fit_cost():
        ix=d.sample(ready,150000,SEED)
        h=np.random.default_rng(SEED).integers(1,8,len(ix));g,t,s=np.unravel_index(ix,d.shape)
        y=labels[h-1,g,t,s]
        if not np.isfinite(y).all():raise ValueError("unmatured teacher outcome")
        m=HistGradientBoostingRegressor(max_iter=100,learning_rate=.075,max_leaf_nodes=24,
             min_samples_leaf=70,l2_regularization=2,max_bins=63,early_stopping=False,random_state=SEED)
        m.fit(rich.feat(ix,h),y,sample_weight=np.where(c["primary"].reshape(-1)[ix],2.,1.))
        return m,len(ix)
    def evaluate(label,fe,cs,ce,start,end,thr,dev=False):
        m,n=fit_cost()
        z,groups,i,j,acts=teacher(d,baseline,c,fe,cs,ce,start,end)
        base={h:acts[h] for h in H};v=predictions(d,rich,m,z,i,j);cheap=c["primary"][:,i:j]
        options=[]
        for threshold in THRESHOLDS if dev else [thr]:
            ca=act(z,acts,v,cheap,threshold);mm=measures(z,ca,groups["primary"])
            options.append((objective(mm),threshold,ca,mm))
        _,threshold,ca,mm=min(options,key=lambda x:x[0])
        row={"fit_n":n,"threshold":threshold,"phase4":{k:measures(z,base,mask) for k,mask in groups.items()},
             "direct_cost":{k:measures(z,ca,mask) for k,mask in groups.items()},
             "objective_phase4":objective(measures(z,base,groups["primary"])),"objective_candidate":objective(mm),
             "paired_primary_7d":paired(z,ca[7][0],base[7][0],groups["primary"]),
             "station_equal_weight":station_comparison(z,base,ca,groups["primary"])}
        if dev:row["trials"]=[{"threshold":v[1],"objective":v[0]} for v in options]
        if label=="2026":
            for idx,site in enumerate(["61401545","61477691"]):
                sites=np.where(d.sites==site)[0]
                if len(sites):
                    mask=np.zeros_like(groups["all"]);mask[:,:,sites[0]]=groups["all"][:,:,sites[0]]
                    if all(mask[g].any() for g in range(2)):
                        row.setdefault("named_cases",{})[site]={"phase4":measures(z,base,mask),"direct_cost":measures(z,ca,mask),
                          "primary_count":{g:int((mask[k]&cheap[k]).sum()) for k,g in enumerate(GRADES)}}
        result["folds"][label]=row;a.out.write_text(json.dumps(result,indent=2,allow_nan=False)+"\n")
        print("DIRECT",label,"base",row["objective_phase4"],"candidate",row["objective_candidate"],"threshold",threshold,flush=True)
        return threshold,(z,groups,i,j,acts)
    with threadpool_limits(limits=3):
        for y in (2021,2022):
            a1=teacher(d,baseline,c,f"{y-1}-06-30",f"{y-1}-07-01",f"{y-1}-12-31",f"{y}-01-01",f"{y}-12-31")
            update(*a1);print("mature teacher year",y,int(ready.sum()),flush=True)
        thr,_=evaluate("development","2022-12-31","2023-01-01","2023-04-30",*DEV,0.,True)
        # Treat all of 2023 as a new teacher year for the next year's
        # cost-model fit, using weights trained before 2023.
        a1=teacher(d,baseline,c,"2022-06-30","2022-07-01","2022-12-31","2023-01-01","2023-12-31")
        update(*a1);print("mature teacher year 2023",int(ready.sum()),flush=True)
        for y,fe,cs,ce,start,end in FOLDS:
            _,a1=evaluate(y,fe,cs,ce,start,end,thr)
            if y!="2026":update(*a1)
if __name__=="__main__":main()
