"""Pre-specified descriptive cycle diagnostics and fixed decision benchmarks.

All features use closes available by the decision day. Forward windows score
outcomes only. All prices cents/L. Sample units are correlated station-days,
not independent predictions or actual transactions.
"""
import argparse
import json
from pathlib import Path
import warnings
import numpy as np
import pandas as pd
from prepare import REGIONS, FUELS

warnings.filterwarnings("ignore",message="All-NaN slice encountered")
YEARS = [2019,2020,2021,2022,2023,2024,2025,2026]
HORIZONS=(3,5,7)

def safe(x):
    return round(float(x),4) if np.isfinite(x) else None

def ratio(a,b):return safe(a/b) if b else None

def roll(a,n,kind):
    r=pd.DataFrame(a).rolling(n,min_periods=n)
    return getattr(r,kind)().to_numpy(dtype=np.float32)

def forward(a,n):
    # min and max of next n days, no missing future price permitted.
    lo=np.full_like(a,np.nan)
    hi=lo.copy()
    if len(a)>n:
        lo[:-n]=roll(a[1:][::-1],n,"min")[::-1][:len(a)-n]
        hi[:-n]=roll(a[1:][::-1],n,"max")[::-1][:len(a)-n]
    return lo,hi

def episode_starts(breadth, count, jumps):
    # Descriptive reset proxy, not a true economic cycle label. Require
    # 10% of comparable stations + >=3 up, >=20 comparable, >14 days
    # after last qualifying date (same quiet-gap concept as production).
    active=(breadth>=0.10)&(count>=20)&(jumps>=3)
    last=-10000;begins=[]
    for i,on in enumerate(active):
        if on:
            if i-last>14:begins.append(i)
            last=i
    return begins

def outcome_stats(p,lo,hi,mask):
    mask=mask & np.isfinite(p)&np.isfinite(lo)&np.isfinite(hi)
    n=int(mask.sum())
    if not n:return {"n":0,"rise10":None,"save3":None,"near_best2":None,"mean_regret":None}
    current=p[mask];futuremin=lo[mask];futuremax=hi[mask]
    regret=np.maximum(current-futuremin,0)
    return {"n":n,"rise10":safe(np.mean(futuremax-current>=9.999)),
            "save3":safe(np.mean(current-futuremin>=2.999)),
            "near_best2":safe(np.mean(regret<=2.001)),
            "mean_regret":safe(regret.mean())}

def policy_stats(p,lo,dayofweek,signal,mask,h):
    # Arrive at close t; buy now, wait for Mon/Tue, or wait until fixed
    # rise-confirmation rule fires; always stop at deadline. Evaluate same
    # complete price windows. All choices use only information then available.
    n,ns=p.shape
    idx=np.arange(n)[:,None]
    selected={"Buy immediately":p.copy(),
              "Wait for Mon/Tue":np.full_like(p,np.nan),
              "Market breadth rule":np.full_like(p,np.nan)}
    for lag in range(h+1):
        end=n-lag
        for name,cond in [("Wait for Mon/Tue",np.broadcast_to(np.isin(dayofweek[lag:], [0,1])[:,None],(end,ns))),
                          ("Market breadth rule",signal[lag:])]:
            dest=selected[name][:end]
            take=~np.isfinite(dest)&(cond if lag<h else True)
            dest[take]=p[lag:][take]
    valid=mask&np.isfinite(p)&np.isfinite(lo)
    oracle=np.minimum(p,lo)
    out={}
    for name,cost in selected.items():
        if not np.isfinite(cost[valid]).all():raise ValueError("Policy failed to buy")
        regret=cost[valid]-oracle[valid]
        out[name]={"n":int(valid.sum()),"mean_paid":safe(cost[valid].mean()) if valid.any() else None,
            "mean_regret":safe(regret.mean()) if valid.any() else None,
            "expensive_mistake10":safe(np.mean(cost[valid]-p[valid]>=9.999)) if valid.any() else None,
            "within2_of_best":safe(np.mean(regret<=2.001)) if valid.any() else None}
    return out

