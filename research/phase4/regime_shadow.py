"""Freeze an exploratory stable annual regime-feature challenger for future testing.

No promotion based on retrospective ablations; Phase 3's original frozen
shadow model remains unchanged. Score only the already-verified unseen archive
and strict prospective periods using the same immutable station cohort.
"""
from pathlib import Path
import argparse,json
import numpy as np
from threadpoolctl import threadpool_limits
from adaptive import (Data,GRADES,ROOT,BASE,extra_features,fit_pair,logit,
                      portable_forecasts,purchases,measures,paired,sliced,market_context)
from ablation import Expanded
from export_model import export,predict_portable
from frozen import load_lock as load_phase3_lock,score as verify_phase3_archive,array_hash,sha
from frozen import ARCHIVE_START,PROSPECTIVE_START,HIST_END
HERE=Path(__file__).resolve().parent
MODEL=HERE/"results/regime-shadow.json"
LOCK=HERE/"results/regime-freeze.json"
PHASE2=ROOT/"phase2/results/shadow-model.json"
NAMES=["market_change_28","market_abs_daily_change_mean14","market_abs_daily_change_mean60",
       "market_realized_rise7_rate28","market_realized_save7_rate28",
       "own_realized_rise7_rate42","own_realized_save7_rate42","own_mean_daily_change14"]
CODE=["phase4/adaptive.py","phase4/ablation.py","phase4/regime_shadow.py","phase4/protocol.json",
      "phase3/results/freeze.json","phase4/results/regime-shadow.json"]
def require(ok,msg):
    if not ok:raise ValueError(msg)
def freeze(path):
    require(not MODEL.exists() and not LOCK.exists(),"do not overwrite frozen shadow")
    old=load_phase3_lock()
    d=Data(path);require(str(d.dates[-1].date())==HIST_END,"training requires frozen cutoff")
    for g,grade in enumerate(GRADES):
        require(array_hash(d.X[g])==old["historical_arrays"][grade]["X"],"historical feature mismatch")
        require(array_hash(d.p[g])==old["historical_arrays"][grade]["price"],"historical price mismatch")
    x=extra_features(d);z=Expanded(d,x)
    fit,split=fit_pair(z,"logistic","2026-06-30","2026-07-01",HIST_END)
    artifact=export(fit,list(d.names)+NAMES,BASE,split,
        "Exploratory annual logistic policy with 8 extra causal regime features; selected for future shadow evaluation after retrospective diagnostics, not deployment.")
    ix=d.sample(np.isfinite(d.p),5000,9345)
    got=predict_portable(artifact,np.column_stack((d.Xflat[ix],z.extra[ix])))
    errors={}
    for k,(m,cal) in fit.items():
        ref=np.maximum.accumulate(np.stack([cal[h-1].predict_proba(logit(m.predict_proba(z.feat(ix,h))[:,1]))[:,1] for h in range(1,8)]),axis=0)
        errors[k]=float(np.max(np.abs(got[k]-ref)))
        require(errors[k]<2e-5,"portable forecast mismatch")
    artifact["portable_verification_max_abs_error"]=errors
    MODEL.write_text(json.dumps(artifact,indent=2,allow_nan=False)+"\n")
    lock={"freeze_date_aest":"2026-12-24","status":"exploratory shadow challenger; no independent accuracy measured",
          "historical_end":HIST_END,"unseen_archive_start":ARCHIVE_START,"strict_prospective_start":PROSPECTIVE_START,
          "additional_features":NAMES,"additional_feature_prefix":{g:array_hash(x[i]) for i,g in enumerate(GRADES)},
          "code_sha256":{k:sha(ROOT/k) for k in CODE},
          "rule":"fixed shadow weights, Phase 2 purchase rule; no tuning on unseen data",
          "proposed_gate":"at least six complete 42-day blocks and 1000 windows per grade; >=10% regret reduction at 7 days, non-increased regret and costly-wait rate at all 3/5/7 day horizons, and 7-day paired 95% regret interval upper bound below zero, both grades; no auto-deployment"}
    LOCK.write_text(json.dumps(lock,indent=2,allow_nan=False)+"\n")
    print("Frozen extra regime features and verified portable weights",errors,flush=True)

