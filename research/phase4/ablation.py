"""Diagnostic component ablation, never used to change the locked main selection.

Initially run on 2023 development and 2026 retrospective periods, then extend to 2024/25 as a post-hoc consistency check. Compare annual
Phase 2 + regime features, and rolling refits with only the original features.
Neither diagnostic is eligible for post-hoc promotion.
"""
import argparse,json
from pathlib import Path
import numpy as np
from threadpoolctl import threadpool_limits
from adaptive import (Data,Extended,GRADES,DEV,fit_pair,predict,extra_features,rolling_forecast,
                      purchases,measures,objective,sliced,market_context)
class Expanded(Extended):
    def feat(self,ix,h,columns=None):
        if columns is not None:raise ValueError("diagnostic does not use column selection")
        return super().feat(ix,h)

def main():
    ap=argparse.ArgumentParser(description=__doc__);ap.add_argument("--data",type=Path,default=Path(".data/phase2"))
    ap.add_argument("--out",type=Path,default=Path(".data/phase4/ablation.json"));ap.add_argument("--extend",action="store_true",help="also run 2024/25, appending to existing diagnostics");a=ap.parse_args()
    d=Data(a.data);x=extra_features(d);ctx=market_context(d);z=Expanded(d,x)
    result=json.loads(a.out.read_text()) if a.extend and a.out.exists() else {"status":"component diagnostics only; not eligible for model selection","periods":{}}
    with threadpool_limits(limits=2):
        periods=[
            ("development","2022-12-31","2023-01-01","2023-04-30",*DEV),
            ("2026","2025-06-30","2025-07-01","2025-12-31","2026-01-01","2026-11-30")]
        if a.extend:periods.extend([("2024","2023-06-30","2023-07-01","2023-12-31","2024-01-01","2024-12-31"),("2025","2024-06-30","2024-07-01","2024-12-31","2025-01-01","2025-12-31")])
        for name,fe,cs,ce,start,end in periods:
            if name in result["periods"]:continue
            print("ablation",name,flush=True)
            fit,_=fit_pair(z,"logistic",fe,cs,ce)
            pred=predict(z,fit,start,end)
            ss,pp,_,i,j=sliced(d,pred,start,end,ctx);sc=d.scope(start,end)[:,i:j]
            annual=measures(ss,purchases(ss,pp),sc);del pred,pp,fit
            # Constant column contributes zero to every logit, equivalent to
            # no additional features; use same rolling retrain recipe.
            p,updates=rolling_forecast(d,np.zeros(d.p.shape+(1,),np.float32),start,end)
            rr={k:v[:,:,i:j] for k,v in p.items()}
            rolling=measures(ss,purchases(ss,rr),sc)
            result["periods"][name]={"annual_plus_regime":annual,"rolling_without_regime":rolling,
                 "annual_objective":objective(annual),"rolling_objective":objective(rolling),"updates":updates}
            a.out.write_text(json.dumps(result,indent=2,allow_nan=False)+"\n")
            print(name,result["periods"][name]["annual_objective"],result["periods"][name]["rolling_objective"],flush=True)
if __name__=="__main__":main()
