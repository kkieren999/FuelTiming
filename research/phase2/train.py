"""Chronological candidate training, calibration and decision-policy evaluation.

Three predeclared challengers (logistic, expanding boosted trees, adaptive
two-year boosted trees). 2023 dev selection only; evaluate 2024/25/26 by
rolling origin, never tune on those evaluation outcomes.
"""
from __future__ import annotations
import argparse,json,math,os,time
from pathlib import Path
import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.impute import SimpleImputer
from sklearn.preprocessing import StandardScaler
from sklearn.pipeline import make_pipeline
from sklearn.metrics import average_precision_score,brier_score_loss,log_loss
from threadpoolctl import threadpool_limits
from features import GRADES,HORIZONS,forward
from joblib import dump
SEED=2426
FAMILIES=("logistic","boosted_expanding","boosted_recent")
FIT_ROWS=150000
CAL_ROWS=70000
HORIZON_METRICS=(1,3,5,7)
DEV=("2023-05-01","2023-12-31")
FOLDS=[("2024","2023-06-30","2023-07-01","2023-12-31","2024-01-01","2024-12-31"),
       ("2025","2024-06-30","2024-07-01","2024-12-31","2025-01-01","2025-12-31"),
       ("2026","2025-06-30","2025-07-01","2025-12-31","2026-01-01","2026-11-30")]
def number(x):
    return float(x) if np.isfinite(x) else None
def logit(p):
    p=np.clip(p,1e-5,1-1e-5)
    return np.log(p/(1-p)).reshape(-1,1)
def model(family):
    if family=="logistic":
        return make_pipeline(SimpleImputer(strategy="median",add_indicator=True),
            StandardScaler(),LogisticRegression(C=.1,max_iter=250,solver="lbfgs"))
    return HistGradientBoostingClassifier(max_iter=80,learning_rate=.075,max_leaf_nodes=24,
            min_samples_leaf=70,l2_regularization=2,max_bins=63,early_stopping=False,random_state=SEED)
class Data:
    def __init__(self,root):
        rows=[]
        for grade in GRADES:
            with np.load(root/(grade+".npz")) as d:rows.append({k:d[k] for k in d.files})
        self.names=rows[0]["names"];self.groups=rows[0]["groups"];self.dates=pd.DatetimeIndex(rows[0]["dates"])
        self.sites=rows[0]["sites"]
        for r in rows[1:]:
            for k in ("sites","dates","names","groups"):np.testing.assert_equal(r[k],rows[0][k])
        self.X=np.stack([r["X"] for r in rows]);self.p=np.stack([r["price"] for r in rows])
        self.rise=np.stack([r["rise"] for r in rows]);self.save=np.stack([r["save"] for r in rows])
        self.complete=np.stack([r["complete"] for r in rows]);self.lead=np.stack([r["lead"] for r in rows])
        self.shape=self.p.shape;self.schedule=np.zeros(self.shape,np.int8)
        sched=json.loads((root/"schedule.json").read_text());idx={s:i for i,s in enumerate(self.sites)}
        assert sched["start"]==str(self.dates[0].date()) and sched["end"]==str(self.dates[-1].date())
        for r in sched["rows"]:
            i=GRADES.index(r["grade"]);t=r["day"];j=idx[r["site"]]
            assert self.schedule[i,t,j]==0
            self.schedule[i,t,j]=1 if r["tier"]=="Fill up" else 2
        self.Xflat=self.X.reshape(-1,self.X.shape[-1])
    def dates_mask(self,start,end,mature=False):
        end=pd.Timestamp(end)
        if mature:end-=pd.Timedelta(days=7)
        return np.asarray((self.dates>=pd.Timestamp(start))&(self.dates<=end))
    def scope(self,start,end):
        return self.complete&self.dates_mask(start,end,True)[None,:,None]
    def sample(self,mask,n,seed):
        ix=np.flatnonzero(mask)
        if len(ix)>n:ix=np.random.default_rng(seed).choice(ix,n,replace=False)
        return ix
    def labels(self,kind,ix,h):
        g,t,s=np.unravel_index(ix,self.shape)
        return getattr(self,kind)[g,np.asarray(h)-1,t,s].astype(np.int8)
    def feat(self,ix,h,columns=None):
        x=self.Xflat[ix] if columns is None else self.Xflat[ix][:,columns]
        return np.column_stack((x,np.broadcast_to(h,(len(ix),)).astype(np.float32)))
