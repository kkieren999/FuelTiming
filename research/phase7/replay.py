"""Rebuild Phase 6 chronological price predictions exactly, not the frozen future model."""
import argparse,json,sys
from pathlib import Path
import numpy as np
from threadpoolctl import threadpool_limits
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent/"phase6"))
from short_horizon import (Data,GRADES,DEV,FOLDS,SEED,Expanded,extra_features,local_cohort,station_features,
    teacher,wait_outcome,wait_decision,cost_preds,measures,regressor,H,require)
def generate(data,out):
    out.mkdir(parents=True,exist_ok=True)
    d=Data(data);c=local_cohort(d);x=extra_features(d);base=Expanded(d,x);s=station_features(d,c)
    rich=Expanded(d,np.concatenate([x,s],axis=-1));del s,x
    ready=np.zeros(d.shape,bool);delta=np.full((5,)+d.shape,np.nan,np.float32)
    import gzip
    full=json.loads(gzip.decompress((HERE.parent/"phase6/results/full-backtest.json.gz").read_bytes()))
    def update(z,groups,i,j,acts,b):
        ready[:,i:j]=groups["all"]
        for h in H:delta[h-1,:,i:j]=wait_outcome(z,acts,h)[0]-z.p
    def fit():
        ix=d.sample(ready,150000,SEED);g,t,s=np.unravel_index(ix,d.shape)
        h=np.random.default_rng(SEED).integers(1,6,len(ix));v=delta[h-1,g,t,s]
        require(np.isfinite(v).all(),"unmatured targets")
        m=regressor();m.fit(rich.feat(ix,h),(v+10*(v>=9.999)).astype(np.float32),
             sample_weight=np.where(c["primary"].reshape(-1)[ix],2.,1.));return m
    def evaluate(y,fe,cs,ce,start,end):
        m=fit();z,groups,i,j,acts,b=teacher(d,base,c,fe,cs,ce,start,end)
        v=cost_preds(d,rich,z,i,j,{"short_direct":m})["short_direct"]
        cheap=c["primary"][:,i:j];a=wait_decision(z,acts,v,cheap,1.)
        actual=measures(z,a,groups["primary"])
        old=full["development"] if y=="development" else full["folds"][y]
        require(actual==old["families"]["short_direct"]["metrics"]["primary"],f"Phase6 outcome mismatch {y}")
        require(measures(z,acts,groups["primary"])==old["families"]["phase4"]["metrics"]["primary"],f"Phase4 mismatch {y}")
        # Select station for user from previous quote coverage, not future cheap status.
        prev=np.isfinite(d.p[:,max(0,i-180):i]).sum(axis=1)>=60
        # Cheap in prior 180d >=30 observed eligible days, else broad prior-known.
        stable=(c["primary"][:,max(0,i-180):i].sum(axis=1)>=30)&prev
        np.savez_compressed(out/f"{y}.npz",dates=np.asarray(z.dates,dtype="datetime64[D]"),sites=d.sites.astype(str),
            price=z.p,scope=groups["primary"],all_scope=groups["all"],cheap=cheap,known=prev,stable=stable,
            value=v,teacher_days=np.stack([acts[h][1] for h in range(6)]),
            teacher_paid=np.stack([acts[h][0] for h in range(6)]))
        print("Verified & saved",y,int(groups["primary"].sum()),flush=True)
        return z,groups,i,j,acts,b
    with threadpool_limits(limits=3):
        for y in (2021,2022):
            update(*teacher(d,base,c,f"{y-1}-06-30",f"{y-1}-07-01",f"{y-1}-12-31",f"{y}-01-01",f"{y}-12-31"))
            print("Mature teacher",y,flush=True)
        evaluate("development","2022-12-31","2023-01-01","2023-04-30",*DEV)
        update(*teacher(d,base,c,"2022-06-30","2022-07-01","2022-12-31","2023-01-01","2023-12-31"))
        for y,fe,cs,ce,start,end in FOLDS:
            r=evaluate(y,fe,cs,ce,start,end)
            if y!="2026":update(*r)
if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("--data",type=Path,default=Path(".data/phase2"));p.add_argument("--out",type=Path,default=Path(".data/phase7/replay"));a=p.parse_args();generate(a.data,a.out)
