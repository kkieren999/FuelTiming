"""Historical development only: forecast remaining savings and tomorrow's jump.
Select the decision rule on 2023 only; all 2024–26 results are retrospective.
"""
from pathlib import Path
import argparse, json, sys
import numpy as np
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score, brier_score_loss
from threadpoolctl import threadpool_limits
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"phase2"))
from train import (Data, GRADES, DEV, FOLDS, SEED, model, logit, oracle,
                   policy_metric, champion_metrics, purchase, fit_pair, predict)
from export_model import predict_portable

def gains(d):
    from features import forward
    return np.stack([np.stack([np.maximum(0,p-forward(p,h,"min")) for p in d.p])
                     for h in range(1,8)])

def fit(d,amount,fit_end,cal_start,cal_end):
    ix=d.sample(d.scope(str(d.dates[0].date()),fit_end),150000,SEED)
    ci=d.sample(d.scope(cal_start,cal_end),70000,SEED+1)
    h=np.random.default_rng(SEED).integers(1,8,len(ix))
    g,t,s=np.unravel_index(ix,d.shape)
    y=amount[h-1,g,t,s]
    # Fit the expected best available saving (not a guaranteed realizable saving).
    m=HistGradientBoostingRegressor(max_iter=100,learning_rate=.075,max_leaf_nodes=24,
          min_samples_leaf=70,l2_regularization=2,max_bins=63,early_stopping=False,random_state=SEED)
    m.fit(d.feat(ix,h),y)
    hazard=model("boosted_expanding")
    hazard.fit(d.feat(ix,1),d.labels("rise",ix,1))
    c=LogisticRegression(C=10,max_iter=100)
    c.fit(logit(hazard.predict_proba(d.feat(ci,1))[:,1]),d.labels("rise",ci,1))
    print("fit",fit_end,len(ix),len(ci),flush=True)
    return m,hazard,c

def forecasts(d,models,start,end):
    m,hazard,c=models
    ix=np.flatnonzero(np.isfinite(d.p)&d.dates_mask(start,end)[None,:,None])
    amount=np.full((7,)+d.shape,np.nan,np.float32)
    risk=np.full(d.shape,np.nan,np.float32)
    for h in range(1,8):
        amount[h-1].reshape(-1)[ix]=np.maximum(0,m.predict(d.feat(ix,h)))
    risk.reshape(-1)[ix]=c.predict_proba(logit(hazard.predict_proba(d.feat(ix,1))[:,1]))[:,1]
    return np.maximum.accumulate(amount,axis=0),risk