def fit_pair(d,family,fit_end,cal_start,cal_end,columns=None,fit_rows=FIT_ROWS):
    fit_start=str(d.dates[0].date())
    if family=="boosted_recent":
        fit_start=max(fit_start,str((pd.Timestamp(fit_end)-pd.DateOffset(years=2)+pd.Timedelta(days=1)).date()))
    ix=d.sample(d.scope(fit_start,fit_end),fit_rows,SEED)
    rng=np.random.default_rng(SEED);h=rng.integers(1,8,len(ix))
    X=d.feat(ix,h,columns)
    ci=d.sample(d.scope(cal_start,cal_end),CAL_ROWS,SEED+1)
    # All horizons have a separate chronologically held-out calibration curve.
    out={}
    for name in ("rise","save"):
        t=time.time();m=model(family);m.fit(X,d.labels(name,ix,h))
        calibrators=[]
        for horizon in HORIZONS:
            cv=d.feat(ci,horizon,columns);raw=m.predict_proba(cv)[:,1]
            cy=d.labels(name,ci,horizon)
            c=LogisticRegression(C=10,max_iter=100);c.fit(logit(raw),cy)
            calibrators.append(c)
        out[name]=(m,calibrators)
        print("fit",family,name,fit_start,fit_end,"rows",len(ix),"seconds",round(time.time()-t,1),flush=True)
    return out,{"fit_start":fit_start,"fit_end":fit_end,"cal_start":cal_start,"cal_end":cal_end,
                "fit_rows":len(ix),"calibration_rows":len(ci)}
def predict(d,models,start,end,columns=None):
    ix=np.flatnonzero(np.isfinite(d.p)&d.dates_mask(start,end)[None,:,None])
    pred={}
    for name,(m,cal) in models.items():
        v=np.full((len(HORIZONS),)+d.shape,np.nan,np.float32)
        for h in HORIZONS:
            raw=m.predict_proba(d.feat(ix,h,columns))[:,1]
            v[h-1].reshape(-1)[ix]=cal[h-1].predict_proba(logit(raw))[:,1]
        # Occurrence within H days is nested. Correct occasional crossing
        # probabilities using cumulative max (same postprocess for all folds).
        v=np.maximum.accumulate(v,axis=0)
        pred[name]=v
    return pred
def prediction_metrics(d,pred,scope):
    results={}
    for g,grade in enumerate(GRADES):
        rs={}
        for name,v in pred.items():
            hs={}
            for h in HORIZON_METRICS:
                m=scope[g];y=getattr(d,name)[g,h-1][m];pr=v[h-1,g][m]
                assert np.isfinite(pr).all()
                bins=[]
                for a in np.linspace(0,0.9,10):
                    sel=(pr>=a)&(pr<(a+.1) if a<.899 else pr<=1)
                    if sel.sum():bins.append({"n":int(sel.sum()),"pred":number(pr[sel].mean()),"actual":number(y[sel].mean())})
                ece=sum(x["n"]*abs(x["pred"]-x["actual"]) for x in bins)/len(y)
                hs[str(h)]={"n":len(y),"base_rate":number(y.mean()),"brier":number(brier_score_loss(y,pr)),
                    "ap":number(average_precision_score(y,pr)),"log_loss":number(log_loss(y,pr,labels=[0,1])),
                    "ece":ece,"calibration":bins}
            rs[name]=hs
        results[grade]=rs
    return results
