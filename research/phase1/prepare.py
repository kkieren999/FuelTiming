"""Audit raw change reports; generate as-of daily close panels for research.

No simulation, backward-fill, interpolation, or price averaging. Dates are AEST.
Unknown/invalid final quotes and missing reporting days break carry-forward.
"""
import argparse
import calendar
import gzip
import json
from pathlib import Path
import numpy as np
import pandas as pd
from download import sha256

FUELS = {"e10":"E10","unleaded":"U91","pulp 95/96 ron":"P95",
         "pulp 98 ron":"P98","diesel":"Diesel","premium diesel":"PremiumDiesel",
         "lpg":"LPG","e85":"E85","opal":"Opal"}
# Fixed geographic research boxes, NOT administrative boundaries.
BOXES = {"Brisbane":(-27.60,-27.35,152.92,153.16),
         "Gold Coast":(-28.18,-27.76,153.26,153.56),
         "Sunshine Coast":(-26.87,-26.48,152.88,153.18),
         "Toowoomba":(-27.67,-27.46,151.83,152.02),
         "Townsville":(-19.42,-19.15,146.65,146.90),
         "Cairns":(-17.02,-16.81,145.63,145.81)}
REGIONS = list(BOXES) + ["Other QLD"]
HEADER = ["SiteId","Site_Name","Site_Brand","Sites_Address_Line_1","Site_Suburb",
          "Site_State","Site_Post_Code","Site_Latitude","Site_Longitude","Fuel_Type",
          "Price","TransactionDateutc"]

def parse_month(path, month):
    encoding="utf-8-sig"
    try:
        df = pd.read_csv(path, dtype=str, keep_default_na=False, encoding=encoding)
    except UnicodeDecodeError:
        encoding="cp1252"
        df = pd.read_csv(path, dtype=str, keep_default_na=False, encoding=encoding)
    df.columns = df.columns.str.strip().str.replace(" ","_",regex=False)
    if list(df.columns) == ["_id"] + HEADER:
        df = df.drop(columns="_id")
    if list(df.columns) != HEADER:
        raise ValueError(f"{month}: unexpected header {df.columns.tolist()}")
    q = {"month":month,"rows":len(df),"encoding":encoding}
    df.columns = ["site","name","brand","address","suburb","state","postcode","lat","lng",
                  "fuel","raw_price","utc"]
    df["site"] = df.site.str.strip()
    q["non_qld_rows"] = int((df.state.str.strip().str.upper()!="QLD").sum())
    df = df.loc[df.state.str.strip().str.upper()=="QLD"].copy()
    df["grade"] = df.fuel.str.strip().str.lower().map(FUELS)
    q["unknown_fuel_rows"] = int(df.grade.isna().sum())
    q["unknown_fuels"] = sorted(df.loc[df.grade.isna(),"fuel"].unique().tolist())
    df["stamp"] = pd.to_datetime(df.utc.str.strip(),format="%d/%m/%Y %H:%M",errors="coerce")
    bad = df.stamp.isna()
    if bad.any():
        df.loc[bad,"stamp"] = pd.to_datetime(df.loc[bad,"utc"],format="mixed",dayfirst=True,errors="coerce")
    df["stamp"] += pd.Timedelta(hours=10)
    df["day"] = df.stamp.dt.normalize()
    q["bad_timestamp_rows"] = int(df.stamp.isna().sum())
    q["out_of_month_rows"] = int((df.stamp.notna() & (df.day.dt.strftime("%Y-%m")!=month)).sum())
    df["lat"] = pd.to_numeric(df.lat,errors="coerce")
    df["lng"] = pd.to_numeric(df.lng,errors="coerce")
    location = df.lat.between(-29.5,-9) & df.lng.between(137.5,154)
    q["bad_location_rows"] = int((~location).sum())
    q["blank_site_rows"] = int((df.site=="").sum())
    usable = location & df.grade.notna() & df.stamp.notna() & (df.site!="")
    df = df.loc[usable].copy()
    df["region"] = "Other QLD"
    for region,(south,north,west,east) in BOXES.items():
        df.loc[df.lat.between(south,north)&df.lng.between(west,east),"region"] = region
    raw = pd.to_numeric(df.raw_price,errors="coerce")
    q["stockout_rows"] = int((raw==9999).sum())
    # Wider than production's modern petrol range to retain early low prices and other fuels.
    valid = raw.between(200,5000) & (raw%1==0)
    q["other_invalid_price_rows"] = int((~valid & (raw!=9999)).sum())
    df["price"] = raw.where(valid,0).astype("int32") # zero is explicit unavailable marker
    q["eligible_rows"] = len(df)
    # Retain exact transaction times for later intraday sequencing; dedup/conflict handling across months below.
    cols=["site","name","brand","address","suburb","postcode","grade","region"]
    df[cols]=df[cols].astype("string[pyarrow]")
    return df[["site","name","brand","address","suburb","postcode","lat","lng","grade",
               "stamp","day","region","price"]],q

def close_events(events):
    keys=["site","grade","stamp"]
    # If prices conflict at the final minute we cannot establish ordering. Mark unknown.
    price_span=events.groupby(keys,sort=False).price.transform("nunique")
    conflict = price_span>1
    n=int(conflict.sum())
    events=events.copy()
    events.loc[conflict,"price"]=0
    # Location conflicts also make the quote unusable; choose no usable price in that minute.
    geo=events.groupby(keys,sort=False).region.transform("nunique")>1
    events.loc[geo,"price"]=0
    events=events.sort_values(["stamp","region","name"],kind="stable")
    events=events.drop_duplicates(keys,keep="last")
    daily=events.drop_duplicates(["site","grade","day"],keep="last")
    return events,daily,n,int(geo.sum())

