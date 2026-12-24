"""Exploratory adaptive thresholds for the original scheduled alert dates.

The fixed rankers showed temporal drift. This experiment selects a trailing
window on 2023 dev only, then chooses grade-specific score/old-tier blends
and cutoffs using only outcomes fully matured as of each decision date.
A 2026 threshold sweep is *hindsight diagnostic only*, never a prediction.
"""
import argparse,json,math
from pathlib import Path
import numpy as np
import pandas as pd
from threadpoolctl import threadpool_limits
from train import Data,DEV,FOLDS,alert_stats
from alert_rank import fit_ranker,scores
WEIGHTS=(0,.1,.25,.5,.75,.9,1.)
WINDOWS=(90,120,180)
RETENTION=.975
def pick(values,truth,old_tier,target):
    # Lowest retained hit determines the maximum allowed cutoff, ties kept.
    # Try blends including the original tiers alone. No future outcomes.
    hits=int(truth.sum())
    if hits==0:return None
    drop=hits-math.ceil(target*hits)
    best=None
    for w in WEIGHTS:
        v=(1-w)*values+w*old_tier
        t=float(np.sort(v[truth])[drop])
        keep=v>=t-1e-7;got=int((truth&keep).sum())
        rank=(got/int(keep.sum()),got,w)
        if best is None or rank>best[0]:best=(rank,w,t)
    return best
def adaptive(d,score,start,end,window):
    period=d.dates_mask(start,end)
    selected=np.zeros(d.shape,bool);params_log=[]
    for g,grade in enumerate(("E10","U91")):
        for t in np.where(period)[0]:
            sch=d.schedule[g,t]>0
            if not sch.any():continue
            first=max(0,t-window);last=t-7
            # Decision at day t close can score a day-t-7 warning using
            # today's observed close, never a more recent warning's outcome.
            # Exclude unavailable/uncalibrated past scores.
            old=slice(first,last+1)
            cand=(d.schedule[g,old]>0)&d.complete[g,old]&np.isfinite(score[g,old])
            true=(d.lead[g,old][cand]>0);hist=score[g,old][cand];tier=(d.schedule[g,old][cand]==1)
            fit=None if len(hist)<100 or true.sum()<50 else pick(hist,true,tier,RETENTION)
            if fit is None:
                selected[g,t]=d.schedule[g,t]==1;w=None;thr=None
            else:
                _,w,thr=fit
                selected[g,t]=sch&((1-w)*score[g,t]+w*(d.schedule[g,t]==1)>=thr-1e-7)
            params_log.append({"grade":grade,"day":str(d.dates[t].date()),"window":window,
                "past_alerts":len(hist),"past_hits":int(true.sum()),"weight":w,"threshold":thr})
    return selected,params_log
def hindsight_bound(d,score,scope):
    # Not a valid strategy; shows whether that particular score ranking could
    # reach the target even if its cutoff were chosen knowing outcomes.
    out={}
    for g,grade in enumerate(("E10","U91")):
        sel=scope[g]&(d.schedule[g]>0);truth=d.lead[g][sel]>0
        best=pick(score[g][sel],truth,d.schedule[g][sel]==1,.95)
        rank,w,t=best
        out[grade]={"max_precision_given_95_retention":rank[0],"retention":rank[1]/truth.sum(),
                    "hindsight_only":True}
    return out
def run(root,threads):
    d=Data(root)
    published=json.loads((root/"alert-rank-results.json").read_text())
    family=published["selected"];out={"ranker":family,"retention_requirement_for_recent_history":RETENTION,"dev":{},"folds":{}}
    with threadpool_limits(limits=threads):
        m,c,_=fit_ranker(d,family,"2022-12-31","2023-01-01","2023-04-30")
        sc=scores(d,m,c,"2023-01-01",DEV[1])
        for w in WINDOWS:
            p,_=adaptive(d,sc,*DEV,w);r=alert_stats(d,d.scope(*DEV),p)
            out["dev"][str(w)]=r
            print("adaptive dev",w,[(g,v["precision7"],v["retention"]) for g,v in r.items()],flush=True)
        def utility(w):
            r=out["dev"][str(w)]
            keep=min(v["retention"] for v in r.values())
            return (keep>=.95,np.mean([v["precision7"] for v in r.values()]) if keep>=.95 else keep)
        winner=max(WINDOWS,key=utility);out["selected_window"]=winner
        print("LOCK adaptive window",winner,flush=True)
        for label,fend,cs,ce,start,end in FOLDS:
            m,c,meta=fit_ranker(d,family,fend,cs,ce)
            sc=scores(d,m,c,cs,end);scope=d.scope(start,end)
            p,log=adaptive(d,sc,start,end,winner)
            out["folds"][label]={"split":meta,"alerts":alert_stats(d,scope,p),
                                "hindsight_rank_bound":hindsight_bound(d,sc,scope),
                                "threshold_log":log}
            print("adaptive eval",label,[(g,v["precision7"],v["retention"]) for g,v in out["folds"][label]["alerts"].items()],flush=True)
    (root/"adaptive-alert-results.json").write_text(json.dumps(out,indent=2)+"\n")
if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--data",type=Path,default=Path(".data/phase2"))
    p.add_argument("--threads",type=int,default=3);a=p.parse_args();run(a.data,a.threads)
