"""Extend the verified raw archive from the official Queensland portal only."""
import argparse, calendar, json, sys
from pathlib import Path
import pandas as pd
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"phase1"))
from download import download, read_metadata, MONTH_RE

def months(end,as_of):
    now=pd.Timestamp(as_of)
    requested=pd.Period(end,freq="M")
    if requested>=now.to_period("M"):raise ValueError("Only past complete calendar months can be downloaded")
    if requested<pd.Period("2026-12"):raise ValueError("No new holdout months requested")
    return pd.period_range("2026-12",requested,freq="M")

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--cache",type=Path,default=Path(".data/phase1"));p.add_argument("--end",required=True)
    a=p.parse_args();cache=a.cache;raw=cache/"raw";path=cache/"manifest.json"
    known={k["month"]:k for k in json.loads(path.read_text())}
    target=months(a.end,pd.Timestamp.now(tz="Australia/Brisbane").tz_localize(None))
    for year in sorted({m.year for m in target}):
        slug=f"fuel-price-reporting-{year}"
        # Refresh metadata rather than using a pre-freeze resource list.
        (cache/(slug+".json")).unlink(missing_ok=True)
        resources=read_metadata(slug,cache)["resources"]
        for month in [m for m in target if m.year==year]:
            key=str(month);matches=[]
            for r in resources:
                if r.get("format","").lower()!="csv":continue
                m=MONTH_RE.search(r["name"])
                if m and f"{m[2]}-{list(calendar.month_name).index(m[1].title()):02d}"==key:
                    matches.append(r)
            if len(matches)!=1:raise ValueError("Official complete month unavailable/ambiguous: "+key)
            r=matches[0]
            entry={"month":key,"dataset":slug,"resource_id":r["id"],"name":r["name"],"url":r["url"]}
            known[key]=download(entry,raw,known)
            temp=path.with_suffix(".tmp");temp.write_text(json.dumps([known[k] for k in sorted(known)],indent=2)+"\n");temp.replace(path)
            print("Verified",key,known[key]["sha256"],flush=True)
if __name__=="__main__":main()