def diagnostics(price,dates,periods,full):
    p=price
    observed=np.isfinite(p)
    if not observed.any():return None
    low4=roll(p,4,"min");low14=roll(p,14,"min")
    comparable=np.isfinite(low4);up4=comparable & (p-low4>=9.999)
    ncomp=comparable.sum(axis=1);jumps=up4.sum(axis=1)
    breadth=np.divide(jumps,ncomp,out=np.full(len(p),np.nan),where=ncomp>0)
    median=np.nanmedian(p,axis=1)
    q25=np.nanpercentile(p,25,axis=1);q75=np.nanpercentile(p,75,axis=1)
    # Exclude target's own move from market confirmation.
    other_n=ncomp[:,None]-comparable
    other_b=np.divide(jumps[:,None]-up4,other_n,out=np.full(p.shape,np.nan,dtype=np.float32),where=other_n>0)
    near=(p-low14<=3.001)&np.isfinite(low14)
    signal=near&(other_b>=.10)&(other_n>=20)&(median[:,None]-p>=4.999)
    starts=episode_starts(breadth,ncomp,jumps)
    # Use a common 7-day complete outcome window for comparative 3/5/7 stats.
    f={h:forward(p,h) for h in HORIZONS}
    complete=np.isfinite(f[7][0])&observed
    result={"sites":int(observed.any(axis=0).sum()),"station_days":int(observed.sum()),
            "median_daily_comparable_stations":safe(np.median(ncomp)),
            "median_daily_iqr":safe(np.nanmedian(q75-q25)),
            "reset_episodes":len(starts),"median_days_between_resets":safe(np.median(np.diff(starts))) if len(starts)>1 else None,
            "median_10day_reset_rise":safe(np.nanmedian([np.nanmax(median[i:min(i+11,len(p))])-np.nanmin(median[max(0,i-3):i+1]) for i in starts])) if starts else None,
            "reset_dates":[str(dates[i].date()) for i in starts],
            "periods":{}}
    for label,period in periods.items():
        # Guard boundaries: no label's outcome crosses into later partitions.
        idx=np.where(period)[0]
        if len(idx)<8:continue
        row=period.copy();row[idx[-7:]]=False
        scope=complete&row[:,None]
        r={"horizons":{str(h):outcome_stats(p,*f[h],scope) for h in HORIZONS},
           "median_daily_iqr":safe(np.nanmedian((q75-q25)[period])),
           "reset_episodes":sum(bool(period[i]) for i in starts)}
        if full:
            low,high=f[7]
            r["weekdays"]={str(d):outcome_stats(p,low,high,scope&(dates.dayofweek.to_numpy()==d)[:,None]) for d in range(7)}
            r["signal_bands"]={}
            eligible=scope&near&(other_n>=20)
            for label2,cond in [("near low; breadth <5%", other_b<.05),
                ("near low; breadth 5–15%",(other_b>=.05)&(other_b<.15)),
                ("near low; breadth 15–30%",(other_b>=.15)&(other_b<.30)),
                ("near low; breadth >=30%",other_b>=.30),
                ("near low + breadth >=10% + 5c below median",signal)]:
                r["signal_bands"][label2]=outcome_stats(p,low,high,eligible&cond)
            r["policies"]={str(h):policy_stats(p,f[h][0],dates.dayofweek.to_numpy(),signal,scope,h) for h in [3,7]}
        result["periods"][label]=r
    return result

