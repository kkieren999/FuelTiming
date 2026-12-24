"""Post-hoc diagnostic on the user's two pre-named stations, independent of ranking."""
from pathlib import Path
import json
import numpy as np
from threadpoolctl import threadpool_limits
from personalized import (Data,GRADES,BASE,H,Expanded,local_cohort,extra_features,station_features,fit_pair,predict,
                          site_offsets,correct_site,slice_pred,slice_data,purchase,route,measures)
def main():
    d=Data(Path(".data/phase2"));c=local_cohort(d);x=extra_features(d)
    bmodel=Expanded(d,x);rich=Expanded(d,np.concatenate([x,station_features(d,c)],axis=-1))
    result=json.loads(Path(".data/phase5/results.json").read_text());params=result["locked"]["params"]["station_calibrated"]
    fe,cs,ce,start,end="2025-06-30","2025-07-01","2025-12-31","2026-01-01","2026-11-30"
    z,groups,i,j=slice_data(d,start,end,c);cheap=c["primary"][:,i:j]
    with threadpool_limits(limits=2):
        m,_=fit_pair(bmodel,"logistic",fe,cs,ce);b=slice_pred(predict(bmodel,m,start,end),i,j)
    with threadpool_limits(limits=4):
        m,_=fit_pair(rich,"logistic",fe,cs,ce);p=slice_pred(predict(rich,m,start,end),i,j)
        p=correct_site(p,site_offsets(d,rich,m,cs,ce))
    ba={h:purchase(z,b,h,BASE) for h in H}
    ca={h:route(z,b,p,cheap,h,params) for h in H}
    assert measures(z,ba,groups["primary"])==result["folds"]["2026"]["families"]["phase4"]["groups"]["primary"]
    assert measures(z,ca,groups["primary"])==result["folds"]["2026"]["families"]["station_calibrated"]["groups"]["primary"]
    out={"status":"post-hoc comparison of pre-named stations; no promotion","stations":{}}
    for sid,name in [("61401545","Freedom Fuels Mt Gravatt"),("61477691","Liberty Annerley (formerly Coles Express/Shell)")]:
        ix=np.where(d.sites==sid)[0]
        if not len(ix):continue
        k=ix[0];mask=np.zeros_like(groups["all"]);mask[:,:,k]=groups["all"][:,:,k]
        if not all(mask[g].any() for g in range(2)):continue
        out["stations"][sid]={"name":name,"phase4":measures(z,ba,mask),"station_calibrated":measures(z,ca,mask),
                "primary_cheap_arrivals":{grade:int((mask[g]&cheap[g]).sum()) for g,grade in enumerate(GRADES)},
                "primary_cheap_share":{grade:float((mask[g]&cheap[g]).sum()/mask[g].sum()) for g,grade in enumerate(GRADES)}}
    Path(".data/phase5/named-stations.json").write_text(json.dumps(out,indent=2,allow_nan=False)+"\n")
    print("named stations verified",list(out["stations"]),flush=True)
if __name__=="__main__":main()
