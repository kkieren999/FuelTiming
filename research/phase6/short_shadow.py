"""Portable, frozen short-horizon research candidates and future evaluator.

No pickle, no automatic promotion. Phase 6's dev-selected event model is
distinct from the post-hoc promising short cost model. Phase 5 direct cost
is frozen alongside it to compare both honestly in new data.
"""
from pathlib import Path
import argparse,json,gzip
import numpy as np
from scipy.special import expit
from sklearn.linear_model import LogisticRegression
from threadpoolctl import threadpool_limits
from short_horizon import (Data,GRADES,ROOT,H,BASE,SEED,Expanded,extra_features,local_cohort,station_features,
    teacher,wait_outcome,wait_decision,cost_preds,measures,paired,objective,slice_data,slice_pred,
    regressor,model,logit,purchase,event_metrics,require)
from personalized import NAMES as STATION_NAMES
from regime_shadow import NAMES as REGIME_NAMES,candidate_forecast as phase4_forecast
from station_shadow import score as verify_phase5_archive
from frozen import load_lock as phase3_lock,array_hash,sha,ARCHIVE_START,PROSPECTIVE_START,HIST_END
HERE=Path(__file__).resolve().parent;MODEL=HERE/"results/short-shadow.json.gz";LOCK=HERE/"results/short-freeze.json"
CODE=["phase6/short_horizon.py","phase6/short_shadow.py","phase6/protocol.json","phase6/results/short-shadow.json.gz",
      "phase5/results/station-freeze.json","phase4/results/regime-freeze.json","phase3/results/freeze.json"]
def pack(m):
    """Export each single-output numerical HGB tree, including NaN routing."""
    trees=[]
    for stage in m._predictors:
        require(len(stage)==1,"only scalar models supported")
        n=stage[0].nodes
        require(not n["is_categorical"].any(),"categorical model unsupported")
        trees.append({"value":n["value"].tolist(),"feature":n["feature_idx"].tolist(),
            "threshold":[float(v) if np.isfinite(v) else str(float(v)) for v in n["num_threshold"]],"missing_left":n["missing_go_to_left"].tolist(),
            "left":n["left"].tolist(),"right":n["right"].tolist(),"leaf":n["is_leaf"].tolist()})
    return {"intercept":float(np.asarray(m._baseline_prediction).ravel()[0]),"trees":trees}
def raw_predict(a,x):
    x=np.asarray(x,dtype=np.float64);out=np.full(len(x),a["intercept"],np.float64);r=np.arange(len(x))
    for t in a["trees"]:
        node=np.zeros(len(x),np.int32)
        val=np.asarray(t["value"]);fe=np.asarray(t["feature"],int);th=np.asarray(t["threshold"],dtype=float)
        miss=np.asarray(t["missing_left"],bool);left=np.asarray(t["left"],int);right=np.asarray(t["right"],int);leaf=np.asarray(t["leaf"],bool)
        for _ in range(len(val)+1):
            active=~leaf[node]
            if not active.any():break
            rr=r[active];nn=node[active];v=x[rr,fe[nn]]
            choose=np.where(np.isnan(v),miss[nn],v<=th[nn]);node[active]=np.where(choose,left[nn],right[nn])
        else:raise ValueError("cyclic tree")
        out+=val[node]
    return out
def cal_pack(c):return {"coef":float(c.coef_[0,0]),"intercept":float(c.intercept_[0])}
def prob_predict(a,x,calibration):
    p=np.clip(expit(raw_predict(a,x)),1e-5,1-1e-5)
    return expit(np.log(p/(1-p))*calibration["coef"]+calibration["intercept"])