def timing(events,starts,grade,dates,scope):
    """First reported upward price change ≥10c vs preceding valid quote.
    Relative lag from the first such change in a reset window; same-minute ties
    retain same lead. Participation only among movers; do not infer causality.
    """
    ev=events[(events.grade==grade)&(events.region=="Brisbane")].copy()
    ev=ev.sort_values("stamp")
    by=ev.groupby("site",sort=False)
    prev=by.price.shift()
    age=(ev.stamp-by.stamp.shift()).dt.total_seconds()/86400
    up=ev[(ev.price>0)&(prev>0)&(ev.price-prev>=100)&(age<=30)].copy()
    rows=[]
    for day in starts:
        day=pd.Timestamp(day)
        if not scope[0]<=day<=scope[1]-pd.Timedelta(days=10):continue
        span=up[(up.stamp>=day-pd.Timedelta(days=3))&(up.stamp<day+pd.Timedelta(days=11))]
        first=span.drop_duplicates("site",keep="first").copy()
        if len(first)<10:continue
        first["episode"]=str(day.date())
        first["lag_hours"]=(first.stamp-first.stamp.min()).dt.total_seconds()/3600
        rows.append(first[["episode","site","brand","name","lag_hours"]])
    if not rows:return {}
    t=pd.concat(rows,ignore_index=True)
    def group(key):
        out=[]
        for k,v in t.groupby(key):
            if len(v)<20 or v.episode.nunique()<8:continue
            out.append({"key":str(k),"name":str(v.name.iloc[-1]) if key=="site" else str(k),
                        "participations":len(v),"episodes":int(v.episode.nunique()),
                        "median_lag_hours":safe(v.lag_hours.median()),
                        "first_24h_share":safe((v.lag_hours<=24).mean())})
        return sorted(out,key=lambda v:(v["median_lag_hours"],-v["participations"]))
    return {"episodes":int(t.episode.nunique()),"station_wave_moves":len(t),
            "brands":group("brand"),"stations":group("site"),"same_minute_first":int((t.lag_hours==0).sum())}

def main():
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--cache",type=Path,default=Path(".data/phase1"))
    cli.add_argument("--age",type=int,default=30)
    cli.add_argument("--core-only",action="store_true",help="Only Brisbane E10/U91 (for quote-age sensitivity)")
    args=cli.parse_args()
    src=args.cache/"prepared"
    audit=json.loads((src/"audit.json").read_text())
    dates=pd.date_range(audit["start"],audit["end"])
    periods={"2019–23":dates.year<=2023,"2024":dates.year==2024,
             "2025–26":dates.year>=2025,"all":np.ones(len(dates),dtype=bool)}
    result={"max_age":args.age,"regions":{},"timing":{}}
    for grade in FUELS.values():
        if args.core_only and grade not in ("E10","U91"):continue
        with np.load(src/(grade+".npz")) as data:
            p=data["price"];r=data["region"];age=data["age"]
            p[age>args.age]=np.nan
        result["regions"][grade]={}
        for i,name in enumerate(REGIONS,1):
            if args.core_only and name!="Brisbane":continue
            sel=np.any((r==i)&np.isfinite(p),axis=0)
            if not sel.any():continue
            z=np.where(r[:,sel]==i,p[:,sel],np.nan)
            # Full diagnostics for core use case; regional/fuel horizon summaries everywhere.
            d=diagnostics(z,dates,periods,full=name=="Brisbane" and grade in ["E10","U91"])
            if d:
                result["regions"][grade][name]=d
                print(grade,name,d["sites"],d["reset_episodes"],flush=True)
    if args.age==30:
        ev=pd.read_parquet(src/"events.parquet",columns=["site","name","brand","grade","region","stamp","price"])
        for g in ["E10","U91"]:
            starts=result["regions"][g]["Brisbane"]["reset_dates"]
            result["timing"][g]={name:timing(ev,starts,g,dates,(pd.Timestamp(start),pd.Timestamp(end)))
                  for name,start,end in [("2019–23","2019-01-01","2023-12-31"),
                    ("2024–26","2024-01-01",audit["end"])]}
    (src/f"diagnostics-age{args.age}.json").write_text(json.dumps(result,indent=2,allow_nan=False)+"\n")

if __name__=="__main__":main()
