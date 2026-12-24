"""Simulate driver routines over historical out-of-fold price decisions.
Synthetic visits and safe limits are assumptions, not estimated human behavior.
"""
import argparse,json,math
from pathlib import Path
import numpy as np
HERE=Path(__file__).resolve().parent
PROTOCOL=json.loads((HERE/"protocol.json").read_text())
PROFILES=PROTOCOL["profiles"];POLICIES=PROTOCOL["policies"];GRADES=["E10","U91"];SEED=PROTOCOL["seed"]
FOLDS=["development","2024","2025","2026"]
def cadence(stamps,t):
    visits=[v for v in stamps if v<=t]
    iv=np.diff(visits[-9:]);iv=iv[iv>0]
    if len(iv)<4:return None
    e,m,l=map(float,np.quantile(iv,[.2,.5,.8]))
    return {"early":e-(t-visits[-1]),"median":m-(t-visits[-1]),"late":l-(t-visits[-1]),
            "regular":(l-e)/m<=.6,"interval":m,"last":visits[-1]}
def limits(policy,h,c):
    if not 0<=h<=5:raise ValueError("invalid safe deadline")
    threshold=1.
    if policy=="buy_now":return 0,threshold
    if policy=="uniform_cautious_0":threshold=0.
    if policy=="uniform_cautious_half":threshold=.5
    if not c or not c["regular"]:return h,threshold
    if policy=="phase6_hard_routine":h=min(h,max(0,math.floor(c["early"])))
    if policy in ("personal_soft_zero","personal_hybrid") and c["median"]<=1:threshold=0.
    if policy=="personal_soft_half" and c["median"]<=1:threshold=.5
    if policy in ("personal_median_buffer","personal_hybrid"):h=min(h,max(0,math.floor(c["median"])+1))
    if policy=="personal_early_buffer":h=min(h,max(0,math.floor(c["early"])+1))
    return h,threshold
def days_between(rng,profile,day,scale):
    # Interval is a synthetic habitual visit, not a tank capacity or mileage.
    if profile=="frequent":v=rng.normal(4.,.65)
    elif profile=="weekly":v=rng.normal(7.,.75)
    elif profile=="fortnightly":v=rng.normal(14.,1.4)
    elif profile=="irregular":v=rng.uniform(3,17)
    elif profile=="partial_topups":v=rng.normal(3.5,.7) if rng.random()<.45 else rng.normal(8.,1.2)
    elif profile=="changed_routine":v=rng.normal(10 if day<60 else 5,1.1)
    elif profile=="missing_stamps":v=rng.normal(7.,.85)
    else:raise ValueError(profile)
    return max(2,int(round(v*scale)))
def opportunities(a,fold,station_id=None,cold=False):
    rng=np.random.default_rng(SEED+FOLDS.index(fold)*1000+(98 if station_id else 0))
    p=a["price"];n=p.shape[1];out=[];coverage={"generated":0,"missing_windows":0,"not_locally_cheap":0,"users_generated":0}
    user_id=0
    for g in range(2):
      pool=np.flatnonzero(a["stable"][g])
      if not len(pool):pool=np.flatnonzero(a["known"][g])
      if station_id:
        pool=np.flatnonzero(a["sites"]==station_id)
      if not len(pool):raise ValueError("no preknown stations")
      for profile in PROFILES:
        for _ in range(PROTOCOL["users_per_grade_profile_per_fold"] if not station_id else 35):
          user_id+=1;coverage["users_generated"]+=1
          s=int(rng.choice(pool));scale=float(rng.uniform(.87,1.13));day=-210-int(rng.integers(0,15));stamps=[]
          # All prior visits are generated in order. We never use the current
          # eventual purchase to calculate arrival-time cadence or safe limit.
          while day<n:
            gap=days_between(rng,profile,day,scale);due=day+gap
            # Current driver opens app while nearing hypothetical preferred visit.
            # Lead stays before due and after previous visit; independent of prices.
            lead=min(gap-1,int(rng.choice([0,1,2,3,4,5],p=[.10,.23,.27,.21,.13,.06])))
            t=due-lead
            # Actual driver supplied conservative bound, usually a little more
            # flexible than their preferred visit. Some have to fill sooner.
            h=max(0,min(5,lead+int(rng.choice([-1,0,1,2,3],p=[.05,.30,.30,.25,.10]))))
            if 0<=t<n-7:
              coverage["generated"]+=1
              if not a["all_scope"][g,t,s]:coverage["missing_windows"]+=1
              elif not a["scope"][g,t,s]:coverage["not_locally_cheap"]+=1
              else:
                c=cadence(stamps,t)
                row={"user":user_id,"g":g,"profile":profile,"s":s,"t":t,"h":h,"lead":lead,"cadence":c,
                     "stamps":len(stamps),"last":stamps[-1] if stamps else None,"arrive":float(p[g,t,s]),
                     "oracle":float(p[g,t:t+h+1,s].min()),"paid":{},"delay":{}}
                for name in POLICIES:
                  hh,th=limits(name,h,c)
                  if hh==0:offset=0
                  elif name=="phase4":
                    offset=int(a["teacher_days"][hh,g,t,s])
                  elif float(a["value"][hh-1,g,t,s])<=th:
                    offset=1+int(a["teacher_days"][hh-1,g,t+1,s])
                  else:offset=0
                  if not 0<=offset<=hh<=h:raise ValueError("policy exceeded confirmed horizon")
                  row["delay"][name]=offset;row["paid"][name]=float(p[g,t+offset,s])
                # Verify control against exact archived Phase6 price calculation.
                if row["delay"]["phase6"]:
                    if row["paid"]["phase6"]!=float(a["teacher_paid"][h-1,g,t+1,s]):raise ValueError("wait replay mismatch")
                out.append(row)
            # Exogenous observed actual visit. Missing stamp means missing, not
            # zero fuel. Partial top-ups are genuine visits, not full tank.
            prob=.70 if profile=="missing_stamps" else .97
            if rng.random()<prob and (not cold or due>=0):stamps.append(due)
            day=due
    coverage["scored"]=len(out);coverage["users_scored"]=len({r["user"] for r in out})
    return out,coverage
