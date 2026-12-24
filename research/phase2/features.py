"""Build point-in-time Brisbane E10/U91 features and separate forward labels.

Decision clock = local daily close. No future observations, later cycle troughs,
full-history leader rankings, global imputations or future prices in features.
Phase 1's reconstructed close archive is the exact comparator.
"""
from __future__ import annotations
import argparse, gzip, json, warnings
from pathlib import Path
import numpy as np
import pandas as pd
warnings.filterwarnings("ignore", message="All-NaN slice encountered")
warnings.filterwarnings("ignore", message="Mean of empty slice")
GRADES=("E10","U91")
HORIZONS=tuple(range(1,8))

def lag(a,n):
    b=np.full_like(a,np.nan,dtype=np.float32)
    if n==0:return a.astype(np.float32)
    b[n:]=a[:-n]
    return b

def rolling(a,n,kind,min_periods=None):
    x=pd.DataFrame(a).rolling(n,min_periods=n if min_periods is None else min_periods)
    return getattr(x,kind)().to_numpy(dtype=np.float32)

def forward(a,n,kind):
    b=np.full_like(a,np.nan,dtype=np.float32)
    if len(a)>n:b[:-n]=rolling(a[1:][::-1],n,kind)[::-1][:len(a)-n]
    return b

def ratio(a,b):
    a,b=np.broadcast_arrays(a,b)
    return np.divide(a,b,out=np.full(a.shape,np.nan,dtype=np.float32),where=(b>0)&np.isfinite(b))

def market_stats(p):
    obs=np.isfinite(p);n=obs.sum(1)
    med=np.nanmedian(p,axis=1).astype(np.float32)
    q25,q75=np.nanpercentile(p,[25,75],axis=1).astype(np.float32)
    low4=rolling(p,4,"min");high4=rolling(p,4,"max");low14=rolling(p,14,"min")
    comp=np.isfinite(low4);up=comp&(p-low4>=9.999);down=comp&(high4-p>=9.999)
    comp14=np.isfinite(low14);up14=comp14&(p-low14>=9.999)
    prev=lag(p,1);dc=p-prev;valid=np.isfinite(dc)
    inc=valid&(dc>=0.099);dec=valid&(dc<=-0.099)
    return dict(obs=obs,n=n,med=med,q25=q25,q75=q75,low4=low4,comp=comp,up=up,down=down,
                comp14=comp14,up14=up14,inc=inc,dec=dec,valid=valid,dc=dc,
                breadth=ratio(up.sum(1),comp.sum(1)),reverse=ratio(down.sum(1),comp.sum(1)),
                raised14=ratio(up14.sum(1),comp14.sum(1)))

def cycle_clock(breadth,count,jumps):
    # Online approximation of regional reset timing, known at the current close.
    age=np.full(len(breadth),np.nan,np.float32); quiet=age.copy(); interval=age.copy()
    last_active=-100000;start=-100000;prior_interval=np.nan
    for t in range(len(breadth)):
        active=breadth[t]>=.10 and count[t]>=20 and jumps[t]>=3
        if active:
            if t-last_active>14:
                if start>=0:prior_interval=t-start
                start=t
            last_active=t
        if start>=0:age[t]=t-start
        if last_active>=0:quiet[t]=t-last_active
        interval[t]=prior_interval
    return age,quiet,interval

def local_features(p,s,order):
    # Fixed nearest 12 other sites; only those with prices available now count.
    out={k:np.full(p.shape,np.nan,np.float32) for k in
         ("local_count","local_med_gap","local_min_gap","local_breadth","local_reversal","local_net_up")}
    for i,js in enumerate(order):
        pp=p[:,js]
        out["local_count"][:,i]=np.isfinite(pp).sum(1)
        out["local_med_gap"][:,i]=np.nanmedian(pp,axis=1)-p[:,i]
        out["local_min_gap"][:,i]=np.nanmin(pp,axis=1)-p[:,i]
        out["local_breadth"][:,i]=ratio(s["up"][:,js].sum(1),s["comp"][:,js].sum(1))
        out["local_reversal"][:,i]=ratio(s["down"][:,js].sum(1),s["comp"][:,js].sum(1))
        out["local_net_up"][:,i]=ratio(s["inc"][:,js].sum(1)-s["dec"][:,js].sum(1),s["valid"][:,js].sum(1))
    return out

