"""Dedicated scheduled-alert reranker; preserve every original trigger date.

Separate candidate experiment. Select family and thresholds solely on 2023
development data, retain >=97% of original correct alerts there. Test those
locked rules in 2024/25/26 chronological rolling-origin replays.
"""
import argparse,json
from pathlib import Path
import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression
from threadpoolctl import threadpool_limits
from joblib import dump
from train import Data,model,logit,alert_selection,alert_stats,apply_alert_rules,FAMILIES,DEV,FOLDS
def features(d,ix):
    tier=(d.schedule.reshape(-1)[ix]==1).astype(np.float32)
    return np.column_stack([d.Xflat[ix],tier])
def targets(d,ix):return (d.lead.reshape(-1)[ix]>0).astype(np.int8)
def fit_ranker(d,family,fit_end,cal_start,cal_end):
    fit_start=str(d.dates[0].date())
    if family=="boosted_recent":
        fit_start=max(fit_start,str((pd.Timestamp(fit_end)-pd.DateOffset(years=2)+pd.Timedelta(days=1)).date()))
    ix=np.flatnonzero(d.scope(fit_start,fit_end)&(d.schedule>0))
    cx=np.flatnonzero(d.scope(cal_start,cal_end)&(d.schedule>0))
    m=model(family);m.fit(features(d,ix),targets(d,ix))
    c=LogisticRegression(C=10,max_iter=100)
    c.fit(logit(m.predict_proba(features(d,cx))[:,1]),targets(d,cx))
    return m,c,{"fit_start":fit_start,"fit_end":fit_end,"cal_start":cal_start,"cal_end":cal_end,"fit_alerts":len(ix),"cal_alerts":len(cx)}
def scores(d,m,c,start,end):
    ix=np.flatnonzero((d.schedule>0)&d.dates_mask(start,end)[None,:,None])
    s=np.full(d.shape,np.nan,np.float32)
    s.reshape(-1)[ix]=c.predict_proba(logit(m.predict_proba(features(d,ix))[:,1]))[:,1]
    return s
def run(root,threads):
    d=Data(root);out={"dev":{},"folds":{}}
    with threadpool_limits(limits=threads):
        for f in FAMILIES:
            m,c,meta=fit_ranker(d,f,"2022-12-31","2023-01-01","2023-04-30")
            scope=d.scope(*DEV);sc=scores(d,m,c,*DEV)
            rules,stats=alert_selection(d,scope,sc)
            out["dev"][f]={"split":meta,"rules":rules,"alerts":stats}
            print("ALERT DEV",f,[(g,v["precision7"],v["retention"]) for g,v in stats.items()],flush=True)
        winner=max(FAMILIES,key=lambda f:np.mean([x["precision7"] for x in out["dev"][f]["alerts"].values()]))
        out["selected"]=winner
        print("LOCK ALERT",winner,flush=True)
        (root/"alert-rank-results.json").write_text(json.dumps(out,indent=2)+"\n")
        for label,fit_end,cal_start,cal_end,start,end in FOLDS:
            out["folds"][label]={}
            scope=d.scope(start,end)
            for f in FAMILIES:
                m,c,meta=fit_ranker(d,f,fit_end,cal_start,cal_end)
                sc=scores(d,m,c,start,end)
                chosen=apply_alert_rules(d,sc,out["dev"][f]["rules"])
                stats=alert_stats(d,scope,chosen)
                out["folds"][label][f]={"split":meta,"alerts":stats}
                print("ALERT EVAL",label,f,[(g,v["precision7"],v["retention"]) for g,v in stats.items()],flush=True)
                if label=="2026" and f==winner:
                    dump({"family":f,"model":m,"calibrator":c,"feature_names":d.names.tolist(),
                        "rules":out["dev"][f]["rules"],"split":meta},root/"research-alert-ranker.joblib",compress=3)
            (root/"alert-rank-results.json").write_text(json.dumps(out,indent=2)+"\n")
if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--data",type=Path,default=Path(".data/phase2"))
    p.add_argument("--threads",type=int,default=2);a=p.parse_args();run(a.data,a.threads)
