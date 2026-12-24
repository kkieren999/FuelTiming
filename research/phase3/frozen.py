"""Freeze an independent shadow test before December 2026 CSV is released.

Never train, recalibrate or retune using holdout data. Historical reruns are
allowed only as a verification of original inputs, not a new independent test.
"""
from pathlib import Path
import argparse, gzip, hashlib, json, sys
import numpy as np
import pandas as pd
from threadpoolctl import threadpool_limits
ROOT=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT/"research/phase2"))
sys.path.insert(0,str(ROOT/"research/phase3"))
from features import GRADES, build_features, intraday_inputs, labels
from train import Data, purchase, policy_metric, prediction_metrics, alert_stats, interval_ci
from challenger import portable_forecasts

LOCK=ROOT/"research/phase3/results/freeze.json"
HIST_END="2026-11-30"
ARCHIVE_START="2026-12-01"
PROSPECTIVE_START="2027-01-01"
CODE=("research/phase1/download.py","research/phase1/prepare.py","research/phase1/results/source-manifest.json",
      "research/phase2/features.py","research/phase2/train.py","research/phase2/export_model.py",
      "research/phase2/export_schedule.ts","research/phase2/results/shadow-model.json",
      "lib/forecast.ts","lib/classify.ts","lib/alerts.ts","lib/types.ts",
      "research/phase3/frozen.py","research/phase3/challenger.py","research/phase3/ingest.py")
MODEL=ROOT/"research/phase2/results/shadow-model.json"
def require(ok,msg):
    if not ok:raise ValueError(msg)
def sha(path):
    with path.open("rb") as f:return hashlib.file_digest(f,"sha256").hexdigest()
def array_hash(x):
    a=np.array(x,dtype="<f4",order="C",copy=True)
    a[np.isnan(a)]=np.float32(np.nan)
    a[a==0]=0
    return hashlib.sha256(a.tobytes()).hexdigest()
def read_market(cache):
    with gzip.open(cache/"prepared/brisbane-research.json.gz","rt") as f:return json.load(f)
def schedule_prefix(path,n):
    d=json.loads(path.read_text())
    rows=sorted((x["grade"],x["site"],x["day"],x["tier"]) for x in d["rows"] if x["day"]<n)
    return hashlib.sha256(json.dumps(rows,separators=(",",":")).encode()).hexdigest()
def manifest_check(cache,lock,end):
    known=json.loads((cache/"manifest.json").read_text())
    lookup={x["month"]:x for x in known};require(len(lookup)==len(known),"duplicate month")
    pinned=json.loads((ROOT/"research/phase1/results/source-manifest.json").read_text())
    require(len(pinned)==95,"historical manifest inconsistent")
    for x in pinned:
        k=lookup.get(x["month"],{})
        require(k.get("sha256")==x["sha256"] and k.get("resource_id")==x["resource_id"],
                "historical source changed: "+x["month"])
    for m in pd.period_range("2019-01",end[:7],freq="M").astype(str):
        require(m in lookup,"missing verified month "+m)
        require(sha(cache/"raw"/(m+".csv"))==lookup[m]["sha256"],"CSV digest mismatch "+m)
    return {m:x["sha256"] for m,x in lookup.items() if m>HIST_END[:7] and m<=end[:7]}
def create(cache,data):
    require(not LOCK.exists(),"freeze already exists; never overwrite it")
    m=read_market(cache);require(m["end"]==HIST_END,"wrong historical cutoff")
    d=Data(data);n=len(d.dates);require(str(d.dates[-1].date())==HIST_END,"wrong historical dates")
    manifest_check(cache,None,HIST_END)
    require(list(d.sites)==[s["id"] for s in m["stations"]],"cohort differs")
    out={"freeze_date_aest":"2026-12-24","historical_end":HIST_END,
         "unseen_archive_start":ARCHIVE_START,"strict_prospective_start":PROSPECTIVE_START,
         "policy":"unchanged original push alerts; fixed Phase 2 shadow-model for buying research only",
         "minimum_complete_42_day_blocks":6,"minimum_windows_per_grade":1000,
         "minimum_regret_reduction":.20,"minimum_costly_wait_reduction":.25,
         "gates":"both grades; all horizons 3/5/7 for buying; upper paired 95% confidence bound below zero for both 7-day regret and costly-wait difference; sufficient mature data. Research only, no auto-promote.",
         "days":n,"code_sha256":{k:sha(ROOT/k) for k in CODE},
         "cohort":[{k:v for k,v in s.items() if k!="prices"} for s in m["stations"]],
         "feature_names":list(d.names),"historical_arrays":{g:{"X":array_hash(d.X[i]),"price":array_hash(d.p[i])} for i,g in enumerate(GRADES)},
         "historical_schedule_sha256":schedule_prefix(data/"schedule.json",n)}
    LOCK.write_text(json.dumps(out,indent=2,allow_nan=False)+"\n")
    print("Frozen",len(out["cohort"]),"stations /",n,"historical days")

