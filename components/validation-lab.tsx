"use client";
import { useEffect, useState } from "react";
import { Activity, ArrowLeft, CheckCircle2, CircleAlert, Clock3, Database, Play, RefreshCw, ShieldCheck, FlaskConical } from "lucide-react";
import { STRATEGIES, STRATEGY_LABEL, type ShadowStatus, type ValidationReport } from "../lib/validation-types";
import RiskLab from "./risk-lab";
import AdaptiveLab from "./adaptive-lab";
import "./validation-lab.css";

const fmt=(n:number)=>n.toLocaleString("en-AU");
const pct=(a:number,b:number)=>b?((100*a/b).toFixed(1)+"%"):"—";
const aud=(n:number)=>new Intl.NumberFormat("en-AU",{style:"currency",currency:"AUD"}).format(n);
const date=(ms:number)=>new Intl.DateTimeFormat("en-AU",{timeZone:"Australia/Brisbane",dateStyle:"medium",timeStyle:"short"}).format(ms);
const FILTERS=[["overall","All scenarios"],["grade","Fuel type"],["horizon","Waiting limit"],["cohort","Station cohort"],["profile","Driver routine"],["movement","Recent movement"],["station","Individual station"]] as const;
type Filter=typeof FILTERS[number][0];

function Compare({report}:{report:ValidationReport}){
  const [filter,setFilter]=useState<Filter>("overall"),[key,setKey]=useState("all"),[litres,setLitres]=useState(45);
  const options=report.slices.filter(s=>filter==="overall"?s.key==="all":s.key.startsWith(filter+":")).sort((a,b)=>filter==="station"?a.label.localeCompare(b.label):a.key.localeCompare(b.key));
  const slice=options.find(s=>s.key===key)??options[0]??report.slices[0];
  const m=slice.metrics.fueltiming,b=slice.metrics.regular,nearby=slice.metrics.bargain,hybrid=slice.metrics.hybrid,a=slice.audit;
  const saving=(b.price-m.price)*litres/100,combo=(nearby.price-hybrid.price)*litres/100;
  const change=(f:Filter)=>{setFilter(f);setKey(f==="overall"?"all":"")};
  return <>
    <section className="vl-card vl-hero">
      <div className="vl-eyebrow"><Activity size={16}/> Replay results</div>
      <h1>Does FuelTiming save money?</h1>
      <p>Compare six driver strategies using the exact deployed model and the same simulated waiting windows.</p>
      <div className="vl-hero-grid"><div><small>Same-station saving</small><strong>{saving>=0?aud(saving):aud(-saving)+" extra"}</strong><span>per {litres} L vs fill when low</span></div><div><small>Near-best price</small><strong>{m.nearBest===null?"—":m.nearBest.toFixed(1)+"%"}</strong><span>within 2¢/L of window low</span></div></div>
      <div className="vl-hero-footer">{fmt(slice.n)} paired scenarios · simulated closes {report.scope.firstDay}–{report.scope.lastDay}</div>
    </section>
    <section className="vl-card">
      <div className="vl-heading"><h2>Strategy comparison</h2><span className="vl-chip">Simulated</span></div>
      <div className="vl-filters"><label>Breakdown<select value={filter} onChange={e=>change(e.target.value as Filter)}>{FILTERS.map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
      {filter!=="overall"&&<label>Selection<select value={slice.key} onChange={e=>setKey(e.target.value)}>{options.map(s=><option value={s.key} key={s.key}>{s.label}</option>)}</select></label>}
      <label>Fill size<select value={litres} onChange={e=>setLitres(+e.target.value)}>{[25,35,45,55,65,80].map(v=><option key={v} value={v}>{v} L</option>)}</select></label></div>
      <p className="vl-muted">{slice.label} · mean pump price, lower is better</p>
      <div className="vl-strategies">{STRATEGIES.map(k=>{
        const row=slice.metrics[k],barMax=Math.max(...STRATEGIES.map(s=>slice.metrics[s].price))+1;
        return <div className="vl-strategy" key={k} data-model={k==="fueltiming"||k==="hybrid"}>
          <div className="vl-strategy-title"><strong>{STRATEGY_LABEL[k]}</strong><b>{row.price.toFixed(1)}¢/L</b></div>
          <div className="vl-bar"><div style={{width:100*row.price/barMax+"%"}}/></div>
          <div className="vl-strategy-detail"><span>{row.nearBest===null?"—":row.nearBest.toFixed(1)+"%"} near own station low</span><span>{aud(row.price*litres/100)} / fill</span></div>
          {row.coverage<row.n&&<small className="vl-muted">Complete price windows: {fmt(row.coverage)} / {fmt(row.n)}</small>}
        </div>
      })}</div>
      <div className="vl-insight"><FlaskConical size={20}/><div><strong>Combining location and timing</strong><p>{combo>=0?aud(combo)+" lower":aud(-combo)+" higher"} per {litres} L than buying at the cheapest nearby station immediately. Experimental only; not your deployed buying rule.</p></div></div>
      <details className="vl-details"><summary>Compare risk and methodology</summary>
        <div className="vl-table"><table><thead><tr><th>Strategy</th><th>10¢+ above arrival</th><th>Mean wait</th><th>Regret</th></tr></thead><tbody>{STRATEGIES.map(k=>{const v=slice.metrics[k];return <tr key={k}><td>{STRATEGY_LABEL[k]}</td><td>{v.costly.toFixed(2)}%</td><td>{v.wait.toFixed(1)}d</td><td>{v.regret===null?"—":v.regret.toFixed(2)+"¢"}</td></tr>})}</tbody></table></div>
        <p>All scenarios share the preferred station, arrival and 1–5 day confirmed limit. Regular drivers buy immediately; bargain drivers choose the day's cheapest reporting seller within 5 km (straight-line distance). Monday/Tuesday averages all seven weekday alignments; the price watcher buys within 2¢ of the trailing seven-close minimum or at the deadline. FuelTiming runs the deployed decision/session logic at the preferred station. The experimental hybrid chooses the cheapest nearby station first; if its quote is unavailable, it buys at the preferred station. No discounts or detour costs.</p>
        <p>Near-best and regret use the chosen station's own complete purchase-window minimum (not a forecast). Bargain/experimental results therefore also include a location advantage. Costly wait compares with the price at the strategy’s chosen station on arrival. A complete five-day preferred-station path is required for all horizons; stocks and missing model outputs may be excluded. Scenarios overlap, not independent drivers. Results are synthetic, not estimated live savings or historical validation.</p>
      </details>
    </section>
    <section className="vl-card">
      <div className="vl-heading"><h2>Prediction accountability</h2><span className="vl-chip">Fixed model</span></div>
      <div className="vl-metric-grid">
        <div><small>Fill alerts correct</small><strong>{pct(a.correctFills,a.fills)}</strong><span>{fmt(a.correctFills)} / {fmt(a.fills)} near best</span></div>
        <div><small>Wait opportunities</small><strong>{pct(a.correctWaits,a.waits)}</strong><span>{fmt(a.correctWaits)} / {fmt(a.waits)} could save &gt;2¢</span></div>
        <div><small>Correct fills retained</small><strong>{pct(a.retainedCorrect,a.baselineCorrect)}</strong><span>{fmt(a.retainedCorrect)} / {fmt(a.baselineCorrect)} no-history baseline</span></div>
        <div><small>Deadline violations</small><strong>{fmt(a.deadlineViolations)}</strong><span>{fmt(a.abstained)} non-decisions</span></div>
      </div>
      <p className="vl-muted">Correct Fill = arrival within 2¢/L of the window low. Correct Wait = later close more than 2¢/L cheaper. Actually captured savings on {pct(a.realizedWaits,a.waits)} of initial Wait cases. Retention compares against the same model without a routine, not the earlier seven-day alert algorithm.</p>
    </section>
    <section className="vl-card vl-scope"><h2>Coverage</h2><div><b>{fmt(report.scope.stations)}</b> Brisbane stations <b>{fmt(report.scope.arrivals)}</b> station-grade arrivals <b>{fmt(report.scope.cheapArrivals)}</b> consistently cheap arrivals</div><p>E10 &amp; U91 only for prediction validation · {fmt(report.scope.excludedWindows)} incomplete five-day windows excluded · no retraining.</p></section>
  </>;
}

function Shadow({data,error,loading,onRun,onRefresh}:{data:ShadowStatus|null;error:string;loading:boolean;onRun:(n:number)=>void;onRefresh:()=>void}){
  const [grade,setGrade]=useState("all");
  return <section className="vl-card">
    <div className="vl-heading"><h2>Live API readiness</h2><span className="vl-chip">Shadow only</span></div>
    <p className="vl-muted">Isolated simulated intake through the existing Queensland API decoder. The live feed remains off.</p>
    {data&&<>
      <div className="vl-metric-grid"><div><small>Accepted closes</small><strong>{data.closes} / {data.lastDay-data.firstDay+1}</strong><span>persisted snapshots</span></div><div><small>Fuel coverage</small><strong>{data.grades} / 9</strong><span>{data.pairs} station-grade pairs</span></div><div><small>Station panel</small><strong>{data.stations}</strong><span>Queensland sample</span></div><div><small>Intake checks passed</small><strong>{data.checks.length?data.checks.filter(c=>c.passed).length+" / "+data.checks.length:"—"}</strong><span>{data.latestAt?date(data.latestAt):"Run the intake"}</span></div></div>
      <div className="vl-progress" aria-label={data.closes+" accepted simulated closes"}><div style={{width:100*data.closes/(data.lastDay-data.firstDay+1)+"%"}}/></div>
    </>}
    <div className="vl-actions"><button className="vl-primary" disabled={loading||!data||data.nextDay===null} onClick={()=>onRun(7)}><Play size={16}/>{loading?"Running…":"Replay next 7 closes"}</button><button disabled={loading||!data||data.nextDay===null} onClick={()=>onRun(1)}>Next close</button><button onClick={onRefresh} disabled={loading} aria-label="Refresh readiness"><RefreshCw size={17}/></button></div>
    {error&&<p role="alert" className="vl-error"><CircleAlert size={16}/>{error}</p>}
    {data?.nextDay===null&&<p className="vl-muted">Replay complete. The accepted history is retained.</p>}
    <div className="vl-notice"><ShieldCheck size={18}/><span>Accepted closes and issued predictions are saved in a separate database ledger. The existing hourly alert job also attempts one new close per hour. Shadow predictions never send notifications or change customer prices.</span></div>
    <h3>Intake fault tests</h3>
    {data?.checks.length?<ul className="vl-checks">{data.checks.map(c=><li key={c.name}><span className={c.passed?"vl-pass":"vl-fail"}>{c.passed?<CheckCircle2 size={18}/>:<CircleAlert size={18}/>}</span><div><strong>{c.name}</strong><small>{c.detail}</small></div></li>)}</ul>:<p className="vl-muted">Run a replay to exercise the duplicate, stale, future, missing, stock-out and outage fixtures.</p>}
    <h3>Prediction log</h3>
    <p className="vl-muted">Only saved future closes settle an issued 1-, 3- or 5-day market prediction. No user ranges or real purchases are used.</p>
    {data&&<><div className="vl-metric-grid"><div><small>Correct · settled</small><strong>{data.audit.correct}</strong></div><div><small>Incorrect · settled</small><strong>{data.audit.incorrect}</strong></div><div><small>Pending</small><strong>{data.audit.pending}</strong></div><div><small>Incomplete / abstained</small><strong>{data.audit.incomplete+data.audit.abstained}</strong></div></div>
    <label className="vl-audit-filter">Recent predictions<select value={grade} onChange={e=>setGrade(e.target.value)}><option value="all">All fuels</option><option value="E10">E10</option><option value="U91">U91</option></select></label>
    <div className="vl-log">{data.predictions.filter(p=>grade==="all"||p.grade===grade).map(p=><article key={[p.day,p.stationId,p.grade,p.horizon].join(":")}><div><strong>{p.stationName}</strong><small>Day {p.day} · {p.grade} · {p.horizon}d · {p.price.toFixed(1)}¢/L</small></div><div className="vl-log-right"><b>{p.action}</b><span data-outcome={p.outcome}>{p.outcome}{p.bestLaterCpl!==null?" · "+p.bestLaterCpl.toFixed(1)+"¢":""}</span></div></article>)}</div>
    {!data.predictions.length&&<p className="vl-muted">No issued predictions yet.</p>}</>}
    <details className="vl-details"><summary>What's left before live activation?</summary><p>Approved credentials and live provider contract testing; actual polling cadence and transaction-time rules; full statewide snapshot capacity and incremental history; independent live shadow calibration. No live forecast or notification should be enabled merely because the simulated fault suite passes.</p></details>
  </section>
}

export default function ValidationLab(){
  const [report,setReport]=useState<ValidationReport|null>(null),[shadow,setShadow]=useState<ShadowStatus|null>(null),[error,setError]=useState(""),[reportError,setReportError]=useState(""),[busy,setBusy]=useState(false);
  async function refresh(n=0){
    setBusy(true);setError("");
    try{const res=await fetch("/api/validation"+(n?"?count="+n:""),n?{method:"POST",headers:{"x-fueltiming-validation":"shadow"}}:{cache:"no-store"});
      const result=await res.json();if(!res.ok)throw Error(result.error??"Validation intake unavailable");setShadow(result);
    }catch(e){setError(e instanceof Error?e.message:"Unable to load validation intake.")}finally{setBusy(false)}
  }
  useEffect(()=>{fetch("/api/validation/report",{cache:"no-store"}).then(r=>{if(!r.ok)throw Error("Report unavailable");return r.json()}).then(setReport).catch(()=>setReportError("Replay report unavailable. Refresh to retry."));void refresh()},[]);
  return <div className="vl-app"><header className="vl-header"><a href="/prices?tab=dashboard"><ArrowLeft size={19}/> Dashboard</a><strong>FuelTiming <span>Lab</span></strong></header>
    <main className="vl-main"><div className="vl-intro"><span><FlaskConical size={18}/> INTERNAL VALIDATION</span><h1>Prediction lab</h1><p>Experimental replay and API checks. Not live prices or driving advice.</p></div>
    <AdaptiveLab/>
    <RiskLab/>
    {report?<Compare report={report}/>:<section className="vl-card">{reportError||"Loading replay results…"}</section>}
    <Shadow data={shadow} loading={busy} error={error} onRun={n=>void refresh(n)} onRefresh={()=>void refresh()}/>
    <footer className="vl-footer">FuelTiming · Phase 14 · Owner-private test environment</footer></main></div>
}
