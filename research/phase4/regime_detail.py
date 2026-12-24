"""Paired 2026 diagnostics for the post-hoc annual + regime ablation."""
from pathlib import Path
import json
import numpy as np
from threadpoolctl import threadpool_limits
from adaptive import (Data,GRADES,ROOT,extra_features,market_context,fit_pair,predict,
                      portable_forecasts,purchases,measures,paired,sliced,policy_metric)
from ablation import Expanded
def main():
    d=Data(Path(".data/phase2"));x=extra_features(d);z=Expanded(d,x);ctx=market_context(d)
    start,end="2026-01-01","2026-11-30"
    with threadpool_limits(limits=3):
        m,_=fit_pair(z,"logistic","2025-06-30","2025-07-01","2025-12-31")
        p=predict(z,m,start,end)
        ss,pp,c,i,j=sliced(d,p,start,end,ctx);del p
        ca=purchases(ss,pp)
        art=json.loads((ROOT/"phase2/results/replay-model-2026.json").read_text())
        b=portable_forecasts(d,art,start,end);ba=purchases(ss,{k:v[:,:,i:j] for k,v in b.items()})
        sc=d.scope(start,end)[:,i:j]
        out={"status":"post-hoc exploratory retrospective diagnostic","policies":{"phase2":measures(ss,ba,sc),
          "annual_plus_regime":measures(ss,ca,sc)},"paired_vs_phase2":{str(h):paired(ss,ca[h][0],ba[h][0],sc) for h in (3,5,7)}}
        out["subgroups"]={}
        # Historical cheap-station indicator is known at decision time.
        for label,mask in [("historically_cheap",sc&(c%2==1)),("other_stations",sc&(c%2==0)),
                           ("normal",sc&(c//2==0)),("falling",sc&(c//2==1)),("rising",sc&(c//2==2))]:
            if all(mask[g].any() for g in range(len(GRADES))):
                out["subgroups"][label]={"phase2":policy_metric(ss,*ba[7],mask,7),
                                       "annual_plus_regime":policy_metric(ss,*ca[7],mask,7)}
        Path(".data/phase4/regime-detail.json").write_text(json.dumps(out,indent=2,allow_nan=False)+"\n")
        print(out["paired_vs_phase2"]["7"],flush=True)
if __name__=="__main__":main()
