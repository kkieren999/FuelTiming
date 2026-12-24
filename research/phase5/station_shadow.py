"""Freeze a secondary, exploratory station-calibrated shadow challenger.

The primary development selection still favours Phase 4. This checkpoint
does not replace it: test the limited 2026 cheap-station findings on genuinely
unseen data. Phase 3/4 freezes and alert tiers stay unchanged.
"""
from pathlib import Path
import argparse,json
import numpy as np
from threadpoolctl import threadpool_limits
from personalized import (Data,GRADES,ROOT,BASE,H,NAMES,Expanded,extra_features,local_cohort,station_features,
                          fit_pair,logit,site_offsets,correct_site,slice_data,slice_pred,route,purchase,measures,objective,paired)
from regime_shadow import (NAMES as REGIME_NAMES,score as verify_phase4_archive,candidate_forecast as phase4_forecast)
from export_model import export,predict_portable
from frozen import load_lock as phase3_lock,array_hash,sha,ARCHIVE_START,PROSPECTIVE_START,HIST_END
HERE=Path(__file__).resolve().parent;MODEL=HERE/"results/station-shadow.json";LOCK=HERE/"results/station-freeze.json"
PARAM=[0,1,5]
CODE=["phase5/personalized.py","phase5/protocol.json","phase5/station_shadow.py","phase5/results/station-shadow.json",
      "phase4/results/regime-freeze.json","phase3/results/freeze.json"]
def require(ok,msg):
    if not ok:raise ValueError(msg)
def freeze(path):
    require(not MODEL.exists() and not LOCK.exists(),"never overwrite frozen challenger")
    old=phase3_lock();d=Data(path);require(str(d.dates[-1].date())==HIST_END,"historical cutoff mismatch")
    for i,g in enumerate(GRADES):
        require(array_hash(d.X[i])==old["historical_arrays"][g]["X"],"historical feature mismatch")
        require(array_hash(d.p[i])==old["historical_arrays"][g]["price"],"historical price mismatch")
    c=local_cohort(d);x=extra_features(d);s=station_features(d,c)
    rich=Expanded(d,np.concatenate([x,s],axis=-1))
    fit,split=fit_pair(rich,"logistic","2026-06-30","2026-07-01",HIST_END)
    offsets=site_offsets(d,rich,fit,"2026-07-01",HIST_END)
    a=export(fit,list(d.names)+REGIME_NAMES+NAMES,PARAM,split,
       "Exploratory Phase 5 station-calibrated model; route only for primary cheap stations. Phase 4 selected on development; no live deployment.")
    ix=d.sample(np.isfinite(d.p),5000,5426)
    got=predict_portable(a,np.column_stack([d.Xflat[ix],rich.extra[ix]]));errs={}
    for k,(m,cal) in fit.items():
        ref=np.maximum.accumulate(np.stack([cal[h-1].predict_proba(logit(m.predict_proba(rich.feat(ix,h))[:,1]))[:,1] for h in range(1,8)]),axis=0)
        errs[k]=float(np.max(np.abs(got[k]-ref)));require(errs[k]<2e-5,"portable prediction mismatch")
    a["sites"]=d.sites.tolist();a["grades"]=list(GRADES);a["station_offsets"]={k:v.tolist() for k,v in offsets.items()}
    a["portable_verification_max_abs_error"]=errs
    # Compact machine-readable JSON while preserving full numeric precision.
    MODEL.write_text(json.dumps(a,separators=(",",":"),allow_nan=False)+"\n")
    lock={"freeze_date_aest":"2026-12-24","historical_end":HIST_END,"unseen_archive_start":ARCHIVE_START,
          "strict_prospective_start":PROSPECTIVE_START,"status":"exploratory station shadow; primary development selection was Phase 4",
          "station_feature_prefix":{g:array_hash(s[i]) for i,g in enumerate(GRADES)},
          "primary_cheap_prefix":{g:array_hash(c["primary"][i]) for i,g in enumerate(GRADES)},
          "code_sha256":{k:sha(ROOT/k) for k in CODE},
          "gate":"Both grades: at least six complete 42-day market blocks, 1000 primary cheap windows and 30 distinct cheap sites per grade. At 7 days >=10% reduction in costly-wait rate, <=0.10c/L excess regret, <=1 percentage point decrease in within2, paired 95% upper costly-wait interval below zero. No worsening 3/5-day combined regret+10*risk objective. Human review; no auto-promote."}
    LOCK.write_text(json.dumps(lock,indent=2,allow_nan=False)+"\n")
    print("station shadow verified",errs,flush=True)