def load_lock():
    lock=json.loads(LOCK.read_text())
    require(lock["historical_end"]==HIST_END and lock["strict_prospective_start"]==PROSPECTIVE_START,"date mismatch")
    for k,digest in lock["code_sha256"].items():
        require(sha(ROOT/k)==digest,"frozen source/model changed: "+k)
    require(set(lock["code_sha256"])==set(CODE),"missing frozen file")
    return lock

def prepare(cache,out):
    lock=load_lock();m=read_market(cache)
    require(m["start"]=="2019-01-01" and m["end"]>=HIST_END,"archive not contiguous")
    require(pd.Timestamp(m["end"]).is_month_end,"archive end not a complete month")
    manifest_check(cache,lock,m["end"])
    audit=json.loads((cache/"prepared/audit.json").read_text())
    require(audit["start"]==m["start"] and audit["end"]==m["end"] and audit["max_age"]==30,"prepared archive mismatch")
    dates=pd.date_range(m["start"],m["end"]);n=lock["days"]
    # Frozen order and geometry. New stations cannot change historical neighbours.
    old=lock["cohort"];lookup={s["id"]:s for s in m["stations"]}
    stations=[]
    for s in old:
        require(s["id"] in lookup,"missing historical station "+s["id"])
        stations.append({**s,"prices":lookup[s["id"]]["prices"]})
    sites=np.array([s["id"] for s in old]);p={g:np.array([s["prices"][g] for s in stations],np.float32).T for g in GRADES}
    coords=np.array([[s["lat"],s["lng"]*.887] for s in old])
    dist=((coords[:,None,:]-coords[None,:,:])**2).sum(-1);np.fill_diagonal(dist,np.inf)
    order=np.argsort(dist,axis=1)[:,:12]
    evt=intraday_inputs(cache,dates,sites)
    out.mkdir(parents=True,exist_ok=True)
    for g,other in zip(GRADES,GRADES[::-1]):
        with np.load(cache/"prepared"/(g+".npz")) as f:
            ix={str(s):i for i,s in enumerate(f["sites"])}
            age=np.stack([f["age"][:,ix[s]] if s in ix else np.full(len(dates),np.nan) for s in sites],axis=1)
        X,names,groups=build_features(p[g],p[other],age,dates,order,evt[g],g)
        require(names==lock["feature_names"],"schema changed")
        require(array_hash(X[:n])==lock["historical_arrays"][g]["X"],"historical features changed "+g)
        require(array_hash(p[g][:n])==lock["historical_arrays"][g]["price"],"historical prices changed "+g)
        y,z,ok,lead=labels(p[g])
        np.savez_compressed(out/(g+".npz"),X=X,price=p[g],rise=y,save=z,complete=ok,lead=lead,
             sites=sites,names=np.array(names),groups=np.array(groups),dates=dates.to_numpy())
    with gzip.open(out/"market.json.gz","wt") as f:json.dump({"start":m["start"],"end":m["end"],"stations":stations},f,separators=(",",":"),allow_nan=False)
    # Bind prepared feature arrays to the exact prices and archive used in evaluation.
    (out/"prepared-lock.json").write_text(json.dumps({"end":m["end"],"files":{k:sha(out/k) for k in ("market.json.gz","E10.npz","U91.npz")},
          "new_sources":manifest_check(cache,lock,m["end"])},indent=2)+"\n")
    print("Historical feature and price fingerprints verified; build schedule from",out/"market.json.gz")

