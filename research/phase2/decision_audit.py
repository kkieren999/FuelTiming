"""Verify the selected 2026 policy against its exact Phase 1 comparator.

Check matched quote-age subset, simple benchmarks, favourite stations,
and monthly alert errors. Examples are historical illustrations only.
"""
import argparse,json
from pathlib import Path
import numpy as np
import pandas as pd
from train import Data,purchase,policy_metric,oracle,alert_stats,SEED
from features import forward
def pure_signal_policy(d,h,signal):
    p=d.p;paid=np.full_like(p,np.nan);delay=np.full_like(p,-1,dtype=np.int8)
    for lag in range(h+1):
        tail=p.shape[1]-lag
        buy=signal[:,lag:] if lag<h else np.ones((p.shape[0],tail,p.shape[2]),bool)
        dest=paid[:,:tail];ds=delay[:,:tail];sel=(ds<0)&buy
        dest[sel]=p[:,lag:][sel];ds[sel]=lag
    return paid,delay
def manual_oracle_and_policy(d,scope,pred,params,paid,delay,h):
    # Independent scalar replay of selected random real windows (no vector
    # policy internals); validates remaining-days indexing and label logic.
    ix=d.sample(scope,3000,SEED+7)
    threshold,wlong,wsoon=params
    for g,t,j in zip(*np.unravel_index(ix,d.shape)):
        v=d.p[g,t:t+8,j]
        for k in range(1,8):
            assert d.rise[g,k-1,t,j]==(max(v[1:k+1])-v[0]>=9.999)
            assert d.save[g,k-1,t,j]==(v[0]-min(v[1:k+1])>=2.999)
        chosen=h
        for lag in range(h):
            rem=h-lag
            r=pred["rise"][rem-1,g,t+lag,j];s=pred["save"][rem-1,g,t+lag,j];soon=pred["rise"][0,g,t+lag,j]
            if s-wlong*r-wsoon*soon<=threshold:
                chosen=lag;break
        assert int(delay[g,t,j])==chosen and paid[g,t,j]==v[chosen]
    return len(ix)
def case_studies(d,pred,params,scope,paid,delay,base,base_delay):
    out={}
    for site in ("61401545","61477691"):
        j=np.where(d.sites==site)[0]
        if len(j)!=1:continue
        j=int(j[0]);m=np.zeros(d.shape,bool);m[:,:,j]=scope[:,:,j]
        old=policy_metric(d,base,base_delay,m,7);new=policy_metric(d,paid,delay,m,7)
        # Illustrative example only: first arrival where the selected policy
        # waits and avoids paying >=10c more than arrival on champion policy.
        choices=np.where(m[0,:,j]&(delay[0,:,j]>0)&(base[0,:,j]-paid[0,:,j]>=9.999))[0]
        example=None
        if len(choices):
            t=int(choices[0]);lag=int(delay[0,t,j])
            sequence=[]
            for k in range(lag+1):
                rem=7-k;s=float(pred["save"][rem-1,0,t+k,j]);r=float(pred["rise"][rem-1,0,t+k,j])
                u=float(pred["rise"][0,0,t+k,j])
                sequence.append({"date":str(d.dates[t+k].date()),"price":float(d.p[0,t+k,j]),
                    "remaining_days":rem,"rise_probability":r,"saving_probability":s,"tomorrow_rise_probability":u,
                    "action":"Fill up" if k==lag else "Wait"})
            example={"start":str(d.dates[t].date()),"sequence":sequence,"chosen_price":float(paid[0,t,j]),
                     "champion_price":float(base[0,t,j]),"oracle_price":float(np.min(d.p[0,t:t+8,j]))}
        out[site]={"old":old,"new":new,"illustrative_success":example}
    return out
def run(root,phase1_baseline):
    d=Data(root);report=json.loads((root/"model-results.json").read_text());family=report["selected_policy"]
    params=report["dev"][family]["policy_params"];scope=d.scope("2026-01-01","2026-11-30")
    with np.load(root/"selected-2026-predictions.npz") as f:
        pred={}
        dates=pd.DatetimeIndex(f["dates"]);mask=d.dates.isin(dates)
        for k in ("rise","save"):
            a=np.full((7,)+d.shape,np.nan,np.float32);a[:,:,mask]=f[k];pred[k]=a
    new,delay=purchase(d,pred,7,params);old,old_delay=purchase(d,None,7,champion=True)
    count=manual_oracle_and_policy(d,scope,pred,params,new,delay,7)
    # Exact frozen Phase 1 baseline reproduction (including sample sizes).
    v=json.loads(phase1_baseline.read_text())
    old_check=policy_metric(d,old,old_delay,scope,7);alerts=alert_stats(d,scope,d.schedule==1)
    for g in v["results"]:
        grade=g["grade"];y=next(x for x in g["periods"] if x["label"]=="2026")
        match=next(x for x in y["policies"] if x["days"]==7)
        assert match["n"]==old_check[grade]["n"]
        assert abs(match["meanRegret"]-old_check[grade]["regret"])<1e-5
        assert abs(match["expensiveMistake10"]-old_check[grade]["expensive10"])<1e-8
        assert y["fill"]["hits"]==alerts[grade]["hits"] and y["fill"]["alerts"]==alerts[grade]["fill"]
    fresh=d.X[:,:,:,list(d.names).index("quote_age")];validfresh=np.stack([
        np.maximum(a,forward(a,7,"max"))<=7 for a in fresh])
    fs=scope&validfresh
    # Matched controls: buy now, Mon/Tue, simple breadth (Phase 1 definition).
    idx={name:i for i,name in enumerate(d.names)}
    sig=(d.X[:,:,:,idx["other_breadth"]]>=.1)&(d.X[:,:,:,idx["own_above_low_14"]]<=3.001)&(
        d.X[:,:,:,idx["market_median_gap"]]>=4.999)&(d.X[:,:,:,idx["comparable_4"]]>=21)
    wd=np.broadcast_to(np.isin(d.dates.dayofweek,[0,1])[None,:,None],d.shape)
    bp,bd=pure_signal_policy(d,7,sig);wp,dd=pure_signal_policy(d,7,wd)
    outcomes={
        "audit":{"scalar_replays":count,"phase1_exact_comparator":True,"quote_age_subset":"all 8 closes age <=7 days"},
        "baseline_benchmarks":{"buy_now":policy_metric(d,d.p,np.zeros(d.shape,np.int8),scope,7),
        "weekday":policy_metric(d,wp,dd,scope,7),"approx_simple_breadth":policy_metric(d,bp,bd,scope,7)},
        "fresh_subset":{"champion":policy_metric(d,old,old_delay,fs,7),"selected":policy_metric(d,new,delay,fs,7)},
        "favorite_stations":case_studies(d,pred,params,scope,new,delay,old,old_delay),
        "monthly_alert_errors":{}}
    for month in pd.period_range("2026-01","2026-11",freq="M"):
        # Outcomes can cross month boundaries inside the 2026 evaluation
        # partition; used only for error description, not training.
        m=scope&(np.asarray(d.dates.to_period("M")==month))[None,:,None]
        outcomes["monthly_alert_errors"][str(month)]=alert_stats(d,m,d.schedule==1)
    (root/"decision-audit.json").write_text(json.dumps(outcomes,indent=2,allow_nan=False)+"\n")
    print("Verified",count,"real scalar replays, exact frozen Phase 1 champion counts",flush=True)
if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--data",type=Path,default=Path(".data/phase2"));p.add_argument("--phase1-baseline",type=Path,default=Path("research/phase1/results/baseline.json"))
    a=p.parse_args();run(a.data,a.phase1_baseline)
