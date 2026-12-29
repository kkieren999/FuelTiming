"use client";
import {useEffect,useState} from "react";
import {ShieldCheck,FlaskConical} from "lucide-react";
import {RISK_POLICIES,riskAdjusted,type RiskPolicy} from "../lib/risk-timing";
import {demoKey,initialPreferences,loadPreferences} from "../lib/demo-preferences";
import {frozenForecast,brisbaneDate} from "../lib/dashboard-personal";
import {quote,isSevenEleven} from "../lib/discounts";
import {recommend} from "../lib/personal-timing";
import {usePrices} from "./use-prices";

type Metrics={n:number;waitAccuracy:number|null;costlyPct:number|null;fillAccuracy:number|null;fillRetention:number|null;waitRetention:number|null;meanSavingCpl:number;nearBestPct:number|null;overrides:number;violations:number;wait:number;correctWait:number;realizedWaitPct:number|null};
type Dataset={kind:"demo"|"stress";arrivals:number;stations:number;excluded:number;groups:Record<string,Record<RiskPolicy,Metrics>>};
type Report={version:string;promoted:boolean;datasets:Dataset[];protocol:{stressPrefix:boolean}};
const LABEL:Record<RiskPolicy,string>={baseline:"Current model",hike:"Price-rise protection",value:"Minimum worthwhile saving",cheap:"Cheap-station protection",combined:"Combined guard"};
const GROUP:Record<string,string>={all:"All supported stations",E10:"E10",U91:"U91",cheap:"Consistently cheap stations",other:"Other stations",fast:"Faster-cycle stress",slow:"Slower-cycle stress",expiringLock:"Hypothetical expiring lock"};
const pct=(v:number|null)=>v===null?"—":v.toFixed(2)+"%";
const fmt=(n:number)=>n.toLocaleString("en-AU");
const money=(n:number)=>new Intl.NumberFormat("en-AU",{style:"currency",currency:"AUD"}).format(n);
function Preview({policy}:{policy:RiskPolicy}){
 const [pref,setPref]=useState(initialPreferences),[litres,setLitres]=useState(45),[minimum,setMinimum]=useState(1),[horizon,setHorizon]=useState(3),[expiring,setExpiring]=useState(false),[ready,setReady]=useState(false);
 useEffect(()=>{let p=initialPreferences;try{p=loadPreferences(localStorage.getItem(demoKey))}catch{}setPref(p);setLitres(p.litres);setReady(true)},[]);
 const {body}=usePrices(ready&&pref.primary?{station:pref.primary,grade:pref.grade,radius:5,sort:"price",q:""}:null,true);
 const board=body?.state==="ready"?body:null;
 const now=Date.now(),frozen=frozenForecast(board,now),site=board?.selected;
 const rec=frozen?recommend({policy:"personal_soft_zero",fills:[],vehicleId:"lab",stationId:frozen.stationId,grade:frozen.grade,now:new Date(now).toISOString(),confirmation:{vehicleId:"lab",confirmedAt:new Date(now).toISOString(),maxSafeWaitDays:horizon},quote:frozen}):null;
 const today=brisbaneDate(now),recurring=site&&site.tenths!==null?quote(site,pref.grade,site.tenths/10,litres,today,pref.enabled,null):null;
 const wallet=site&&site.tenths!==null?quote(site,pref.grade,site.tenths/10,litres,today,pref.enabled,pref.lock):null;
 const canLock=!!site&&isSevenEleven(site);
 const hypothetical=canLock&&expiring&&site?.tenths!==null?quote(site!,pref.grade,site!.tenths!/10,litres,today,pref.enabled,{grade:pref.grade,price:site!.tenths!/10-12,start:today}):null;
 const proposal=rec&&frozen&&board?.history?riskAdjusted(rec.action,policy,{forecast:board.phase6,stationId:frozen.stationId,grade:frozen.grade,day:frozen.simulationDay!,tenths:Math.round(frozen.pumpCpl*10),history:board.history.station,horizon:rec.horizon??0,litres,minimumDollars:minimum,expiringEdgeCpl:hypothetical&&recurring?recurring.price-hypothetical.price:0}):null;
 return <div className="vl-risk-preview">
 <h3>Try your own fill size</h3><p className="vl-muted">Test a hypothetical waiting limit at your saved station. These controls do not save settings, change recommendations or confirm your actual range.</p>
 <div className="vl-filters"><label>Fill size<select value={litres} onChange={e=>setLitres(+e.target.value)}>{[...new Set([25,35,45,55,65,80,pref.litres])].sort((a,b)=>a-b).map(n=><option key={n} value={n}>{n} L</option>)}</select></label>
 <label>Worth waiting for<select value={minimum} onChange={e=>setMinimum(+e.target.value)}>{[0,.5,1,2,3,5].map(n=><option key={n} value={n}>{money(n)}</option>)}</select></label>
 <label>Test limit<select value={horizon} onChange={e=>setHorizon(+e.target.value)}>{[1,2,3,4,5].map(n=><option key={n} value={n}>{n} {n===1?"day":"days"}</option>)}</select></label></div>
 {site&&<p className="vl-muted"><strong>{site.name}</strong> · {pref.grade} · {site.tenths===null?"No quote":(site.tenths/10).toFixed(1)+"¢/L simulated pump"}</p>}
 {wallet?.offer&&<p className="vl-muted">Wallet preview today: {wallet.price.toFixed(1)}¢/L · {wallet.offer}. No wallet expiry projected into the accelerated replay.</p>}
 {canLock&&<label className="vl-risk-check"><input type="checkbox" checked={expiring} onChange={e=>setExpiring(e.target.checked)}/> Test a fictional 12¢/L fuel lock expiring before the next close</label>}
 {proposal&&rec?<><div className="vl-metric-grid"><div><small>Current model</small><strong>{rec.action}</strong></div><div><small>Selected challenger</small><strong>{proposal.action}</strong></div></div><p className="vl-muted">{proposal.reason}.</p>
 {proposal.evidence&&<p className="vl-muted">Current price above the observed 60-close low: {proposal.evidence.headroomDollars===null?"insufficient history":money(proposal.evidence.headroomDollars)+" per fill"}. This is historical headroom, not guaranteed savings. {proposal.evidence.edgeDollars>0?"Fictional lock advantage: "+money(proposal.evidence.edgeDollars)+".":""}</p>}</>:<p className="vl-muted">{!pref.primary?"Set a favourite station on the dashboard first.":"No fresh matched Phase 6 quote for this selection yet. Brisbane E10 and U91 only."}</p>}
 </div>;
}
export default function RiskLab(){
 const [report,setReport]=useState<Report|null>(null),[err,setErr]=useState(false),[kind,setKind]=useState<"demo"|"stress">("stress"),[group,setGroup]=useState("all"),[policy,setPolicy]=useState<RiskPolicy>("combined");
 useEffect(()=>{fetch("/api/validation/risk-report",{cache:"no-store"}).then(r=>{if(!r.ok)throw Error();return r.json()}).then(setReport).catch(()=>setErr(true))},[]);
 const d=report?.datasets.find(x=>x.kind===kind),slice=d?.groups[group]??d?.groups.all,b=slice?.baseline,m=slice?.[policy];
 const gates=m&&b?[{label:"Correct Wait ≥75%",pass:m.waitAccuracy!==null&&m.waitAccuracy>=75},{label:"Costly waits <1%",pass:m.costlyPct!==null&&m.costlyPct<1},{label:"Correct Fill ≥90%",pass:m.fillAccuracy!==null&&m.fillAccuracy>=90},{label:"Retain ≥95% correct fills",pass:m.fillRetention!==null&&m.fillRetention>=95},{label:"Retain ≥90% mean savings",pass:b.meanSavingCpl>0&&m.meanSavingCpl>=b.meanSavingCpl*.9}]:[];
 return <section className="vl-card">
 <div className="vl-heading"><h2>Phase 13 · Risk-adjusted timing</h2><span className="vl-chip">Shadow only</span></div>
 <p className="vl-muted">Protect against waiting too long without giving up valuable price falls. The deployed recommendation and push alerts are unchanged.</p>
 {m&&b&&d?<><div className="vl-filters"><label>Replay<select value={kind} onChange={e=>{setKind(e.target.value as typeof kind);setGroup("all")}}><option value="stress">New synthetic stress</option><option value="demo">Original simulated replay</option></select></label>
 <label>Station group<select value={group} onChange={e=>setGroup(e.target.value)}>{Object.keys(d.groups).map(k=><option value={k} key={k}>{GROUP[k]??k.replace("horizon:","Confirmed days: ")}</option>)}</select></label>
 <label>Challenger<select value={policy} onChange={e=>setPolicy(e.target.value as RiskPolicy)}>{RISK_POLICIES.map(p=><option key={p} value={p}>{LABEL[p]}</option>)}</select></label></div>
 <div className="vl-metric-grid"><div><small>Correct Wait</small><strong>{pct(m.waitAccuracy)}</strong><span>Current {pct(b.waitAccuracy)} · {fmt(m.correctWait)} / {fmt(m.wait)}</span></div><div><small>Costly waits (10¢+)</small><strong>{pct(m.costlyPct)}</strong><span>Current {pct(b.costlyPct)}</span></div><div><small>Correct Fill</small><strong>{pct(m.fillAccuracy)}</strong><span>Current {pct(b.fillAccuracy)}</span></div><div><small>Average saving per 45 L</small><strong>{money(m.meanSavingCpl*.45)}</strong><span>Current {money(b.meanSavingCpl*.45)}</span></div></div>
 <div className="vl-notice"><ShieldCheck size={18}/><span>{gates.filter(g=>g.pass).length} / {gates.length} targets met for this selection · {fmt(m.n)} paired scenarios. {report?.promoted?"Promoted":"Not promoted"}. Synthetic evidence cannot establish live accuracy.</span></div>
 <div className="vl-risk-gates">{gates.map(g=><span key={g.label} data-pass={g.pass}>{g.pass?"✓":"–"} {g.label}</span>)}</div>
 <p className="vl-muted">Correct Fill retained: {pct(m.fillRetention)} · Correct Wait retained: {pct(m.waitRetention)} · Deadline violations: {m.violations} · {fmt(m.overrides)} waits stopped.</p>
 <details className="vl-details"><summary>Compare all challengers</summary><div className="vl-table"><table><thead><tr><th>Policy</th><th>Wait</th><th>10¢+</th><th>Fill</th><th>Saving / 45 L</th></tr></thead><tbody>{RISK_POLICIES.map(p=>{const a=slice![p];return <tr key={p}><td>{LABEL[p]}</td><td>{pct(a.waitAccuracy)}</td><td>{pct(a.costlyPct)}</td><td>{pct(a.fillAccuracy)}</td><td>{money(a.meanSavingCpl*.45)}</td></tr>})}</tbody></table></div><p>Correct Wait means a later close more than 2¢/L cheaper; correct Fill means arrival within 2¢/L of the window low. The paired outcome is the price actually paid. A 10¢/L premium is a costly wait. Retention measures original correct recommendations. The 45 L, $1 test threshold is separate from the alternate-station setting.</p><p>New stress changes cycle speed and adds staggered price pulses, using the exact frozen model without fitting; prefix-truncation parity {report?.protocol.stressPrefix?"passed":"not verified"}. These are overlapping synthetic windows, not independent drivers or unseen historical observations. Stock-outs and incomplete paths are excluded. The lock scenario assumes a fictional 12¢ lock advantage over pump today, 6¢ recurring Linkt alternative, no stacking, and expiry before the next daily close; it is not a live offer.</p></details>
 </>:<p className="vl-muted">{err?"Risk report unavailable. Refresh to retry.":"Loading paired risk replay…"}</p>}
 <Preview policy={policy}/>
 <div className="vl-notice"><FlaskConical size={18}/><span>Lab only. A new model cannot make driving-range decisions; confirm real fuel range and pump prices.</span></div>
 </section>;
}
