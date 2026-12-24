"""Development-only feature tests: one group added, then one group removed.

Same train/calibration/development dates and sampled rows for every model;
logistic seven-day classifiers as a fast, reproducible diagnostic. AP
measures ranking; Brier measures probability error (smaller is better).
No selection or refit using 2024–26 outcomes.
"""
import argparse,json,time
from pathlib import Path
import numpy as np
from sklearn.metrics import average_precision_score,brier_score_loss
from sklearn.linear_model import LogisticRegression
from threadpoolctl import threadpool_limits
from train import Data,model,logit,SEED,DEV
def run(root,threads):
    d=Data(root);groups=list(dict.fromkeys(d.groups.tolist()));base=d.groups=="base"
    tests={"base_only":base,"all":np.ones(len(d.names),bool)}
    for g in groups:
        if g=="base":continue
        tests["only_"+g]=base|(d.groups==g)
        tests["without_"+g]=d.groups!=g
    ti=d.sample(d.scope("2019-01-01","2022-12-31"),100000,SEED+5)
    ci=d.sample(d.scope("2023-01-01","2023-04-30"),30000,SEED+6)
    vi=np.flatnonzero(d.scope(*DEV))
    result={"fit":"2019–22","calibrate":"Jan–Apr 2023","development":"May–Dec 2023","models":{}}
    with threadpool_limits(limits=threads):
        for lab,cols in tests.items():
            entry={}
            for target in ("rise","save"):
                m=model("logistic")
                m.fit(d.feat(ti,7,cols),d.labels(target,ti,7))
                cal=LogisticRegression(C=10,max_iter=100)
                cal.fit(logit(m.predict_proba(d.feat(ci,7,cols))[:,1]),d.labels(target,ci,7))
                p=cal.predict_proba(logit(m.predict_proba(d.feat(vi,7,cols))[:,1]))[:,1]
                y=d.labels(target,vi,7)
                entry[target]={"ap":float(average_precision_score(y,p)),"brier":float(brier_score_loss(y,p)),
                       "base_rate":float(y.mean()),"n":len(y)}
            result["models"][lab]=entry
            print(lab,[(k,round(v["ap"],4),round(v["brier"],4)) for k,v in entry.items()],flush=True)
    (root/"ablation.json").write_text(json.dumps(result,indent=2)+"\n")
if __name__=="__main__":
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--data",type=Path,default=Path(".data/phase2"));cli.add_argument("--threads",type=int,default=3)
    a=cli.parse_args();run(a.data,a.threads)