def metrics(rows,k):
    if not rows:return None
    paid=np.array([r["paid"][k] for r in rows]);d=np.array([r["delay"][k] for r in rows])
    now=np.array([r["arrive"] for r in rows]);best=np.array([r["oracle"] for r in rows]);lead=np.array([r["lead"] for r in rows]);h=np.array([r["h"] for r in rows])
    regret=paid-best
    return {"n":len(rows),"regret":float(regret.mean()),"costly_wait":float(np.mean(paid-now>=9.999)),
        "within_2c":float(np.mean(regret<=2.0001)),"paid_cpl":float(paid.mean()),"saving_vs_now_cpl":float((now-paid).mean()),
        "missed_preferred_date":float(np.mean(d>lead)),"mean_wait":float(d.mean()),"bought_now":float(np.mean(d==0)),
        "unsafe_wait":int(np.sum(d>h))}
def objective(m,convenience=2):
    return m["regret"]+20*m["costly_wait"]+convenience*m["missed_preferred_date"]
def balanced(rows,k,convenience=2):
    sub=[metrics([r for r in rows if r["profile"]==p and r["g"]==g],k) for p in PROFILES for g in range(2)]
    if any(m is None for m in sub):raise ValueError("empty primary subgroup")
    return float(np.mean([objective(m,convenience) for m in sub]))
def cadence_quality(rows):
    known=[r for r in rows if r["cadence"]];regular=[r for r in known if r["cadence"]["regular"]]
    if not known:return {"n":len(rows),"coverage":0}
    def vals(known):
        c=[r["cadence"] for r in known];actual=np.asarray([r["lead"] for r in known])
        predicted=np.array([v["median"] for v in c]);# fixed weekly forecast from last recorded stamp, equally observable
        weekly=np.array([7-(r["t"]-r["last"]) for r in known])
        low=np.array([v["early"] for v in c]);high=np.array([v["late"] for v in c])
        return {"n":len(known),"personal_mae_days":float(np.abs(predicted-actual).mean()),
                "fixed_weekly_mae_days":float(np.abs(weekly-actual).mean()),
                "window_coverage":float(((low<=actual)&(actual<=high)).mean())}
    return {"n":len(rows),"coverage":len(known)/len(rows),"regular_fraction":len(regular)/len(rows),
            "all_estimated":vals(known),"regular_only":vals(regular) if regular else None}
