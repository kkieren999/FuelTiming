"""Run original frozen Phase 6 inference on the deterministic synthetic panel.

No fitting, historical labels or future-day inputs. Use the original research
functions verbatim; input timestamps are synthetic daily close reports.
"""
import gzip, hashlib, json, struct, sys
from pathlib import Path
from types import SimpleNamespace
import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
RESEARCH = ROOT / "research"
sys.path.insert(0, str(RESEARCH / "phase6"))
from short_shadow import inference, raw_predict, prob_predict, MODEL, LOCK
from short_horizon import extra_features, local_cohort, station_features, H, BASE
from regime_shadow import candidate_forecast, MODEL as PHASE4_MODEL
from features import build_features

def sha(p): return hashlib.sha256(p.read_bytes()).hexdigest()

def make_data(panel, length):
    sites = panel["sites"]
    prices = np.array(panel["prices"], dtype=np.float32)[:, :length, :] / 10
    # Day zero corresponds to a fixed fictional calendar; never wall-clock drift.
    dates = pd.date_range(pd.Timestamp("2026-12-24") + pd.Timedelta(days=panel["first"]-panel["start"]), periods=length)
    coords = np.array([[s["lat"], s["lng"]*.887] for s in sites])
    dist = ((coords[:,None,:]-coords[None,:,:])**2).sum(-1)
    np.fill_diagonal(dist,np.inf)
    order = np.argsort(dist,axis=1)[:,:12]
    arrays = []
    for i,g in enumerate(panel["grades"]):
        p=prices[i]
        offered=np.array([g in s["fuels"] for s in sites])
        # Fictional once-daily 18:00 AEST reports, including stock-out reports.
        # A missing product has no report. With no intraday path, the close
        # change is the only event; it occurs at 18:00 (after noon).
        prev=np.vstack([np.full((1,p.shape[1]),np.nan),p[:-1]])
        delta=p-prev
        up=(np.isfinite(delta)&(delta>=9.999)).astype(np.float32)
        down=(np.isfinite(delta)&(delta<=-9.999)).astype(np.float32)
        report=np.broadcast_to(offered,p.shape).astype(np.float32)
        events={"up":up,"down":down,"late":up,"report":report,
                "hour":np.where(report,18.,np.nan).astype(np.float32)}
        age=np.where(np.isfinite(p),0.,np.nan).astype(np.float32)
        x,names,_=build_features(p,prices[1-i],age,dates,order,events,g)
        arrays.append(x)
    x=np.stack(arrays)
    return SimpleNamespace(p=prices,X=x,Xflat=x.reshape(-1,x.shape[-1]),names=names,
      dates=dates,shape=prices.shape,dates_mask=lambda start,end:np.asarray((dates>=pd.Timestamp(start))&(dates<=pd.Timestamp(end))))

def components(d):
    x=extra_features(d); cohort=local_cohort(d); s=station_features(d,cohort)
    return x,cohort,s

def score(d, x, cohort, station, start, end):
    begin=d.dates.get_loc(start); stop=d.dates.get_loc(end)+1
    costs,events=inference(d,x,station,start,end,begin,stop)
    phase4=candidate_forecast(d,x,start,end)
    # Original Phase 4 policy: save - 1*rise - 3*rise1 <= 0.
    threshold,wl,ws=BASE
    buy=phase4["save"][:5]-wl*phase4["rise"][:5]-ws*phase4["rise"][:1]<=threshold
    return costs["short_direct"],events,buy[:, :, begin:stop]

