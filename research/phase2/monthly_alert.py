"""Exploratory monthly refit of scheduled-alert classifier (after drift finding).

Each monthly model uses only earlier matured outcome windows. Last 3 months
are calibration; the preceding 24 months are fit (recent boosted) or all
earlier data (logistic). Adaptive thresholds use at most 90 days of matured
history, score choice is made only on 2023 development predictions.
"""
import argparse,json
from pathlib import Path
import numpy as np
import pandas as pd
from threadpoolctl import threadpool_limits
from train import Data,DEV,alert_stats
from alert_rank import fit_ranker,scores
from adaptive_alert import adaptive
FAMILIES=("logistic","boosted_recent")
def rolling_predictions(d,family,start,end):
    out=np.zeros(d.shape,bool);coverage=[]
    months=pd.period_range(start,end,freq="M")
    for month in months:
        begin=month.start_time.normalize();stop=min(month.end_time.normalize(),pd.Timestamp(end))
        cs=begin-pd.DateOffset(months=3);ce=begin-pd.Timedelta(days=1);fe=cs-pd.Timedelta(days=1)
        fmt=lambda x:str(x.date())
        m,c,meta=fit_ranker(d,family,fmt(fe),fmt(cs),fmt(ce))
        sc=scores(d,m,c,fmt(cs),fmt(stop))
        chosen,details=adaptive(d,sc,fmt(max(begin,pd.Timestamp(start))),fmt(stop),90)
        out|=chosen
        coverage.append({"month":str(month),"split":meta,"threshold_fallback_days":sum(x["weight"] is None for x in details)})
    return out,coverage
def run(root,threads):
    d=Data(root);result={"dev":{},"folds":{},"note":"Exploratory design after initial historical drift finding. Not blind."}
    with threadpool_limits(limits=threads):
        for f in FAMILIES:
            p,a=rolling_predictions(d,f,*DEV)
            r=alert_stats(d,d.scope(*DEV),p)
            result["dev"][f]={"alerts":r,"monthly":a}
            print("monthly dev",f,[(g,v["precision7"],v["retention"]) for g,v in r.items()],flush=True)
        def utility(f):
            r=result["dev"][f]["alerts"];keep=min(v["retention"] for v in r.values())
            return (keep>=.95,np.mean([v["precision7"] for v in r.values()]) if keep>=.95 else keep)
        winner=max(FAMILIES,key=utility);result["selected"]=winner
        print("LOCK monthly",winner,flush=True)
        for year in (2024,2025,2026):
            start=f"{year}-01-01";end=min(f"{year}-12-31",str(d.dates[-1].date()))
            chosen,a=rolling_predictions(d,winner,start,end)
            r=alert_stats(d,d.scope(start,end),chosen)
            result["folds"][str(year)]={"alerts":r,"monthly":a}
            print("monthly eval",year,[(g,v["precision7"],v["retention"]) for g,v in r.items()],flush=True)
            (root/"monthly-alert-results.json").write_text(json.dumps(result,indent=2)+"\n")
if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--data",type=Path,default=Path(".data/phase2"))
    p.add_argument("--threads",type=int,default=3);a=p.parse_args();run(a.data,a.threads)
