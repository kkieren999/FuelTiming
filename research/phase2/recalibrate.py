"""Exploratory causal monthly recalibration of the fixed 2026 logistic heads.

This is a follow-up to observed 2026 calibration drift, not a blind test.
Keep coefficients and purchase rule frozen. Fit Platt curves on preceding
90 days, with outcomes fully matured before each month starts.
"""
import argparse,json
from pathlib import Path
import numpy as np
import pandas as pd
from joblib import load
from sklearn.linear_model import LogisticRegression
from threadpoolctl import threadpool_limits
from train import Data,logit,SEED,HORIZONS,predict,prediction_metrics,all_policy_metrics
def run(root,threads):
    d=Data(root);src=load(root/"research-model.joblib")
    assert src["family"]=="logistic"
    fit=src["models"];params=src["policy_params"]
    out={k:np.full((7,)+d.shape,np.nan,np.float32) for k in fit}
    months=[]
    with threadpool_limits(limits=threads):
        for month in pd.period_range("2026-01","2026-11",freq="M"):
            start=month.start_time.normalize();end=month.end_time.normalize()
            cs=start-pd.Timedelta(days=90);ce=start-pd.Timedelta(days=1)
            ci=d.sample(d.scope(str(cs.date()),str(ce.date())),40000,SEED)
            re={}
            for target,(m,_) in fit.items():
                calibrators=[]
                for h in HORIZONS:
                    raw=m.predict_proba(d.feat(ci,h))[:,1]
                    cal=LogisticRegression(C=10,max_iter=100)
                    cal.fit(logit(raw),d.labels(target,ci,h));calibrators.append(cal)
                re[target]=(m,calibrators)
            pp=predict(d,re,str(start.date()),str(end.date()))
            md=d.dates_mask(str(start.date()),str(end.date()))
            for k in out:out[k][:,:,md]=pp[k][:,:,md]
            months.append({"month":str(month),"calibration_start":str(cs.date()),"calibration_end":str(ce.date()),"rows":len(ci)})
            print("recalibrate",month,len(ci),flush=True)
    scope=d.scope("2026-01-01","2026-11-30")
    r={"note":"Exploratory follow-up after 2026 drift; fixed 2026 logistic weights, monthly curves fitted strictly on matured prior outcomes.",
       "monthly":months,"predictions":prediction_metrics(d,out,scope),"policies":all_policy_metrics(d,out,scope,params)}
    (root/"recalibration-results.json").write_text(json.dumps(r,indent=2,allow_nan=False)+"\n")
if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--data",type=Path,default=Path(".data/phase2"))
    p.add_argument("--threads",type=int,default=4);a=p.parse_args();run(a.data,a.threads)