def paired(rows,k,seed=SEED):
    # Arrival-date block bootstrap, same synthetic episodes / shared fuel price paths.
    blocks=sorted({r["t"]//42 for r in rows});groups=[list(filter(lambda r:r["t"]//42==b,rows)) for b in blocks]
    vals=[]
    for group in groups:
        delta=np.array([[r["paid"][k]-r["paid"]["phase6"],
              float(r["paid"][k]-r["arrive"]>=9.999)-float(r["paid"]["phase6"]-r["arrive"]>=9.999),
              float(r["delay"][k]>r["lead"])-float(r["delay"]["phase6"]>r["lead"])] for r in group])
        vals.append((len(group),delta.sum(axis=0)))
    rng=np.random.default_rng(seed);bs=rng.integers(len(vals),size=(2000,len(vals)));ns=np.asarray([a for a,b in vals]);s=np.asarray([b for a,b in vals])
    boot=s[bs].sum(1)/ns[bs].sum(1)[:,None];lo,hi=np.quantile(boot,[.025,.975],axis=0)
    return {"blocks":len(blocks),"regret_difference_ci":list(map(float,[lo[0],hi[0]])),
        "costly_wait_difference_ci":list(map(float,[lo[1],hi[1]])),"missed_date_difference_ci":list(map(float,[lo[2],hi[2]]))}
def summarize(rows,selected,coverage,personal):
    comparisons=tuple(dict.fromkeys(("phase6",selected,personal,"uniform_cautious_0","phase6_hard_routine","buy_now")))
    return {"coverage":coverage,
      "all":{k:metrics(rows,k) for k in POLICIES},
      "objectives":{k:balanced(rows,k) for k in POLICIES},
      "price_only_objectives":{k:balanced(rows,k,0) for k in POLICIES},
      "convenience_sensitivity":{str(w):{k:balanced(rows,k,w) for k in comparisons} for w in [0,1,2,5]},
      "by_profile":{p:{k:metrics([r for r in rows if r["profile"]==p],k) for k in comparisons} for p in PROFILES},
      "by_grade":{g:{k:metrics([r for r in rows if r["g"]==i],k) for k in POLICIES} for i,g in enumerate(GRADES)},
      "by_horizon":{str(h):{k:metrics([r for r in rows if r["h"]==h],k) for k in comparisons} for h in range(6)},
      "cadence_quality":cadence_quality(rows),
      "cadence_by_profile":{p:cadence_quality([r for r in rows if r["profile"]==p]) for p in PROFILES},
      "changed_decisions":sum(r["delay"][selected]!=r["delay"]["phase6"] for r in rows),
      "paired":{k:paired(rows,k) for k in (selected,personal,"uniform_cautious_0","phase6_hard_routine")},
      "personal_changed_decisions":sum(r["delay"][personal]!=r["delay"]["phase6"] for r in rows)}
def main():
    ap=argparse.ArgumentParser();ap.add_argument("--replay",type=Path,default=Path(".data/phase7/replay"));ap.add_argument("--out",type=Path,default=Path(".data/phase7/backtest.json"));args=ap.parse_args()
    results={"protocol":PROTOCOL,"folds":{}};selected=None
    for fold in FOLDS:
        a=dict(np.load(args.replay/f"{fold}.npz",allow_pickle=False));rows,cover=opportunities(a,fold)
        if fold=="development":
            # Baseline and universal controls included; cannot claim personalized
            # gains if simple caution is best. Buy-now/Phase4 also valid controls.
            objectives={k:balanced(rows,k) for k in POLICIES}
            selected=min(objectives,key=objectives.get)
            personal=[k for k in POLICIES if k.startswith("personal_") or k=="phase6_hard_routine"]
            results["best_personal_dev"]=min(personal,key=objectives.get)
            results["selected_dev"]=selected
        q=summarize(rows,selected,cover,results["best_personal_dev"]);results["folds"][fold]=q
        print(fold,selected,len(rows),{k:round(v,4) for k,v in q["objectives"].items()},flush=True)
        if fold=="2026":
            liberty,c=opportunities(a,fold,"61477691")
            results["liberty_annerley"]=summarize(liberty,selected,c,results["best_personal_dev"])
            cold,cc=opportunities(a,fold,cold=True)
            require_same=[(r["user"],r["t"],r["h"],r["s"],r["g"],r["paid"]["phase6"]) for r in rows]==[(r["user"],r["t"],r["h"],r["s"],r["g"],r["paid"]["phase6"]) for r in cold]
            if not require_same:raise ValueError("cold-start safety stress modified paired episodes")
            results["cold_start_2026"]=summarize(cold,selected,cc,results["best_personal_dev"])
        args.out.parent.mkdir(parents=True,exist_ok=True);args.out.write_text(json.dumps(results,indent=2,allow_nan=False)+"\n")
if __name__=="__main__":main()