def candidate_forecast(d,x,start,end):
    artifact=json.loads(MODEL.read_text())
    require(artifact["features"]==list(d.names)+NAMES,"regime schema mismatch")
    ix=np.flatnonzero(np.isfinite(d.p)&d.dates_mask(start,end)[None,:,None])
    out={k:np.full((7,)+d.shape,np.nan,np.float32) for k in ("rise","save")}
    xf=x.reshape(d.p.size,x.shape[-1])
    for block in np.array_split(ix,max(1,len(ix)//20000)):
        v=predict_portable(artifact,np.column_stack([d.Xflat[block],xf[block]]))
        for key in out:out[key].reshape(7,-1)[:,block]=v[key]
    return out

def score(path):
    lock=json.loads(LOCK.read_text())
    for k,v in lock["code_sha256"].items():require(sha(ROOT/k)==v,"changed frozen source/model "+k)
    verify=verify_phase3_archive(path)
    d=Data(path);end=str(d.dates[-1].date());x=extra_features(d);old=load_phase3_lock()
    for i,g in enumerate(GRADES):require(array_hash(x[i,:old["days"]])==lock["additional_feature_prefix"][g],"regime prefix changed")
    out={"status":"PENDING","end":end,"new_source_sha256":verify["new_source_sha256"],"periods":{}}
    phase2=json.loads(PHASE2.read_text())
    for mode,start in (("unseen_archive",ARCHIVE_START),("strict_prospective",PROSPECTIVE_START)):
        oldrow=verify["periods"][mode]
        if oldrow["status"]=="PENDING_NO_MATURE_WINDOWS":
            out["periods"][mode]=oldrow;continue
        z,b,c,i,j=sliced(d,portable_forecasts(d,phase2,start,end),start,end,market_context(d))
        cand=candidate_forecast(d,x,start,end);pp={k:v[:,:,i:j] for k,v in cand.items()}
        sc=d.scope(start,end)[:,i:j]
        ba=purchases(z,b);ca=purchases(z,pp)
        base=measures(z,ba,sc);challenger=measures(z,ca,sc)
        row={"status":"INSUFFICIENT_MATURE_DATA","n":oldrow["n"],"complete_42_day_blocks":oldrow["complete_42_day_blocks"],
             "phase2_shadow":base,"regime_shadow":challenger}
        enough=row["complete_42_day_blocks"]>=6 and min(row["n"].values())>=1000
        if enough:
            ci=paired(z,ca[7][0],ba[7][0],sc);row["paired_vs_phase2_7d"]=ci
            gates=[]
            for g in GRADES:
                gates.extend([base["7"][g]["regret"]>0 and challenger["7"][g]["regret"]<=.9*base["7"][g]["regret"],
                              ci[g]["regret_difference_ci"][1]<0])
                for h in ("3","5","7"):
                    gates.extend([challenger[h][g]["regret"]<=base[h][g]["regret"],
                                  challenger[h][g]["expensive10"]<=base[h][g]["expensive10"]])
            row["status"]="MEETS_PROPOSED_RESEARCH_GATE" if all(gates) else "DOES_NOT_MEET_PROPOSED_RESEARCH_GATE"
        out["periods"][mode]=row
    out["status"]=out["periods"]["strict_prospective"]["status"]
    return out

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("action",choices=["freeze","score"])
    p.add_argument("--data",type=Path,default=Path(".data/phase2"));p.add_argument("--holdout",type=Path,default=Path(".data/phase3/holdout"))
    p.add_argument("--out",type=Path,default=Path(".data/phase4/regime-validation.json"));a=p.parse_args()
    with threadpool_limits(limits=4):
        if a.action=="freeze":freeze(a.data)
        else:
            v=score(a.holdout);a.out.write_text(json.dumps(v,indent=2,allow_nan=False)+"\n")
            print(v["status"])
if __name__=="__main__":main()
