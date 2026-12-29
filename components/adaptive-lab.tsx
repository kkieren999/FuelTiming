"use client";
import {useEffect,useState} from "react";
import {ShieldCheck} from "lucide-react";
import {ADAPTIVE_POLICIES,type AdaptivePolicy,adaptiveCycle,adaptiveEvidence} from "../lib/adaptive-cycle";
import {demoKey,initialPreferences,loadPreferences} from "../lib/demo-preferences";
import {frozenForecast} from "../lib/dashboard-personal";
import {recommend} from "../lib/personal-timing";
import {usePrices} from "./use-prices";

type M={n:number;waitAccuracy:number|null;costlyPct:number|null;fillAccuracy:number|null;fillRetention:number|null;waitRetention:number|null;riskWaitRetention:number|null;meanSavingCpl:number;nearBestPct:number|null;overrides:number;violations:number};
type Dataset={kind:"demo"|"stress"|"slow";stations:number;arrivals:number;excluded:number;analogueSupported:number;observations:number;groups:Record<string,Record<AdaptivePolicy,M>>};
type Report={version:string;promoted:boolean;datasets:Dataset[];protocol:{causalPrefix:boolean}};
const label:Record<AdaptivePolicy,string>={baseline:"Deployed model",risk:"Phase 13",pace:"Price momentum",analogue:"Similar past windows",combined:"Combined"};
const groupNames:Record<string,string>={all:"All supported stations",E10:"E10",U91:"U91",cheap:"Consistently cheap",other:"Other stations",fast:"Faster-cycle stress",slow:"Slower-cycle stress",halfSpeed:"Half-speed decline",plateau:"Plateau and restart"};
const pct=(v:number|null)=>v===null?"—":v.toFixed(2)+"%";
const format=(n:number)=>n.toLocaleString("en-AU");
const money=(n:number)=>new Intl.NumberFormat("en-AU",{style:"currency",currency:"AUD"}).format(n);
function StationPreview({policy}:{policy:AdaptivePolicy}){
 const [show,setShow]=useState(false),[pref,setPref]=useState(initialPreferences),[h,setH]=useState(3);
 useEffect(()=>{try{setPref(loadPreferences(localStorage.getItem(demoKey)))}catch{}},[]);
 const {body}=usePrices(show&&pref.primary?{station:pref.primary,grade:pref.grade,radius:5,sort:"price",q:""}:null,true);
 const board=body?.state==="ready"?body:null,now=Date.now(),q=frozenForecast(board,now);
 const rec=q?recommend({policy:"personal_soft_zero",fills:[],vehicleId:"lab",stationId:q.stationId,grade:q.grade,now:new Date(now).toISOString(),confirmation:{vehicleId:"lab",confirmedAt:new Date(now).toISOString(),maxSafeWaitDays:h},quote:q}):null;
 const ctx=q&&board?.history&&rec?{forecast:board.phase6,stationId:q.stationId,grade:q.grade,day:q.simulationDay!,tenths:Math.round(q.pumpCpl*10),history:board.history.station,horizon:rec.horizon??0,litres:pref.litres,minimumDollars:1}:null;
 const e=ctx?adaptiveEvidence(ctx.history,ctx.horizon):null,r=ctx&&rec?adaptiveCycle(rec.action,policy,ctx,e??undefined):null;
 return <div className="vl-risk-preview"><div className="vl-actions"><button aria-expanded={show} onClick={()=>setShow(s=>!s)}>{show?"Hide station test":"Test my selected station"}</button></div>
 {show&&<><p className="vl-muted">Test only: {pref.litres} L, $1 worthwhile saving, hypothetical range. No actual range confirmation or settings changes.</p>
 <label className="vl-audit-filter">Test waiting limit<select value={h} onChange={e=>setH(+e.target.value)}>{[1,2,3,4,5].map(n=><option key={n} value={n}>{n} {n===1?"day":"days"}</option>)}</select></label>
 {r&&rec&&board?.selected?<><p>{board.selected.name} · {pref.grade}</p><div className="vl-metric-grid"><div><small>Deployed model</small><strong>{rec.action}</strong></div><div><small>Challenger</small><strong>{r.action}</strong></div><div><small>Past 6 days' net decline</small><strong>{e?.feature?e.feature.drop7.toFixed(1)+"¢/L":"—"}</strong></div><div><small>Similar mature price windows</small><strong>{e?.analogue?e.analogue.separated:"—"}</strong><span>{e?.analogue?pct(100*e.analogue.saveRate)+" had >2¢/L opportunity":"Insufficient comparable windows"}</span></div></div><p className="vl-muted">{r.reason}. Past window results are not calibrated odds or guaranteed savings.</p></>:<p className="vl-muted">{!pref.primary?"Choose a favourite station in the dashboard first.":"No fresh supported Brisbane E10/U91 quote yet."}</p>}</>}
 </div>
}
export default function AdaptiveLab(){
 const [report,setReport]=useState<Report|null>(null),[err,setErr]=useState(false),[kind,setKind]=useState<Dataset["kind"]>("slow"),[group,setGroup]=useState("all"),[policy,setPolicy]=useState<AdaptivePolicy>("combined");
 useEffect(()=>{fetch("/api/validation/adaptive-report",{cache:"no-store"}).then(r=>{if(!r.ok)throw Error();return r.json()}).then(setReport).catch(()=>setErr(true))},[]);
 const d=report?.datasets.find(x=>x.kind===kind),slice=d?.groups[group]??d?.groups.all,m=slice?.[policy],b=slice?.risk;
 return <section className="vl-card">
 <div className="vl-heading"><h2>Phase 14 · Adaptive cycle timing</h2><span className="vl-chip">Shadow only</span></div>
 <p className="vl-muted">Compare local momentum and completed similar price windows to judge if a slow decline is worth waiting through.</p>
 {d&&slice&&m&&b?<><div className="vl-filters"><label>Replay<select value={kind} onChange={e=>{setKind(e.target.value as Dataset["kind"]);setGroup("all")}}><option value="slow">New prolonged-cycle stress</option><option value="stress">Phase 13 stress</option><option value="demo">Original replay</option></select></label><label>Station group<select value={group} onChange={e=>setGroup(e.target.value)}>{Object.keys(d.groups).map(k=><option key={k} value={k}>{groupNames[k]??k.replace("horizon:","Confirmed days: ")}</option>)}</select></label><label>Challenger<select value={policy} onChange={e=>setPolicy(e.target.value as AdaptivePolicy)}>{ADAPTIVE_POLICIES.map(p=><option key={p} value={p}>{label[p]}</option>)}</select></label></div>
 <div className="vl-metric-grid"><div><small>Correct Wait</small><strong>{pct(m.waitAccuracy)}</strong><span>Phase 13 {pct(b.waitAccuracy)}</span></div><div><small>Costly waits (10¢+)</small><strong>{pct(m.costlyPct)}</strong><span>Phase 13 {pct(b.costlyPct)}</span></div><div><small>Correct Fill</small><strong>{pct(m.fillAccuracy)}</strong><span>Phase 13 {pct(b.fillAccuracy)}</span></div><div><small>Mean saving / 45 L</small><strong>{money(m.meanSavingCpl*.45)}</strong><span>Phase 13 {money(b.meanSavingCpl*.45)}</span></div></div>
 <div className="vl-notice"><ShieldCheck size={18}/><span>{format(m.n)} paired scenarios · {pct(m.riskWaitRetention)} of Phase 13 correct Waits retained · {m.violations} deadline violations. Not promoted.</span></div>
 <details className="vl-details"><summary>Compare all approaches and targets</summary><div className="vl-table"><table><thead><tr><th>Policy</th><th>Wait</th><th>10¢+</th><th>Fill</th><th>$/45 L</th></tr></thead><tbody>{ADAPTIVE_POLICIES.map(p=>{const a=slice[p];return <tr key={p}><td>{label[p]}</td><td>{pct(a.waitAccuracy)}</td><td>{pct(a.costlyPct)}</td><td>{pct(a.fillAccuracy)}</td><td>{money(a.meanSavingCpl*.45)}</td></tr>})}</tbody></table></div><p>Goals: ≥75% correct Wait, &lt;1% costly waits, ≥90% correct Fill, ≥95% of prior correct Fill and Wait recommendations, ≥90% of positive Phase 13 savings. Correct Wait means a later close more than 2¢/L cheaper. Correct Fill means arrival within 2¢/L of the window low. Costly wait = pay ≥10¢/L above arrival.</p><p>Analogue support: {format(d.analogueSupported)} / {format(d.observations)} station-grade-close-horizon slots had enough separated comparable past windows. Future closes must have matured strictly before the current decision. The original frozen model is unchanged; prefix parity {report?.protocol.causalPrefix?"passed":"not verified"}. Synthetic, overlapping windows, not independent historical accuracy. Current recurring discounts are not assumed to expire; this comparison is pump-price only.</p></details>
 </>:<p className="vl-muted">{err?"Adaptive report unavailable. Refresh to retry.":"Loading adaptive-cycle comparison…"}</p>}
 <StationPreview policy={policy}/>
 </section>
}