def fit_event_artifact(d,base):
    ix=d.sample(d.scope(str(d.dates[0].date()),"2026-06-30"),150000,SEED)
    ci=d.sample(d.scope("2026-07-01",HIST_END),70000,SEED+1)
    h=np.random.default_rng(SEED).integers(1,6,len(ix));xx=base.feat(ix,h);art={};models={}
    for k in ("rise","save"):
        m=model("boosted_expanding");m.fit(xx,d.labels(k,ix,h));cal=[]
        for hh in H:
            clf=LogisticRegression(C=10,max_iter=100)
            clf.fit(logit(m.predict_proba(base.feat(ci,hh))[:,1]),d.labels(k,ci,hh));cal.append(clf)
        art[k]={"tree":pack(m),"calibration":[cal_pack(v) for v in cal]};models[k]=(m,cal)
    m=model("boosted_expanding");m.fit(base.feat(ix,1),d.labels("rise",ix,1))
    cal=LogisticRegression(C=10,max_iter=100);cal.fit(logit(m.predict_proba(base.feat(ci,1))[:,1]),d.labels("rise",ci,1))
    art["rise1"]={"tree":pack(m),"calibration":[cal_pack(cal)]};models["rise1"]=(m,[cal])
    return art,models

def freeze(path,outdir):
    require(not MODEL.exists() and not LOCK.exists(),"never overwrite frozen research candidate")
    old=phase3_lock();d=Data(path);require(str(d.dates[-1].date())==HIST_END,"historical cutoff")
    for i,g in enumerate(GRADES):
        require(array_hash(d.X[i])==old["historical_arrays"][g]["X"],"features mismatch")
        require(array_hash(d.p[i])==old["historical_arrays"][g]["price"],"price mismatch")
    c=local_cohort(d);x=extra_features(d);s=station_features(d,c);base=Expanded(d,x);rich=Expanded(d,np.concatenate([x,s],axis=-1))
    ready=np.zeros(d.shape,bool);delta=np.full((7,)+d.shape,np.nan,np.float32)
    def update(z,groups,i,j,acts,b):
        ready[:,i:j]=groups["all"]
        for h in range(1,8):delta[h-1,:,i:j]=wait_outcome(z,acts,h)[0]-z.p
    def fit_regs():
        ix=d.sample(ready,150000,SEED);g,t,s=np.unravel_index(ix,d.shape)
        w=np.where(c["primary"].reshape(-1)[ix],2.,1.);out={}
        for name,hi in (("phase5_direct",7),("short_direct",5)):
            h=np.random.default_rng(SEED).integers(1,hi+1,len(ix));v=delta[h-1,g,t,s]
            require(np.isfinite(v).all(),"unmatured teacher label")
            m=regressor();m.fit(rich.feat(ix,h),(v+10*(v>=9.999)).astype(np.float32),sample_weight=w);out[name]=m
        return out
    for y in (2021,2022,2023,2024,2025):
        update(*teacher(d,base,c,f"{y-1}-06-30",f"{y-1}-07-01",f"{y-1}-12-31",f"{y}-01-01",f"{y}-12-31"))
        print("Freeze teacher",y,int(ready.sum()),flush=True)
    # Verify exact 2026 incremental comparison on identical historical rows
    # BEFORE using the matured 2026 labels to fit the future shadow model.
    m=fit_regs()
    z,groups,i,j,acts,b=teacher(d,base,c,"2025-06-30","2025-07-01","2025-12-31","2026-01-01",HIST_END)
    pp=cost_preds(d,rich,z,i,j,m);cheap=c["primary"][:,i:j]
    actions={k:wait_decision(z,acts,v,cheap,1.) for k,v in pp.items()}
    prior=json.loads((outdir/"results.json").read_text())["folds"]["2026"]
    met={k:measures(z,v,groups["primary"]) for k,v in actions.items()}
    for k in met:require(met[k]==prior["families"][k]["metrics"]["primary"],"2026 independent rerun mismatch "+k)
    inc={"status":"descriptive paired 2026 historical result, not independent validation",
         "phase5_direct":met["phase5_direct"],"short_direct":met["short_direct"],
         "paired_vs_phase5":{str(h):paired(z,actions["short_direct"][h][0],actions["phase5_direct"][h][0],groups["primary"]) for h in H}}
    (outdir/"paired-vs-phase5.json").write_text(json.dumps(inc,indent=2,allow_nan=False)+"\n")
    print("Verified 2026 phase5 and phase6 outcomes exactly",flush=True)
    update(z,groups,i,j,acts,b);del m,pp,actions
    regs=fit_regs();event,events=fit_event_artifact(d,base)
    a={"description":"Frozen before new official archive. Direct cost model is exploratory after retrospective results; event model selected in 2023 but trading policy mixed. Phase5 direct frozen comparator. No live activation.",
       "fit_cutoff":HIST_END,"teacher_years":[2021,2022,2023,2024,2025,2026],
       "cost_features":list(d.names)+REGIME_NAMES+STATION_NAMES,"event_features":list(d.names)+REGIME_NAMES,
       "direct_threshold":1.0,"event_policy":[0,1,5],
       "regressors":{k:pack(v) for k,v in regs.items()},"events":event,"verification":{}}
    ix=d.sample(np.isfinite(d.p),4000,761)
    for k,m in regs.items():
        err=max(float(np.max(np.abs(raw_predict(a["regressors"][k],rich.feat(ix,h))-m.predict(rich.feat(ix,h))))) for h in H)
        a["verification"][k]=err;require(err<1e-8,"regression export mismatch")
    for k,(m,cal) in events.items():
        hs=(1,) if k=="rise1" else H;v=[]
        for n,h in enumerate(hs):
            xx=base.feat(ix,h)
            got=prob_predict(event[k]["tree"],xx,event[k]["calibration"][n])
            wanted=cal[n].predict_proba(logit(m.predict_proba(xx)[:,1]))[:,1]
            v.append(float(np.max(np.abs(got-wanted))))
        a["verification"][k]=max(v);require(max(v)<1e-8,"risk export mismatch")
    MODEL.write_bytes(gzip.compress(json.dumps(a,separators=(",",":"),allow_nan=False).encode(),mtime=0))
    lock={"date_aest":"2026-12-24","status":"secondary exploratory short-cost and dev-selected price event radar; Phase5 direct comparison",
       "historical_end":HIST_END,"strict_prospective_start":PROSPECTIVE_START,"unseen_archive_start":ARCHIVE_START,
       "station_prefix":{g:array_hash(s[i]) for i,g in enumerate(GRADES)},"regime_prefix":{g:array_hash(x[i]) for i,g in enumerate(GRADES)},
       "cheap_prefix":{g:array_hash(c["primary"][i]) for i,g in enumerate(GRADES)},
       "code_sha256":{k:sha(ROOT/k) for k in CODE},
       "gate":"Both grades: >=6 complete 42-day market blocks, >=1000 cheap arrivals, >=30 distinct cheap stations. Against frozen Phase5 direct, average 1–5-day costly wait rate >=10% lower, average regret no higher; every horizon regret <=0.10c/L worse; paired 5-day costly-wait interval upper <0. Compare 24h and 1–5-day actual hike ranking vs Phase4 separately. Human review only."}
    LOCK.write_text(json.dumps(lock,indent=2,allow_nan=False)+"\n");print("Portable verification",a["verification"],flush=True)
