"""Matched-week price levels, cycle age drift and usual-station case studies."""
import argparse,json
from pathlib import Path
import numpy as np
import pandas as pd
from analyse import forward,roll,outcome_stats,safe

def median(x):return safe(np.nanmedian(x)) if len(x) else None

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--cache",type=Path,default=Path(".data/phase1"))
    args=p.parse_args()
    src=args.cache/"prepared"
    audit=json.loads((src/"audit.json").read_text())
    diag=json.loads((src/"diagnostics-age30.json").read_text())
    dates=pd.date_range(audit["start"],audit["end"])
    ev=pd.read_parquet(src/"events.parquet",columns=["site","name","stamp","grade","region"])
    names=ev[ev.region=="Brisbane"].sort_values("stamp").drop_duplicates("site",keep="last").set_index("site").name
    fav=names[names.str.contains(r"Freedom Fuels Mt Gravatt|Liberty.*Annerley",case=False,regex=True)]
    result={}
    for g in ["E10","U91"]:
        with np.load(src/(g+".npz")) as f:
            region,price,sites=f["region"],f["price"],f["sites"]
        sel=np.any((region==1)&np.isfinite(price),axis=0)
        z=np.where(region[:,sel]==1,price[:,sel],np.nan);sites=sites[sel]
        starts=pd.to_datetime(diag["regions"][g]["Brisbane"]["reset_dates"])
        by_year={}
        a=roll(z,4,"min");comparable=np.isfinite(a);up=comparable&(z-a>=9.999)
        n=comparable.sum(axis=1);r=up.sum(axis=1)
        breadth=np.divide(r,n,out=np.full(len(z),np.nan),where=n>0)
        lo14=roll(z,14,"min")
        low,high=forward(z,7)
        for label,period in [("2019–23",dates.year<=2023),("2024",dates.year==2024),
                             ("2025–26",dates.year>=2025),("all",np.ones(len(dates),bool))]:
            mondays=np.where((dates.dayofweek==0)&period)[0]
            weekly=[]
            for i in mondays:
                if i+6>=len(z) or not period[i+6]:continue
                w=z[i:i+7]
                valid=np.isfinite(w).all(axis=0)
                x=w[:,valid]
                if x.size:weekly.append(x-x.mean(axis=0))
            v=np.concatenate(weekly,axis=1)
            # Each complete station-week contributes all 7 weekdays equally.
            in_period=starts[(starts>=dates[period][0])&(starts<=dates[period][-1])]
            day_gap=np.diff(in_period)/np.timedelta64(1,"D")
            last_day=dates[period][-1]
            # Track age after prior market reset; not a future-informed cycle gauge.
            idx=np.searchsorted(starts.values,dates.values,side="right")-1
            since=np.where(idx>=0,(dates.values-starts.values[np.maximum(0,idx)])/np.timedelta64(1,"D"),np.nan)
            mask=(period&(dates<=last_day-pd.Timedelta(days=7)))[:,None]
            age_bands={}
            for a,b in [(0,7),(8,14),(15,21),(22,28),(29,35),(36,49),(50,10000)]:
                age_bands[f"{a}–{b if b!=10000 else '+'}"]=outcome_stats(z,low,high,mask&((since>=a)&(since<=b))[:,None]&(z-lo14<=3.001))
            by_year[label]={"matched_station_weeks":int(v.shape[1]),
                "weekday_mean_deviation":[safe(x) for x in v.mean(axis=1)],
                "reset_count":len(in_period),"gap_median_days":median(day_gap),
                "gap_quantiles_days":[safe(x) for x in np.quantile(day_gap,[.25,.75])] if len(day_gap) else [],
                "cycle_age_bands_near_low":age_bands}
        favorites={}
        for site,name in fav.items():
            j=np.where(sites==site)[0]
            if len(j)!=1:continue
            i=int(j[0]);v=z[:,i:i+1]
            other_n=n-comparable[:,i]
            b=np.divide(r-up[:,i],other_n,out=np.full(len(z),np.nan),where=other_n>0)
            near=(v-lo14[:,i:i+1]<=3.001)
            records={}
            for label,period in [("2019–23",dates.year<=2023),("2024",dates.year==2024),
                                 ("2025–26",dates.year>=2025),("all",np.ones(len(dates),bool))]:
                scope=(period&(dates<=dates[period][-1]-pd.Timedelta(days=7)))[:,None]
                records[label]={"all":outcome_stats(v,low[:,i:i+1],high[:,i:i+1],scope),
                         "near_low_breadth_below5":outcome_stats(v,low[:,i:i+1],high[:,i:i+1],scope&near&(b<.05)[:,None]),
                         "near_low_breadth_15plus":outcome_stats(v,low[:,i:i+1],high[:,i:i+1],scope&near&(b>=.15)[:,None])}
            favorites[site]={"name":name,"periods":records}
        result[g]={"periods":by_year,"favorites":favorites}
    (src/"deep-dive.json").write_text(json.dumps(result,indent=2,allow_nan=False)+"\n")
if __name__=="__main__":main()