def predict_candidate(d,x,s,start,end):
    a=json.loads(MODEL.read_text())
    require(a["features"]==list(d.names)+REGIME_NAMES+NAMES,"schema mismatch")
    require(a["sites"]==d.sites.tolist() and a["grades"]==list(GRADES),"station mapping mismatch")
    xf=x.reshape(d.p.size,x.shape[-1]);sf=s.reshape(d.p.size,s.shape[-1])
    ix=np.flatnonzero(np.isfinite(d.p)&d.dates_mask(start,end)[None,:,None])
    out={k:np.full((7,)+d.shape,np.nan,np.float32) for k in ("rise","save")}
    for block in np.array_split(ix,max(1,len(ix)//20000)):
        f=np.column_stack([d.Xflat[block],xf[block],sf[block]])
        v=predict_portable(a,f)
        for k in out:out[k].reshape(7,-1)[:,block]=v[k]
    return correct_site(out,{k:np.asarray(v,np.float32) for k,v in a["station_offsets"].items()})
def score(path):
    lock=json.loads(LOCK.read_text())
    for k,v in lock["code_sha256"].items():require(sha(ROOT/k)==v,"frozen source changed: "+k)
    verify=verify_phase4_archive(path);old=phase3_lock();d=Data(path)
    x=extra_features(d);c=local_cohort(d);s=station_features(d,c)
    for i,g in enumerate(GRADES):
        require(array_hash(s[i,:old["days"]])==lock["station_feature_prefix"][g],"station feature prefix changed")
        require(array_hash(c["primary"][i,:old["days"]])==lock["primary_cheap_prefix"][g],"cheap cohort prefix changed")
    end=str(d.dates[-1].date());out={"status":"PENDING","end":end,"new_source_sha256":verify["new_source_sha256"],"periods":{}}
    for mode,start in (("unseen_archive",ARCHIVE_START),("strict_prospective",PROSPECTIVE_START)):
        vr=verify["periods"][mode]
        if vr["status"]=="PENDING_NO_MATURE_WINDOWS":out["periods"][mode]=vr;continue
        z,groups,i,j=slice_data(d,start,end,c);scope=groups["primary"];n=scope.sum(axis=(1,2))
        if not all(n):
            out["periods"][mode]={"status":"PENDING_NO_CHEAP_WINDOWS","n":dict(zip(GRADES,map(int,n)))};continue
        b=slice_pred(phase4_forecast(d,x,start,end),i,j)
        p=slice_pred(predict_candidate(d,x,s,start,end),i,j)
        ba={h:purchase(z,b,h,BASE) for h in H};ca={h:route(z,b,p,c["primary"][:,i:j],h,PARAM) for h in H}
        before=measures(z,ba,scope);after=measures(z,ca,scope);ci=paired(z,ca[7][0],ba[7][0],scope)
        enough=vr["complete_42_day_blocks"]>=6 and min(n)>=1000 and all(scope[g].any(0).sum()>=30 for g in range(2))
        gates=[]
        for g in GRADES:
            b7=before["7"][g];a7=after["7"][g]
            gates.extend([b7["expensive10"]>0 and a7["expensive10"]<=.9*b7["expensive10"],
                          a7["regret"]<=b7["regret"]+.10,a7["within2"]>=b7["within2"]-.01,
                          ci[g]["costly_wait_difference_ci"][1]<0])
            for h in ("3","5"):
                u=before[h][g];v=after[h][g]
                gates.append(v["regret"]+10*v["expensive10"]<=u["regret"]+10*u["expensive10"])
        out["periods"][mode]={"status":"INSUFFICIENT_MATURE_DATA" if not enough else ("MEETS_PROPOSED_RESEARCH_GATE" if all(gates) else "DOES_NOT_MEET_PROPOSED_RESEARCH_GATE"),
              "n":dict(zip(GRADES,map(int,n))),"complete_42_day_blocks":vr["complete_42_day_blocks"],
              "phase4_shadow":before,"station_shadow":after,"paired_7d_primary":ci}
    out["status"]=out["periods"]["strict_prospective"]["status"]
    return out
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("action",choices=["freeze","score"])
    p.add_argument("--data",type=Path,default=Path(".data/phase2"));p.add_argument("--holdout",type=Path,default=Path(".data/phase3/holdout"))
    p.add_argument("--out",type=Path,default=Path(".data/phase5/station-validation.json"));a=p.parse_args()
    with threadpool_limits(limits=4):
        if a.action=="freeze":freeze(a.data)
        else:
            v=score(a.holdout);a.out.write_text(json.dumps(v,indent=2,allow_nan=False)+"\n");print(v["status"])
if __name__=="__main__":main()
