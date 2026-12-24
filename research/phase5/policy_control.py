"""Post-hoc control: isolate risk-weight change from new station features."""
from pathlib import Path
import json
from threadpoolctl import threadpool_limits
from personalized import (Data,GRADES,H,BASE,Expanded,extra_features,local_cohort,fit_pair,predict,
                          slice_data,slice_pred,route,purchase,measures,objective,paired)
def main():
    d=Data(Path(".data/phase2"));c=local_cohort(d);bmodel=Expanded(d,extra_features(d))
    start,end="2026-01-01","2026-11-30";z,groups,i,j=slice_data(d,start,end,c);cheap=c["primary"][:,i:j]
    with threadpool_limits(limits=2):
        m,_=fit_pair(bmodel,"logistic","2025-06-30","2025-07-01","2025-12-31")
        b=slice_pred(predict(bmodel,m,start,end),i,j)
    old={h:purchase(z,b,h,BASE) for h in H}
    new={h:route(z,b,b,cheap,h,[0,1,5]) for h in H}
    mm=measures(z,old,groups["primary"]);nn=measures(z,new,groups["primary"])
    outcome={"status":"post-hoc diagnostic not eligible for selection; only risk weight changed from 3 to 5","phase4":mm,
             "phase4_risk5":nn,"objectives":{"phase4":objective(mm),"phase4_risk5":objective(nn)},
             "paired_7d_primary":paired(z,new[7][0],old[7][0],groups["primary"])}
    Path(".data/phase5/policy-control.json").write_text(json.dumps(outcome,indent=2,allow_nan=False)+"\n")
    print(outcome["objectives"],flush=True)
if __name__=="__main__":main()