def build_features(p,other,age,dates,order,day_events,grade):
    shape=p.shape; g=market_stats(p); cross=market_stats(other)
    features=[];names=[];groups=[]
    def add(group,name,x):
        x=np.asarray(x,np.float32)
        if x.ndim==1:x=x[:,None]
        features.append(np.broadcast_to(x,shape).astype(np.float32,copy=False));names.append(name);groups.append(group)
    def many(group,d):
        for k,v in d.items():add(group,k,v)
    add("calendar","weekday_sin",np.sin(dates.dayofweek.to_numpy()*2*np.pi/7))
    add("calendar","weekday_cos",np.cos(dates.dayofweek.to_numpy()*2*np.pi/7))
    add("calendar","month_sin",np.sin((dates.month.to_numpy()-1)*2*np.pi/12))
    add("calendar","month_cos",np.cos((dates.month.to_numpy()-1)*2*np.pi/12))
    add("base","grade_u91",float(grade=="U91"))
    add("base","price",p)
    add("freshness","quote_age",np.where(g["obs"],age,np.nan))
    add("freshness","recent_market_count",g["n"])
    add("freshness","comparable_4",g["comp"].sum(1))
    add("freshness","observed_share_7",rolling(g["obs"].astype(np.float32),7,"mean"))
    for h in (1,3,7,14):
        add("own_price",f"own_change_{h}",p-lag(p,h))
    for h in (7,14,30,60):
        lo=rolling(p,h,"min",min_periods=max(4,h//2))
        hi=rolling(p,h,"max",min_periods=max(4,h//2))
        add("own_price",f"own_above_low_{h}",p-lo)
        if h in (14,30,60):add("own_price",f"own_position_{h}",ratio(p-lo,hi-lo))
    add("own_price","market_median_gap",g["med"][:,None]-p)
    add("own_price","market_q25_gap",g["q25"][:,None]-p)
    add("own_price","market_q75_gap",g["q75"][:,None]-p)
    # Market signals exclude the target's own price jump where possible.
    def other_share(m,n):return ratio(m.sum(1)[:,None]-m,n.sum(1)[:,None]-n)
    b=other_share(g["up"],g["comp"]);rev=other_share(g["down"],g["comp"])
    many("breadth",{"other_breadth":b,"other_reversal":rev,"other_up14":other_share(g["up14"],g["comp14"]),
                    "breadth_change_1":b-lag(b,1),"breadth_change_3":b-lag(b,3),
                    "net_daily_changes":other_share(g["inc"],g["valid"])-other_share(g["dec"],g["valid"]),
                    "market_iqr":g["q75"]-g["q25"],
                    "median_change_1":g["med"]-lag(g["med"],1),
                    "median_change_7":g["med"]-lag(g["med"],7)})
    age_reset,quiet,last_interval=cycle_clock(g["breadth"],g["comp"].sum(1),g["up"].sum(1))
    med=g["med"][:,None]
    market_low=rolling(med,60,"min",30);market_high=rolling(med,60,"max",30)
    many("cycle_age",{"days_since_reset":age_reset,"quiet_days":quiet,
          "last_reset_gap":last_interval,"market_position_60":ratio(med-market_low,market_high-market_low),
          "median_above_60low":med-market_low,"median_change_14":g["med"]-lag(g["med"],14)})
    many("local",local_features(p,g,order))
    # A station's previous 180-day moving/leading profile. Comparisons use
    # only completed observed past days; no future station ranks or name IDs.
    event=g["valid"]&(g["dc"]>=9.999)
    prior_b=np.where(g["comp"].sum(1)[:,None]>=20,g["breadth"][:,None],np.nan)
    early=event&(prior_b<.20)
    cheap=g["obs"]&(p<=g["q25"][:,None]-5)
    count=rolling(event.astype(np.float32),180,"sum",30)
    early_count=rolling(early.astype(np.float32),180,"sum",30)
    past_valid=rolling(g["obs"].astype(np.float32),180,"sum",30)
    many("station_profile",{"own_jump_rate_180":ratio(count,past_valid),"own_early_jump_share_180":ratio(early_count,count),
        "own_cheap_share_180":ratio(rolling(cheap.astype(np.float32),180,"sum",30),past_valid),
        "own_jump_count_180":count})
    many("cross_fuel",{"other_grade_breadth":cross["breadth"],"other_grade_reversal":cross["reverse"],
        "other_grade_breadth_change":cross["breadth"]-lag(cross["breadth"],1),
        "other_grade_market_change_7":cross["med"]-lag(cross["med"],7),
        "other_grade_own_change_1":other-lag(other,1),
        "other_grade_own_above_low14":other-rolling(other,14,"min",7)})
    up=day_events["up"]; down=day_events["down"]; late=day_events["late"]; report=day_events["report"]
    denom=g["n"][:,None]-g["obs"]
    many("intraday",{"other_up_events":ratio(up.sum(1)[:,None]-up,denom),
          "other_down_events":ratio(down.sum(1)[:,None]-down,denom),
          "other_afternoon_up_events":ratio(late.sum(1)[:,None]-late,denom),
          "other_reporting":ratio(report.sum(1)[:,None]-report,denom),
          "intraday_own_up":up,"last_report_hour":day_events["hour"]})
    X=np.stack(features,axis=-1)
    # NaN is intentionally preserved. Fit imputers using training only.
    return X,names,groups

def load_inputs(cache):
    src=cache/"prepared"
    with gzip.open(src/"brisbane-research.json.gz","rt") as f:arc=json.load(f)
    dates=pd.date_range(arc["start"],arc["end"]);sites=np.array([s["id"] for s in arc["stations"]])
    p={g:np.array([s["prices"][g] for s in arc["stations"]],dtype=np.float32).T for g in GRADES}
    coords=np.array([[s["lat"],s["lng"]*.887] for s in arc["stations"]])
    dist=((coords[:,None,:]-coords[None,:,:])**2).sum(-1);np.fill_diagonal(dist,np.inf)
    order=np.argsort(dist,axis=1)[:,:12]
    age={}
    for g in GRADES:
        with np.load(src/(g+".npz")) as data:
            lookup={str(s):i for i,s in enumerate(data["sites"])}
            a=data["age"];age[g]=np.stack([a[:,lookup[s]] if s in lookup else np.full(len(dates),np.nan) for s in sites],axis=1)
    return dates,sites,p,age,order

def intraday_inputs(cache,dates,sites):
    ev=pd.read_parquet(cache/"prepared"/"events.parquet",columns=["site","grade","region","stamp","price","day"])
    ev=ev[ev.grade.isin(GRADES)].sort_values("stamp").copy()
    by=ev.groupby(["site","grade"],sort=False)
    prev=by.price.shift(); prior_region=by.region.shift()
    elapsed=(ev.stamp-by.stamp.shift()).dt.total_seconds()/86400
    valid=(ev.price>0)&(prev>0)&(elapsed<=30)&(prior_region==ev.region)
    change=ev.price-prev
    ev["up"]=valid&(change>=100);ev["down"]=valid&(change<=-100)
    ev["late"]=ev.up&(ev.stamp.dt.hour>=12);ev["report"]=True
    ev["hour"]=ev.stamp.dt.hour+ev.stamp.dt.minute/60
    ev=ev[(ev.region=="Brisbane")&ev.site.isin(sites)]
    out={}
    for g in GRADES:
        daily=ev[ev.grade==g].groupby(["day","site"]).agg(
             {"up":"max","down":"max","late":"max","report":"max","hour":"max"}).reset_index()
        out[g]={}
        for key in ("up","down","late","report","hour"):
            arr=daily.pivot(index="day",columns="site",values=key).reindex(index=dates,columns=sites)
            out[g][key]=arr.to_numpy(dtype=np.float32,na_value=np.nan)
            if key!="hour":out[g][key]=np.nan_to_num(out[g][key],nan=0).astype(np.float32)
    return out

def labels(p):
    # Guarantee identical complete seven-day evaluation windows across horizons.
    lo7=forward(p,7,"min");complete=np.isfinite(p)&np.isfinite(lo7)
    rise=[];save=[];lead=np.zeros(p.shape,np.int8)
    for h in HORIZONS:
        lo,hi=forward(p,h,"min"),forward(p,h,"max")
        y=(hi-p>=9.999)&complete;z=(p-lo>=2.999)&complete
        lead[(lead==0)&y]=h
        rise.append(y);save.append(z)
    return np.stack(rise),np.stack(save),complete,lead

def run(cache,out):
    out.mkdir(parents=True,exist_ok=True)
    dates,sites,p,age,order=load_inputs(cache);evt=intraday_inputs(cache,dates,sites)
    for grade,other in zip(GRADES,GRADES[::-1]):
        print("Features",grade,flush=True)
        X,names,groups=build_features(p[grade],p[other],age[grade],dates,order,evt[grade],grade)
        # Direct prefix check of every feature; identical fixed site geometry.
        n=1200
        prefix,_,_=build_features(p[grade][:n],p[other][:n],age[grade][:n],dates[:n],order,
             {k:v[:n] for k,v in evt[grade].items()},grade)
        np.testing.assert_allclose(prefix,X[:n],rtol=1e-6,atol=1e-5,equal_nan=True)
        y,z,ok,lead=labels(p[grade])
        np.savez_compressed(out/(grade+".npz"),X=X,price=p[grade],rise=y,save=z,complete=ok,lead=lead,
                            sites=sites,names=np.array(names),groups=np.array(groups),dates=dates.to_numpy())
        print("Features =",len(names),"scorable=",int(ok.sum()),"prefix PASS",flush=True)
if __name__=="__main__":
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--cache",type=Path,default=Path(".data/phase1"))
    cli.add_argument("--out",type=Path,default=Path(".data/phase2"))
    a=cli.parse_args();run(a.cache,a.out)
