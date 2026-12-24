from pathlib import Path
import argparse,json,gzip,hashlib
HERE=Path(__file__).resolve().parent
def main():
    ap=argparse.ArgumentParser();ap.add_argument("--input",type=Path,default=Path(".data/phase7/backtest.json"));a=ap.parse_args()
    raw=a.input.read_bytes();data=json.loads(raw)
    out=HERE/"results";out.mkdir(exist_ok=True)
    (out/"full-backtest.json.gz").write_bytes(gzip.compress(raw,mtime=0))
    best=data["best_personal_dev"];selected=data["selected_dev"]
    comparison=tuple(dict.fromkeys(("phase6",selected,best,"uniform_cautious_0","phase6_hard_routine","buy_now")))
    def keep(row):
        return {"coverage":row["coverage"],"objectives":row["objectives"],"price_only_objectives":row["price_only_objectives"],
              "all":{k:row["all"][k] for k in comparison},"cadence_quality":row["cadence_quality"],
              "cadence_by_profile":row["cadence_by_profile"],"personal_changed_decisions":row["personal_changed_decisions"],
              "paired":row["paired"],"by_horizon":{h:{k:m[k] for k in comparison if k in m} for h,m in row["by_horizon"].items()}}
    result={"selected_dev":selected,"best_personal_dev":best,"folds":{k:keep(v) for k,v in data["folds"].items()},
            "liberty_annerley":keep(data["liberty_annerley"]),"cold_start_2026":keep(data["cold_start_2026"])}
    (out/"summary.json").write_text(json.dumps(result,indent=2,allow_nan=False)+"\n")
    (out/"selected-policy.json").write_text(json.dumps({"status":"research only; no live promotion","overall_development_winner":selected,
         "personal_development_winner":best,"preview_uses":best,"phase6_baseline":"phase6",
         "post_hoc_cold_start":"Same synthetic episodes, pre-period stamps withheld. Diagnostic only."},indent=2)+"\n")
    files=["protocol.json","replay.py","simulate.py","personalized.ts","results/full-backtest.json.gz","results/selected-policy.json"]
    h=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
    (out/"research-lock.json").write_text(json.dumps({"parent":"883de59bc60b4b1038db00f3ae831e3029b8de4c","code_and_results_sha256":{k:h(HERE/k) for k in files},
        "phase6_immutable_summary_sha256":h(HERE.parent/"phase6/results/full-backtest.json.gz"),"seed":data["protocol"]["seed"],
        "validated_on_new_drivers":False,"validated_on_new_official_prices":False},indent=2)+"\n")
if __name__=="__main__":main()
