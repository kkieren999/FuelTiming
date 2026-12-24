"""Post-hoc diagnostic: calibrate only during rising/broad-reset markets.

Motivated by the main Phase 4 regime breakdown after seeing historical
evaluation results. Not part of the locked prospective candidate selection.
Exactly one hypothesis, no threshold or parameter search.
"""
from pathlib import Path
import argparse,json
import numpy as np
from threadpoolctl import threadpool_limits
from adaptive import (Data,GRADES,DEV,FOLDS,ROOT,fit_pair,predict,portable_forecasts,
     market_context,sliced,recalibrate,purchases,measures,objective,paired,policy_metric)
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--data",type=Path,default=Path(".data/phase2"))
    p.add_argument("--out",type=Path,default=Path(".data/phase4/rising-guard.json"))
    p.add_argument("--main",type=Path,default=Path(".data/phase4/results.json"));a=p.parse_args()
    main_result=json.loads(a.main.read_text())
    cfg=main_result["locked"]["calibration"]
    d=Data(a.data);ctx=market_context(d)
    art=json.loads((ROOT/"phase2/results/replay-model-2026.json").read_text())
    result={"status":"POST_HOC_HISTORICAL_EXPLORATION_NOT_INDEPENDENT",
        "hypothesis":"apply the locked recent-outcome calibration only when the already-defined context is rising/broad-reset; otherwise use unmodified Phase 2; recalculate daily",
        "calibration":cfg,"folds":{}}
    with threadpool_limits(limits=4):
        for year,fe,cs,ce,start,end in [("development","2022-12-31","2023-01-01","2023-04-30",*DEV)]+FOLDS:
            if year=="2026":raw=portable_forecasts(d,art,start,end)
            else:
                m,_=fit_pair(d,"logistic",fe,cs,ce);raw=predict(d,m,start,end);del m
            z,b,c,i,j=sliced(d,raw,start,end,ctx);del raw
            cp=recalibrate(z,b,c,cfg);mask=(c//2==2)
            gated={k:np.where(mask[None,:,:,:],cp[k],b[k]) for k in b}
            sc=d.scope(start,end)[:,i:j];base=purchases(z,b);guard=purchases(z,gated)
            row={"phase2":measures(z,base,sc),"rising_guard":measures(z,guard,sc),
                 "paired_vs_phase2_7d":paired(z,guard[7][0],base[7][0],sc),
                 "rising_start_windows":{g:int((sc[n]&mask[n]).sum()) for n,g in enumerate(GRADES)}}
            row["objective_phase2"]=objective(row["phase2"]);row["objective_guard"]=objective(row["rising_guard"])
            # Important: the preferred station segment is pre-existing context
            # based on cheap price history, not today's cheapest hindsight rank.
            cheap=sc&((c%2)==1)
            if all(cheap[n].any() for n in range(len(GRADES))):
                row["historically_cheap_stations_7d"]={"phase2":policy_metric(z,*base[7],cheap,7),
                                                      "rising_guard":policy_metric(z,*guard[7],cheap,7)}
            result["folds"][year]=row
            a.out.write_text(json.dumps(result,indent=2,allow_nan=False)+"\n")
            print("GUARD",year,row["objective_phase2"],row["objective_guard"],flush=True)
if __name__=="__main__":main()