def score(data):
    lock=load_lock();prep=json.loads((data/"prepared-lock.json").read_text())
    for k in ("market.json.gz","E10.npz","U91.npz"):require(sha(data/k)==prep["files"][k],"prepared data changed "+k)
    d=Data(data);n=lock["days"];end=str(d.dates[-1].date())
    require(end==prep["end"],"prepared dates differ")
    require(list(d.sites)==[s["id"] for s in lock["cohort"]],"cohort changed")
    require(schedule_prefix(data/"schedule.json",n)==lock["historical_schedule_sha256"],"original alert history changed")
    for i,g in enumerate(GRADES):
        require(array_hash(d.X[i,:n])==lock["historical_arrays"][g]["X"],"historical features changed")
        require(array_hash(d.p[i,:n])==lock["historical_arrays"][g]["price"],"historical price changed")
        y,z,ok,lead=labels(d.p[i])
        require(np.array_equal(y,d.rise[i]) and np.array_equal(z,d.save[i]) and np.array_equal(ok,d.complete[i]) and np.array_equal(lead,d.lead[i]),"outcome labels differ from observed price")
    out={"status":"PENDING","end":end,"new_source_sha256":prep["new_sources"],"periods":{},
         "note":"Independent archive evaluation starts December 1; strict prospective evaluation starts January 1. Notifications unchanged."}
    for mode,start in (("unseen_archive",ARCHIVE_START),("strict_prospective",PROSPECTIVE_START)):
        sc=d.scope(start,end);count=[int(x.sum()) for x in sc]
        # Do not report results prematurely; the entire 7-day outcome must mature.
        if not all(count):
            out["periods"][mode]={"status":"PENDING_NO_MATURE_WINDOWS","n":dict(zip(GRADES,count))}
            continue
        artifact=json.loads(MODEL.read_text());pred=portable_forecasts(d,artifact,start,end);params=artifact["policy_params"]
        row={"status":"RESEARCH_ONLY","n":dict(zip(GRADES,count)),"horizons":{}}
        gates=[]
        for h in (3,5,7):
            base=policy_metric(d,*purchase(d,None,h,champion=True),sc,h)
            cand=policy_metric(d,*purchase(d,pred,h,params),sc,h)
            row["horizons"][str(h)]={"original":base,"phase2_shadow":cand}
            for g in GRADES:
                gates.append(base[g]["regret"]>0 and cand[g]["regret"]<=base[g]["regret"]*(1-lock["minimum_regret_reduction"]))
                gates.append(base[g]["expensive10"]>0 and cand[g]["expensive10"]<=base[g]["expensive10"]*(1-lock["minimum_costly_wait_reduction"]))
        mature_end=pd.Timestamp(end)-pd.Timedelta(days=7)
        # Require six COMPLETE contiguous 42-day blocks with actual observations for each grade.
        t0=pd.Timestamp(start);nblocks=0
        while t0+pd.Timedelta(days=41)<=mature_end:
            ds=(d.dates>=t0)&(d.dates<t0+pd.Timedelta(days=42))
            if np.all(sc[:,ds].any(axis=2)):nblocks+=1
            t0+=pd.Timedelta(days=42)
        row["complete_42_day_blocks"]=nblocks
        row["prediction_metrics"]=prediction_metrics(d,pred,sc)
        row["unchanged_alerts"]=alert_stats(d,sc,d.schedule==1)
        enough=nblocks>=lock["minimum_complete_42_day_blocks"] and min(count)>=lock["minimum_windows_per_grade"]
        if enough:
            ci=interval_ci(d,sc,pred,params);row["paired_uncertainty"]=ci
            gates.extend(x["regret_difference_ci"][1]<0 and x["expensive_rate_difference_ci"][1]<0 for x in ci.values())
        row["status"]="INSUFFICIENT_MATURE_DATA" if not enough else ("MEETS_BUYING_GATES" if all(gates) else "DOES_NOT_MEET_BUYING_GATES")
        out["periods"][mode]=row
    out["status"]=out["periods"]["strict_prospective"]["status"]
    return out

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("action",choices=("freeze","prepare","score"))
    p.add_argument("--cache",type=Path,default=Path(".data/phase1"));p.add_argument("--data",type=Path,default=Path(".data/phase2"))
    p.add_argument("--holdout",type=Path,default=Path(".data/phase3/holdout"));p.add_argument("--out",type=Path,default=Path(".data/phase3/validation.json"));a=p.parse_args()
    with threadpool_limits(limits=4):
        if a.action=="freeze":create(a.cache,a.data)
        elif a.action=="prepare":prepare(a.cache,a.holdout)
        else:
            result=score(a.holdout);a.out.parent.mkdir(exist_ok=True,parents=True)
            a.out.write_text(json.dumps(result,indent=2,allow_nan=False)+"\n");print(result["status"])
if __name__=="__main__":main()