def main():
    panel=json.load(sys.stdin)
    lock=json.loads(LOCK.read_text())
    assert sha(MODEL)==lock["code_sha256"]["phase6/results/short-shadow.json.gz"]
    p4lock=json.loads((RESEARCH/"phase4/results/regime-freeze.json").read_text())
    assert sha(PHASE4_MODEL)==p4lock["code_sha256"]["phase4/results/regime-shadow.json"]
    assert json.loads(gzip.decompress(MODEL.read_bytes()))["direct_threshold"]==1.0
    n=panel["last"]-panel["first"]+1
    d=make_data(panel,n); x,cohort,s=components(d)
    begin=panel["start"]-panel["first"]
    start,end=d.dates[begin],d.dates[-1]
    cost,events,buy=score(d,x,cohort,s,start,end)
    # Independently truncate the panel at the first and middle demo closes.
    # The entire feature vector, cohort and forecast for that day must match.
    for i in (begin,begin+panel["length"]//2):
        prefix=make_data(panel,i+1); px,pc,ps=components(prefix)
        for a,b in ((d.X[:,i],prefix.X[:,-1]),(x[:,i],px[:,-1]),(s[:,i],ps[:,-1]),(cohort["primary"][:,i],pc["primary"][:,-1])):
            np.testing.assert_allclose(a,b,rtol=0,atol=0,equal_nan=True)
        a,b,c=score(prefix,px,pc,ps,prefix.dates[-1],prefix.dates[-1])
        j=i-begin
        np.testing.assert_allclose(a[:,:,0],cost[:,:,j],rtol=0,atol=0,equal_nan=True)
        for k in events: np.testing.assert_allclose(b[k][:,:,0],events[k][:,:,j],rtol=0,atol=0,equal_nan=True)
        np.testing.assert_equal(c[:,:,0],buy[:,:,j])
    model=json.loads(gzip.decompress(MODEL.read_bytes()))
    print("Frozen model export parity:",model["verification"],file=sys.stderr)
    assert max(model["verification"].values())<1e-8
    print("Causal prefix parity PASS",file=sys.stderr)
    counts={}
    # Store float32 outputs verbatim in compressed build inputs; no fitting,
    # rounding, risk adjustment, or proxy. Only observed supported sessions.
    for g,grade in enumerate(panel["grades"]):
        rows={}
        binary=bytearray()
        for si,site in enumerate(panel["sites"]):
            if grade not in site["fuels"]:continue
            station_rows=[]
            for j in range(panel["length"]):
                i=begin+j
                p=panel["prices"][g][i][si]
                comparable=d.X[g,i,si,list(d.names).index("comparable_4")]
                if p is None or not np.isfinite(comparable) or comparable<20:
                    station_rows.append(None);continue
                cs=cost[:,g,j,si]
                rise=events["rise"][:,g,j,si];save=events["save"][:,g,j,si]
                assert np.isfinite(cs).all() and np.isfinite(rise).all() and np.isfinite(save).all()
                assert (np.diff(rise)>=0).all() and (np.diff(save)>=0).all()
                mask=sum(1<<h for h,v in enumerate(buy[:,g,j,si]) if v)
                station_rows.append([p,int(cohort["primary"][g,i,si]),mask,cs.tolist(),rise.tolist(),save.tolist()])
            rows[site["id"]]=station_rows
            for row in station_rows:
                if row is None: binary.extend(bytes(64))
                else:
                    price,cheap,mask,cs,rise,save=row
                    binary.extend(struct.pack("<HBB15f",price,cheap,mask,*cs,*rise,*save))
        out={"model":"phase6-short-frozen-2026-11-30","grade":grade,"firstDay":panel["start"],"length":panel["length"],
             "modelSha256":sha(MODEL),"phase4Sha256":sha(PHASE4_MODEL),"sites":list(rows),"recordBytes":64}
        dest=ROOT/"data"/f"phase6-demo-{grade}.bin.gz"
        dest.write_bytes(gzip.compress(json.dumps(out,separators=(",",":"),allow_nan=False).encode()+b"\n"+binary,mtime=0))
        counts[grade]={"stations":len(rows),"quotes":sum(v is not None for r in rows.values() for v in r),
             "cheap_quotes":sum(v is not None and v[1]==1 for r in rows.values() for v in r),"bytes":dest.stat().st_size}
    print(json.dumps(counts,indent=2),file=sys.stderr)

if __name__=="__main__": main()
