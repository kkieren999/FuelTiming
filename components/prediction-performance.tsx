import { useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import { performancePath } from "../lib/public-deployment";
import type { Fuel } from "../lib/fuels";
import "./prediction-performance.css";

type Action={cases:number;wins:number;netCpl:number|null};
type Metrics={cases:number;brier:number|null;mae:number|null;fill:Action;wait:Action;watch:number;netCpl:number|null};
type Period={days:number;scoredDays:number;pairedDays:number;through:string|null;incomplete:number;original:Metrics;adaptive:Metrics;pairedOriginal:Metrics;pairedAdaptive:Metrics};
type Grade="E10"|"U91";
type GradeReport={panelSize:number;pendingDays:number;pendingCases:number;latestOrigin:string|null;trainingThrough:string|null;trainingMode:string;periods:Record<30|90,Period>};
type Report={state:"ready";asOf:string;grades:Record<Grade,GradeReport>};
const date=(d:string|null)=>d?new Intl.DateTimeFormat("en-AU",{dateStyle:"medium",timeZone:"UTC"}).format(new Date(d+"T00:00:00Z")):"Not yet";
const number=(v:number|null,dp:number)=>v===null?"—":v.toFixed(dp);
const cpl=(v:number|null)=>v===null?"—":(v>0?"+":"")+v.toFixed(1)+"¢/L";
const hit=(a:Action)=>a.cases?Math.round(a.wins/a.cases*100)+"% ("+a.wins+"/"+a.cases+")":"—";
const modelRows=(m:Metrics)=>[number(m.brier,3),m.mae===null?"—":number(m.mae,1)+"¢/L",hit(m.fill),hit(m.wait),cpl(m.fill.netCpl),cpl(m.wait.netCpl),cpl(m.netCpl)];

export function PredictionPerformance({grade}:{grade:Fuel}){
 const [selected,setSelected]=useState<Grade>(grade==="U91"?"U91":"E10");
 const [period,setPeriod]=useState<30|90>(30);
 const [report,setReport]=useState<Report|null>(null),[failed,setFailed]=useState(false),[attempt,setAttempt]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();
  setFailed(false);
  fetch(performancePath(),{signal:controller.signal,cache:"no-store"})
   .then(r=>{if(!r.ok)throw Error("Performance unavailable");return r.json()})
   .then(data=>{if(data.state!=="ready"||!data.grades?.E10||!data.grades?.U91)throw Error("Invalid report");if(!controller.signal.aborted)setReport(data)})
   .catch(()=>{if(!controller.signal.aborted)setFailed(true)});
  return ()=>controller.abort();
 },[attempt]);
 const g=report?.grades[selected],p=g?.periods[period],paired=!!p?.pairedOriginal.cases;
 const original=paired?p!.pairedOriginal:p?.original,adaptive=paired?p!.pairedAdaptive:p?.adaptive;
 const rows=["Probability error (Brier) ↓","Mean price error ↓","Fill up: better price","Wait: better price","Fill up: avg benefit","Wait: avg benefit","Avg decision benefit"];
 return <section className="ft-card ft-performance" aria-label="Prediction performance">
  <h2>Prediction performance</h2>
  <p>Brisbane · real daily-close outcomes, scored after five days.</p>
  <div className="ft-perf-filters">
   <div className="ft-perf-segment" role="group" aria-label="Performance fuel grade">{(["E10","U91"] as const).map(v=><button key={v} type="button" aria-pressed={selected===v} onClick={()=>setSelected(v)}>{v}</button>)}</div>
   <div className="ft-perf-segment" role="group" aria-label="Performance period">{([30,90] as const).map(v=><button key={v} type="button" aria-pressed={period===v} onClick={()=>setPeriod(v)}>{v}d</button>)}</div>
  </div>
  {failed?<div className="ft-perf-empty"><strong>Performance temporarily unavailable</strong><p>Live price forecasts are unaffected.</p><button type="button" className="ft-action" onClick={()=>setAttempt(n=>n+1)}>Retry</button></div>:
  !g||!p?<p role="status">Loading measured performance…</p>:<>
   <div className="ft-perf-stats">
    <div><span>Scored days</span><strong>{p.scoredDays}</strong></div>
    <div><span>Pending outcomes</span><strong>{g.pendingCases}</strong></div>
    <div><span>Training through</span><strong className="ft-perf-date">{date(g.trainingThrough)}</strong></div>
   </div>
   {(!original?.cases&&!adaptive?.cases)?<div className="ft-perf-empty"><strong>Collecting performance data</strong><p>Results appear after the first forecasts have five complete future daily closes. No simulated scores are included.</p></div>:<>
   <p className="ft-perf-sample">{paired?paired&&p.pairedOriginal.cases+" matched station-days · "+p.pairedDays+" origin dates":(p.adaptive.cases+" adaptive station-days; paired comparison unavailable")}{p.through?" · Outcomes through "+date(p.through):""}</p>
   <table className="ft-perf-table"><thead><tr><th scope="col">Metric</th><th scope="col">{paired?"Original":"Original*"}</th><th scope="col">Adaptive</th></tr></thead><tbody>
    {rows.map((r,i)=><tr key={r}><th scope="row">{r}</th><td>{original?modelRows(original)[i]:"—"}</td><td>{adaptive?modelRows(adaptive)[i]:"—"}</td></tr>)}
   </tbody></table>
   {paired&&p.adaptive.cases>p.pairedAdaptive.cases&&<p className="ft-perf-sample">Adaptive overall: {p.adaptive.cases} station-days, Brier {number(p.adaptive.brier,3)}, mean price error {number(p.adaptive.mae,1)}¢/L.</p>}
   {!paired&&<p className="ft-perf-sample">*Not directly comparable: models were not scored on matching cases.</p>}
   </>}
   <details className="ft-perf-details"><summary>How performance is measured <ChevronDown size={16} aria-hidden /></summary><p>Eight fixed historically selected stations per grade. Original and adaptive candidate forecasts are saved before the next five daily closes; stockouts and incomplete windows are excluded. Matched comparisons use only station-days scored for both models. Lower Brier and price error are better.</p><p>Fill up/Wait uses the five-close market verdict and compares the pump price at origin with the fifth close. Wins require a strictly better price; net benefit includes losses. Watch is excluded. These are hypothetical timing results, not personal fuel-ups or actual savings. The adaptive candidate can be scored before it is activated.</p><p>{p.incomplete} incomplete sample outcomes in this period. {g.trainingMode==="validated"?"Adaptive grade validation passed.":g.trainingMode==="held"?"Adaptive activation held by its separate validation gate.":"Adaptive model is collecting evidence."} The original historical model abstains when its archive becomes too old.</p></details>
  </>}
 </section>;
}