def purchase(d,pred,h,params=None,champion=False):
    """Purchase on first qualifying decision, otherwise on the actual deadline.
    Every day's action only uses that day's prediction and remaining wait.
    """
    p=d.p;paid=np.full_like(p,np.nan);delay=np.full_like(p,-1,dtype=np.int8)
    for lag in range(h+1):
        rem=h-lag;tail=p.shape[1]-lag
        if rem==0:buy=np.ones((p.shape[0],tail,p.shape[2]),bool)
        elif champion:buy=d.schedule[:,lag:]==1
        else:
            threshold,wlong,wsoon=params
            s=pred["save"][rem-1,:,lag:];r=pred["rise"][rem-1,:,lag:];soon=pred["rise"][0,:,lag:]
            buy=(s-wlong*r-wsoon*soon<=threshold)|~np.isfinite(s)|~np.isfinite(r)
        dest=paid[:,:tail];ds=delay[:,:tail]
        sel=(ds<0)&buy;dest[sel]=p[:,lag:][sel];ds[sel]=lag
    return paid,delay
def oracle(d,h):
    return np.stack([np.minimum(p,forward(p,h,"min")) for p in d.p])
def policy_metric(d,paid,delay,scope,h,oracle_price=None):
    op=oracle(d,h) if oracle_price is None else oracle_price
    ret={}
    for g,grade in enumerate(GRADES):
        m=scope[g];v=paid[g][m];initial=d.p[g][m];regret=v-op[g][m]
        assert np.isfinite(v).all() and np.all(delay[g][m]>=0) and np.all(delay[g][m]<=h)
        ret[grade]={"n":len(v),"mean_paid":number(v.mean()),"regret":number(regret.mean()),
          "expensive10":number((v-initial>=9.999).mean()),"within2":number((regret<=2.001).mean()),
          "mean_wait":number(delay[g][m].mean()),"bought_now":number((delay[g][m]==0).mean()),
          "mean_saving_vs_now":number((initial-v).mean())}
    return ret
def tune_policy(d,pred,scope):
    # Predeclared objective, equal weight to 3d/7d and both grades; each
    # expensive wait (>=10c above arrival) receives an extra 10c penalty.
    # Fixed shared parameters rather than fitting separate station thresholds.
    # Slice the dev period for efficient grid search, preserving every outcome.
    # The purchase() routine remains full panel for final reporting.
    t_idx=np.where(scope.any(axis=(0,2)))[0]
    first,last=t_idx[0],t_idx[-1]+8
    class Slice:pass
    z=Slice();z.p=d.p[:,first:last];z.schedule=d.schedule[:,first:last]
    pp={k:v[:,:,first:last] for k,v in pred.items()}
    sc=scope[:,first:last];o={h:oracle(z,h) for h in (3,7)}
    candidates=[]
    for threshold in (0,.1,.2,.3,.4,.5,.6):
        for wlong in (0,.25,.5,1.0):
            for wsoon in (.5,1.5,3.0):
                param=(threshold,wlong,wsoon);scores=[]
                for h in (3,7):
                    paid,delay=purchase(z,pp,h,param)
                    metrics=policy_metric(z,paid,delay,sc,h,o[h])
                    scores.extend(x["regret"]+10*x["expensive10"] for x in metrics.values())
                candidates.append((float(np.mean(scores)),param))
    score,param=min(candidates,key=lambda x:x[0])
    return list(param),score
def alert_stats(d,scope,chosen):
    res={}
    for g,grade in enumerate(GRADES):
        available=scope[g]&(d.schedule[g]>0)
        sel=available&chosen[g]
        original_hit=available&(d.lead[g]>0)
        hit=sel&(d.lead[g]>0)
        ds,j=np.where(original_hit);distinct_all=set(zip(j,(ds+d.lead[g][original_hit]).tolist()))
        ds,j=np.where(hit);distinct=set(zip(j,(ds+d.lead[g][hit]).tolist()))
        n=int(sel.sum());hits=int(hit.sum());original=int(original_hit.sum())
        res[grade]={"scheduled":int(available.sum()),"original_hits":original,"fill":n,"hits":hits,
                     "precision7":hits/n if n else None,"retention":hits/original if original else None,
                     "distinct_rises":len(distinct),"distinct_original_rises":len(distinct_all),
                     "median_lead":number(np.median(d.lead[g][hit])) if hits else None,
                     "horizons":{str(h):{"hits":int((sel&(d.lead[g]>0)&(d.lead[g]<=h)).sum()),
                          "precision":int((sel&(d.lead[g]>0)&(d.lead[g]<=h)).sum())/n if n else None}
                          for h in (3,5,7)}}
    return res