def panels(daily, grade, dates, regional_coverage, max_age):
    d=daily[daily.grade==grade]
    p=d.pivot(index="day",columns="site",values="price").reindex(dates)
    r=d.assign(region_code=d.region.map(dict(zip(REGIONS,range(1,len(REGIONS)+1))))).pivot(
        index="day",columns="site",values="region_code").reindex(index=dates,columns=p.columns)
    observed=p.notna().to_numpy()
    ix=np.arange(len(dates),dtype=np.int32)[:,None]
    last=np.maximum.accumulate(np.where(observed,ix,-100000),axis=0)
    age=ix-last
    latest=p.ffill().to_numpy(dtype=np.float32)
    region=r.ffill().fillna(0).to_numpy(dtype=np.int8)
    # A regional day with zero raw reports breaks the chain until a fresh report.
    valid=np.zeros_like(observed)
    for code,name in enumerate(REGIONS,1):
        has=regional_coverage[name].to_numpy()
        last_gap=np.maximum.accumulate(np.where(~has,np.arange(len(dates)),-100000))[:,None]
        valid |= (region==code) & (last>last_gap)
    valid &= (age<=max_age) & (latest>0)
    latest[~valid]=np.nan
    return p.columns.to_numpy(str),latest/10,region,age

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--cache",type=Path,default=Path(".data/phase1"))
    p.add_argument("--start",default="2019-01")
    p.add_argument("--end",default="2026-11")
    p.add_argument("--max-age",type=int,default=30)
    args=p.parse_args()
    out=args.cache/"prepared";out.mkdir(exist_ok=True)
    manifest={m["month"]:m for m in json.loads((args.cache/"manifest.json").read_text())}
    months=pd.period_range(args.start,args.end,freq="M").astype(str)
    missing=sorted(set(months)-set(manifest))
    if missing: raise SystemExit(f"Missing verified months: {missing}")
    frames=[];audits=[]
    for m in months:
        path=args.cache/"raw"/(m+".csv")
        if sha256(path)!=manifest[m]["sha256"]:
            raise ValueError(f"Checksum mismatch {m}")
        df,q=parse_month(path,m)
        frames.append(df);audits.append(q)
        print(m,q["rows"],q["bad_timestamp_rows"],q["out_of_month_rows"],flush=True)
    ev=pd.concat(frames,ignore_index=True);del frames
    dates=pd.date_range(args.start+"-01",pd.Period(args.end).end_time.normalize())
    ev=ev[ev.day.between(dates[0],dates[-1])]
    ev,daily,conflicts,geoconflicts=close_events(ev)
    coverage=(ev.groupby(["day","region"]).size().unstack(fill_value=0)
              .reindex(index=dates,columns=REGIONS,fill_value=0)>0)
    # Full change history for intraday work; station metadata remains as reported then.
    ev.to_parquet(out/"events.parquet",index=False,compression="zstd")
    daily.to_parquet(out/"daily_reports.parquet",index=False,compression="zstd")
    counts={}
    for grade in FUELS.values():
        sites,price,region,age=panels(daily,grade,dates,coverage,args.max_age)
        np.savez_compressed(out/(grade+".npz"),sites=sites,price=price,region=region,age=age)
        counts[grade]={"sites":int(np.any(np.isfinite(price),axis=0).sum()),
                       "station_days":int(np.isfinite(price).sum())}
    audit={"start":str(dates[0].date()),"end":str(dates[-1].date()),"days":len(dates),
           "months":len(months),"rows":sum(q["rows"] for q in audits),
           "unique_events":len(ev),"daily_report_rows":len(daily),
           "site_ids":int(ev.site.nunique()),"conflicting_price_rows":conflicts,
           "conflicting_region_rows":geoconflicts,"max_age":args.max_age,
           "missing_region_days":{k:int((~coverage[k]).sum()) for k in REGIONS},
           "grades":counts,"monthly":audits,"region_boxes":BOXES}
    (out/"audit.json").write_text(json.dumps(audit,indent=2)+"\n")
    export_brisbane(out, audit, ev)

def export_brisbane(out, audit, ev):
    dates=pd.date_range(audit["start"],audit["end"])
    # Existing TS baseline understands two grades and fixed station locations. Earliest
    # Brisbane metadata avoids using future locations; mask historical days outside box.
    archive={"start":audit["start"],"end":audit["end"],"stations":[]}
    metadata=(ev[ev.region=="Brisbane"].sort_values("stamp").drop_duplicates("site").set_index("site"))
    maps={}
    for grade in ["E10","U91"]:
        with np.load(out/(grade+".npz")) as f:
            site_ids, region, price = f["sites"], f["region"], f["price"]
        maps[grade]={site:np.where(region[:,i]==1,price[:,i],np.nan)
                     for i,site in enumerate(site_ids)}
    for site,row in metadata.iterrows():
        prices={g:maps[g].get(site,np.full(len(dates),np.nan)) for g in maps}
        if not any(np.isfinite(x).any() for x in prices.values()):continue
        archive["stations"].append({"id":site,"name":row["name"],"brand":row["brand"],
            "address":row["address"],"suburb":row["suburb"],"postcode":row["postcode"],
            "lat":row["lat"],"lng":row["lng"],"prices":{
                g:[round(float(v),1) if np.isfinite(v) else None for v in x] for g,x in prices.items()}})
    with gzip.open(out/"brisbane-research.json.gz","wt",encoding="utf-8") as f:
        json.dump(archive,f,separators=(",",":"),allow_nan=False)
    print("Prepared",audit["rows"],"rows",len(archive["stations"]),"Brisbane sites",flush=True)

if __name__=="__main__":
    main()
