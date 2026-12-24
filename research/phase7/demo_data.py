"""Generate 3 labeled historical examples for the offline UI, not evaluation data.
Selection intentionally spans modeled cost states, not success outcomes."""
import json,argparse
from pathlib import Path
import numpy as np
HERE=Path(__file__).resolve().parent
def main():
    p=argparse.ArgumentParser();p.add_argument("--replay",type=Path,default=Path(".data/phase7/replay/2026.npz"));p.add_argument("--out",type=Path,default=HERE/"results/demo-cases.json");a=p.parse_args()
    d=dict(np.load(a.replay,allow_pickle=False));g=0;s=int(np.flatnonzero(d["sites"]=="61477691")[0])
    # Require five full past weeks inside fold so demonstration price scores
    # are computed from actual complete historical closes, never present-day.
    eligible=np.flatnonzero(d["scope"][g,:,s]&np.isfinite(d["value"][0,g,:,s])&(np.arange(d["price"].shape[1])>=100))
    def at(t):return str(d["dates"][t].astype("datetime64[D]"))+"T23:59:00+10:00"
    cases=[];chosen=set()
    for name,target in [("Marginal wait",.6),("Falling quote",-2.0),("Hike-risk example",3.0)]:
        options=np.array([t for t in eligible if int(t) not in chosen]);t=int(options[np.argmin(np.abs(d["value"][0,g,options,s]-target))]);chosen.add(t)
        price=d["price"][g,:,s]
        case={"label":name,"now":at(t),"stationName":"Liberty Annerley","quote":{"stationId":"61477691","grade":"E10","observationAt":at(t),
              "pumpCpl":float(round(float(price[t]),1)),"consistentlyCheap":True,"modelSupported":True,
              "waitCostCpl":[round(float(x),5) for x in d["value"][:,g,t,s]],"phase4BuyNow":[bool(x==0) for x in d["teacher_days"][1:,g,t,s]]},
              "patterns":{}}
        for label,interval in [("Frequent",4),("Weekly",7),("Fortnightly",14)]:
            stamps=[];bench={}
            for idx,day in enumerate(sorted(t-(interval-1)-interval*np.arange(6))):
                day=int(day)
                if day<2:continue
                fill={"id":f"{label}-{idx}","vehicleId":"demo","stationId":"61477691","grade":"E10","at":at(day)}
                stamps.append(fill)
                path=price[day-2:day+3]
                if day+2<=t and len(path)==5 and np.isfinite(path).all():
                    # Simulated stamp, actual historical same-station daily prices
                    fill["pumpCpl"]=float(price[day])
                    bench[fill["id"]]={"stationId":"61477691","grade":"E10","decisionAt":at(day-2),"deadlineAt":at(day+2),
                         "minObservedPumpCpl":float(path.min()),"actualComparablePumpCpl":float(price[day]),"fullCoverage":True,"clockMatched":True}
            case["patterns"][label]={"fills":stamps,"benchmarks":bench}
        cases.append(case)
    a.out.write_text(json.dumps({"description":"Illustrative historical price snapshots + synthetic visits, not live","cases":cases},indent=2,allow_nan=False)+"\n")
if __name__=="__main__":main()