def alert_selection(d,scope,score):
    """Grade-specific threshold with >=97% retained development hits (margin).
    Candidates are full-date probability or a blend with the original tier.
    No future labels decide if a scheduled alert exists.
    """
    rules={};chosen=np.zeros(d.shape,bool)
    for g,grade in enumerate(GRADES):
        m=scope[g]&(d.schedule[g]>0);y=d.lead[g][m]>0;best=None
        for weight in (0,.10,.25,.5,.75):
            v=(1-weight)*score[g][m]+weight*(d.schedule[g][m]==1)
            for thr in np.linspace(0,1,201):
                keep=v>=thr;hits=int((y&keep).sum())
                if hits<.97*y.sum() or not keep.any():continue
                precision=hits/keep.sum()
                value=(precision,hits,-weight,-thr)
                if best is None or value>best[0]:best=(value,float(weight),float(thr))
        if best is None:raise ValueError("No alert threshold")
        _,w,t=best;rules[grade]={"original_tier_weight":w,"threshold":t}
        chosen[g]=((1-w)*score[g]+w*(d.schedule[g]==1)>=t)&(d.schedule[g]>0)
    return rules,alert_stats(d,scope,chosen)
def apply_alert_rules(d,score,rules):
    out=np.zeros(d.shape,bool)
    for g,grade in enumerate(GRADES):
        r=rules[grade];w=r["original_tier_weight"];t=r["threshold"]
        out[g]=((1-w)*score[g]+w*(d.schedule[g]==1)>=t)&(d.schedule[g]>0)
    return out
def all_policy_metrics(d,pred,scope,params):
    ret={}
    for h in (3,5,7):
        paid,delay=purchase(d,pred,h,params)
        ret[str(h)]=policy_metric(d,paid,delay,scope,h)
    return ret
def champion_metrics(d,scope):
    ret={}
    for h in (3,5,7):
        paid,delay=purchase(d,None,h,champion=True);op=oracle(d,h)
        ret[str(h)]=policy_metric(d,paid,delay,scope,h,op)
    return ret
def interval_ci(d,scope,pred,params,h=7):
    # Paired, contiguous 42-day market-wide blocks. Both model and original
    # use the exact same station-days; cluster resampling, not iid rows.
    p,_=purchase(d,pred,h,params);base,_=purchase(d,None,h,champion=True)
    rng=np.random.default_rng(SEED);out={}
    for g,grade in enumerate(GRADES):
        t=np.where(scope[g].any(1))[0];first,last=t[0],t[-1]
        blocks=[]
        for i in range(first,last+1,42):
            m=scope[g,i:i+42];a=p[g,i:i+42][m];b=base[g,i:i+42][m];v=d.p[g,i:i+42][m]
            if len(a):blocks.append([len(a),np.sum(a-b),np.sum((a-v>=9.999).astype(int)-(b-v>=9.999).astype(int))])
        blocks=np.array(blocks);samples=[]
        for _ in range(1000):
            x=blocks[rng.integers(0,len(blocks),len(blocks))].sum(0);samples.append(x[1:]/x[0])
        lo,hi=np.quantile(samples,[.025,.975],axis=0)
        out[grade]={"blocks":len(blocks),"regret_difference_ci":[float(lo[0]),float(hi[0])],
                    "expensive_rate_difference_ci":[float(lo[1]),float(hi[1])]}
    return out