def inference(d,x,s,start,end,i,j):
    a=json.loads(gzip.decompress(MODEL.read_bytes()))
    require(a["cost_features"]==list(d.names)+REGIME_NAMES+STATION_NAMES,"cost schema mismatch")
    require(a["event_features"]==list(d.names)+REGIME_NAMES,"event schema mismatch")
    ix=np.flatnonzero(np.isfinite(d.p)&d.dates_mask(start,end)[None,:,None])
    shape=(5,d.shape[0],j-i,d.shape[2]);cost={k:np.full(shape,np.nan,np.float32) for k in a["regressors"]}
    event={k:np.full(shape,np.nan,np.float32) for k in ("rise","save")}
    xf=x.reshape(d.p.size,x.shape[-1]);sf=s.reshape(d.p.size,s.shape[-1])
    for block in np.array_split(ix,max(1,len(ix)//12000)):
        g,t,jj=np.unravel_index(block,d.shape);base=np.column_stack([d.Xflat[block],xf[block]]);rich=np.column_stack([base,sf[block]])
        for h in H:
            a1=np.column_stack([rich,np.full(len(block),h)]);b1=np.column_stack([base,np.full(len(block),h)])
            for k,v in a["regressors"].items():cost[k][h-1,g,t-i,jj]=raw_predict(v,a1)
            for k in ("rise","save"):
                head="rise1" if k=="rise" and h==1 else k;v=a["events"][head]
                event[k][h-1,g,t-i,jj]=prob_predict(v["tree"],b1,v["calibration"][0 if head=="rise1" else h-1])
    return cost,{k:np.maximum.accumulate(v,axis=0) for k,v in event.items()}
def score(path):
    lock=json.loads(LOCK.read_text())
    for k,v in lock["code_sha256"].items():require(sha(ROOT/k)==v,"frozen source changed "+k)
    verify=verify_phase5_archive(path);d=Data(path);old=phase3_lock()
    x=extra_features(d);c=local_cohort(d);s=station_features(d,c)
    for i,g in enumerate(GRADES):
        for key,data in (("station_prefix",s[i]),("regime_prefix",x[i]),("cheap_prefix",c["primary"][i])):
            require(array_hash(data[:old["days"]])==lock[key][g],key+" changed "+g)
    end=str(d.dates[-1].date());out={"end":end,"status":"PENDING","new_source_sha256":verify["new_source_sha256"],"periods":{}}
    for mode,start in (("unseen_archive",ARCHIVE_START),("strict_prospective",PROSPECTIVE_START)):
        vr=verify["periods"][mode]
        if vr["status"] in ("PENDING_NO_MATURE_WINDOWS","PENDING_NO_CHEAP_WINDOWS"):
            out["periods"][mode]=vr;continue
        z,groups,i,j=slice_data(d,start,end,c);scope=groups["primary"];n=scope.sum(axis=(1,2))
        if not all(n):out["periods"][mode]={"status":"PENDING_NO_CHEAP_WINDOWS","n":dict(zip(GRADES,map(int,n)))};continue
        b=slice_pred(phase4_forecast(d,x,start,end),i,j)
        acts={0:(z.p.copy(),np.zeros(z.shape,np.int8))};acts.update({h:purchase(z,b,h,BASE) for h in H})
        pp,ep=inference(d,x,s,start,end,i,j);cheap=c["primary"][:,i:j]
        action={k:wait_decision(z,acts,v,cheap,1.) for k,v in pp.items()};met={k:measures(z,v,scope) for k,v in action.items()}
        met["phase4"]=measures(z,acts,scope);ci=paired(z,action["short_direct"][5][0],action["phase5_direct"][5][0],scope)
        enough=vr["complete_42_day_blocks"]>=6 and min(n)>=1000 and all(scope[g].any(0).sum()>=30 for g in range(2))
        gates=[]
        for g in GRADES:
            u=[met["phase5_direct"][str(h)][g] for h in H];v=[met["short_direct"][str(h)][g] for h in H]
            ur=np.mean([q["expensive10"] for q in u]);vrisk=np.mean([q["expensive10"] for q in v])
            gates.extend([ur>0 and vrisk<=.9*ur,np.mean([q["regret"] for q in v])<=np.mean([q["regret"] for q in u]),
                          all(y["regret"]<=x["regret"]+.1 for x,y in zip(u,v)),ci[g]["costly_wait_difference_ci"][1]<0])
        out["periods"][mode]={"status":"INSUFFICIENT_MATURE_DATA" if not enough else ("MEETS_PROPOSED_RESEARCH_GATE" if all(gates) else "DOES_NOT_MEET_PROPOSED_RESEARCH_GATE"),
             "n":dict(zip(GRADES,map(int,n))),"complete_42_day_blocks":vr["complete_42_day_blocks"],"metrics":met,"paired_5d_vs_phase5":ci,"event_probability":event_metrics(z,b,ep,scope)}
    out["status"]=out["periods"]["strict_prospective"]["status"];return out
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("action",choices=["freeze","score"])
    p.add_argument("--data",type=Path,default=Path(".data/phase2"));p.add_argument("--holdout",type=Path,default=Path(".data/phase3/holdout"))
    p.add_argument("--outdir",type=Path,default=Path(".data/phase6"));a=p.parse_args()
    with threadpool_limits(limits=3):
        if a.action=="freeze":freeze(a.data,a.outdir)
        else:
            r=score(a.holdout);(a.outdir/"short-validation.json").write_text(json.dumps(r,indent=2,allow_nan=False)+"\n");print(r["status"])
if __name__=="__main__":main()