def portable_forecasts(d,artifact,start,end):
    if list(d.names)!=artifact["features"]:raise ValueError("feature schema mismatch")
    ix=np.flatnonzero(np.isfinite(d.p)&d.dates_mask(start,end)[None,:,None])
    out={k:np.full((7,)+d.shape,np.nan,np.float32) for k in ("rise","save")}
    for block in np.array_split(ix,max(1,len(ix)//20000)):
        p=predict_portable(artifact,d.Xflat[block])
        for key in out:out[key].reshape(7,-1)[:,block]=p[key]
    return out

def act(d,a,r,h,params):
    threshold,risk_cost=params
    p=d.p;paid=np.full_like(p,np.nan);delay=np.full(p.shape,-1,np.int8)
    for lag in range(h+1):
        rem=h-lag;tail=p.shape[1]-lag
        if rem==0:buy=np.ones((p.shape[0],tail,p.shape[2]),bool)
        else:
            gain=a[rem-1,:,lag:];risk=r[:,lag:]
            buy=(gain<=threshold+risk_cost*risk)|~np.isfinite(gain)|~np.isfinite(risk)
        dest=paid[:,:tail];ds=delay[:,:tail];sel=(ds<0)&buy
        dest[sel]=p[:,lag:][sel];ds[sel]=lag
    return paid,delay

def evaluate(d,a,r,scope,params):
    return {str(h):policy_metric(d,*act(d,a,r,h,params),scope,h) for h in (3,5,7)}

def tune(d,a,r,scope):
    t=np.where(scope.any(axis=(0,2)))[0];i,j=t[0],t[-1]+8
    class Slice:pass
    z=Slice();z.p=d.p[:,i:j];sc=scope[:,i:j];o={h:oracle(z,h) for h in (3,7)}
    aa=a[:,:,i:j];rr=r[:,i:j];choices=[]
    for threshold in (0,.5,1,1.5,2,3,4):
        for cost in (0,5,10,20,40,80,120):
            metrics=[policy_metric(z,*act(z,aa,rr,h,(threshold,cost)),sc,h,o[h]) for h in (3,7)]
            score=np.mean([v["regret"]+10*v["expensive10"] for m in metrics for v in m.values()])
            choices.append((float(score),[threshold,cost]))
    return min(choices)

def forecast_metrics(d,a,r,amount,scope,phase2):
    out={}
    for g,grade in enumerate(GRADES):
        m=scope[g];y=d.rise[g,0][m];v=r[g][m];prev=phase2["rise"][0,g][m]
        out[grade]={"n":int(m.sum()),"tomorrow_base_rate":float(y.mean()),
           "tomorrow_ap":float(average_precision_score(y,v)),
           "phase2_tomorrow_ap":float(average_precision_score(y,prev)),
           "tomorrow_brier":float(brier_score_loss(y,v)),
           "phase2_tomorrow_brier":float(brier_score_loss(y,prev)),
           "saving":{}}
        for h in (1,3,5,7):
            y=amount[h-1,g][m];v=a[h-1,g][m]
            out[grade]["saving"][str(h)]={"mae":float(np.abs(y-v).mean()),
                 "mean_error":float((v-y).mean()),"mean_predicted":float(v.mean()),
                 "mean_actual":float(y.mean()),"no_savings_mae":float(y.mean())}
    return out

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--data",type=Path,default=Path(".data/phase2"))
    p.add_argument("--out",type=Path,default=Path(".data/phase3/challenger.json"));args=p.parse_args()
    d=Data(args.data);amount=gains(d)
    base=Path(__file__).resolve().parents[1]/"phase2"/"results"
    art=json.loads((base/"replay-model-2026.json").read_text());prior=art["policy_params"]
    out={"status":"historical development, not independent validation","policy_objective":"mean regret + 10 * costly-wait rate, equal grade and 3/7 day weights","folds":{}}
    def save():args.out.parent.mkdir(exist_ok=True,parents=True);args.out.write_text(json.dumps(out,indent=2,allow_nan=False)+"\n")
    with threadpool_limits(limits=4):
        a,r=forecasts(d,fit(d,amount,"2022-12-31","2023-01-01","2023-04-30"),*DEV)
        score,params=tune(d,a,r,d.scope(*DEV))
        out["development"]={"dates":list(DEV),"objective":score,"params":params,"policies":evaluate(d,a,r,d.scope(*DEV),params)}
        print("Locked development parameters",params,"objective",score,flush=True);save()
        del a,r
        for year,fe,cs,ce,start,end in FOLDS:
            sc=d.scope(start,end);a,r=forecasts(d,fit(d,amount,fe,cs,ce),start,end)
            if year=="2026":pp=portable_forecasts(d,art,start,end)
            else:
                m,_=fit_pair(d,"logistic",fe,cs,ce);pp=predict(d,m,start,end);del m
            row={"fit_end":fe,"cal_start":cs,"cal_end":ce,"start":start,"end":end,
                 "challenger":evaluate(d,a,r,sc,params),
                 "phase2":{str(h):policy_metric(d,*purchase(d,pp,h,prior),sc,h) for h in (3,5,7)},
                 "original":champion_metrics(d,sc),"forecasts":forecast_metrics(d,a,r,amount,sc,pp)}
            out["folds"][year]=row;save()
            print(year,[(g,round(row["challenger"]["7"][g]["regret"],3),round(row["phase2"]["7"][g]["regret"],3),
                  round(row["challenger"]["7"][g]["expensive10"],3),round(row["phase2"]["7"][g]["expensive10"],3)) for g in GRADES],flush=True)
            del a,r,pp

if __name__=="__main__":main()