def main():
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--data",type=Path,default=Path(".data/phase2"))
    cli.add_argument("--threads",type=int,default=4)
    cli.add_argument("--dev-only",action="store_true")
    cli.add_argument("--skip-dev",action="store_true")
    args=cli.parse_args()
    d=Data(args.data);path=args.data/"model-results.json"
    with threadpool_limits(limits=args.threads):
        if args.skip_dev:
            res=json.loads(path.read_text())
        else:
            res={"feature_names":d.names.tolist(),"feature_groups":d.groups.tolist(),
                 "dev":{},"folds":{},"seed":SEED,"fit_limit":FIT_ROWS,"calibration_limit":CAL_ROWS}
            scope=d.scope(*DEV)
            res["dev"]["champion"]={"policies":champion_metrics(d,scope),
                                  "alerts":alert_stats(d,scope,d.schedule==1)}
            for family in FAMILIES:
                fit,meta=fit_pair(d,family,"2022-12-31","2023-01-01","2023-04-30")
                pred=predict(d,fit,*DEV)
                params,objective=tune_policy(d,pred,scope)
                rule,alerts=alert_selection(d,scope,pred["rise"][6])
                res["dev"][family]={"split":meta,"policy_params":params,"policy_objective":objective,
                    "alert_rules":rule,"predictions":prediction_metrics(d,pred,scope),
                    "alerts":alerts,"policies":all_policy_metrics(d,pred,scope,params)}
                print("DEVELOPMENT",family,params,objective,"alerts",[(g,v["precision7"],v["retention"]) for g,v in alerts.items()],flush=True)
                path.write_text(json.dumps(res,indent=2,allow_nan=False)+"\n")
            winner=min(FAMILIES,key=lambda f:res["dev"][f]["policy_objective"])
            # Notification choice selected separately by average development
            # precision, subject to development retention constraint in alert rule.
            alert_winner=max(FAMILIES,key=lambda f:np.mean([x["precision7"] for x in res["dev"][f]["alerts"].values()]))
            res["selected_policy"]=winner;res["selected_alert"]=alert_winner
            print("LOCK",winner,alert_winner,flush=True);path.write_text(json.dumps(res,indent=2,allow_nan=False)+"\n")
        if args.dev_only:return
        for label,fit_end,cal_start,cal_end,start,end in FOLDS:
            if label in res["folds"] and all(f in res["folds"][label] for f in FAMILIES):continue
            scope=d.scope(start,end);r=res["folds"].setdefault(label,{})
            r["champion"]={"policies":champion_metrics(d,scope),"alerts":alert_stats(d,scope,d.schedule==1)}
            for family in FAMILIES:
                if family in r:continue
                fit,meta=fit_pair(d,family,fit_end,cal_start,cal_end)
                pred=predict(d,fit,start,end)
                dev=res["dev"][family];params=dev["policy_params"];rule=dev["alert_rules"]
                a=apply_alert_rules(d,pred["rise"][6],rule)
                r[family]={"split":meta,"predictions":prediction_metrics(d,pred,scope),
                           "policies":all_policy_metrics(d,pred,scope,params),
                           "alerts":alert_stats(d,scope,a)}
                if family==res["selected_policy"]:
                    r[family]["paired_uncertainty"]=interval_ci(d,scope,pred,params)
                    if label=="2026":
                        dump({"family":family,"names":d.names.tolist(),"models":fit,"policy_params":params,
                              "alert_rules":rule,"split":meta},args.data/"research-model.joblib",compress=3)
                        # Keep 2026 probabilities locally for later error analysis.
                        mask=d.dates_mask(start,end)
                        np.savez_compressed(args.data/"selected-2026-predictions.npz",
                            rise=pred["rise"][:,:,mask],save=pred["save"][:,:,mask],dates=d.dates[mask].to_numpy())
                print("EVAL",label,family,[(g,v["regret"],v["expensive10"]) for g,v in r[family]["policies"]["7"].items()],
                    [(g,v["precision7"],v["retention"]) for g,v in r[family]["alerts"].items()],flush=True)
                path.write_text(json.dumps(res,indent=2,allow_nan=False)+"\n")
if __name__=="__main__":main()
