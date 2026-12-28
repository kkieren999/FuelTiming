"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Trash2, WalletCards, X } from "lucide-react";
import type { Board } from "../lib/board";
import { FUEL_CARD_KEY, VEHICLE, SAMPLE_VEHICLE, brisbaneDate, exampleCard, loadFuelCard, frozenForecast, visitTimestamp, fuelCardMonths } from "../lib/dashboard-personal";
import { deleteFill, recordFill, type Confirmation, type Fill, type TimingBenchmark } from "../lib/fuel-card";
import { personalScore, recommend, type Session } from "../lib/personal-timing";
import { fuelShort, type Fuel } from "../lib/fuels";
import { MonthlyFuelStamps } from "./fuel-stamps";
import "./personal-fuel.css";

type Example = {fills:Fill[];benchmarks:Record<string,TimingBenchmark>};
type Context = {stationId:string;grade:Fuel;value:Confirmation};

export function usePersonalFuel(board:Board|null, grade:Fuel) {
  const [actual,setActual]=useState<Fill[]>([]);
  const [sample,setSample]=useState<Example|null>(null);
  const [loaded,setLoaded]=useState(false);
  const [storageFailed,setStorageFailed]=useState(false);
  const [confirmation,setConfirmation]=useState<Context|null>(null);
  const [session,setSession]=useState<Session|null>(null);
  const [clock,setClock]=useState(()=>Date.now());
  const now=new Date(clock).toISOString();
  const stationId=board?.selected?.id??"";
  const vehicleId=sample?SAMPLE_VEHICLE:VEHICLE;
  const fills=sample?.fills??actual;
  useEffect(()=>{
    try{setActual(loadFuelCard(localStorage.getItem(FUEL_CARD_KEY),new Date().toISOString()));}
    catch{setStorageFailed(true)}
    setLoaded(true);
    const tick=()=>setClock(Date.now());
    const id=window.setInterval(tick,30_000);
    document.addEventListener("visibilitychange",tick);
    window.addEventListener("pageshow",tick);
    return()=>{window.clearInterval(id);document.removeEventListener("visibilitychange",tick);window.removeEventListener("pageshow",tick)}
  },[]);
  useEffect(()=>{setClock(Date.now())},[board?.checkedAt]);
  const activeConfirmation=confirmation?.stationId===stationId&&confirmation.grade===grade&&confirmation.value.vehicleId===vehicleId?confirmation.value:null;
  const activeSession=session?.vehicleId===vehicleId&&session.stationId===stationId&&session.grade===grade?session:null;
  // A board change or stale feed cannot reuse another station's prediction.
  const quote=useMemo(()=>frozenForecast(board,clock),[board,clock]);
  const result=useMemo(()=>recommend({policy:"personal_soft_zero",fills,vehicleId,stationId,grade,now,
    confirmation:activeConfirmation,quote,session:activeSession}),[fills,vehicleId,stationId,grade,now,activeConfirmation,quote,activeSession]);
  useEffect(()=>{
    if(result.action==="WAIT"&&!activeSession&&result.session)setSession(result.session);
    else if(result.action==="WAIT"&&activeSession&&result.session&&result.session.deadlineAt<activeSession.deadlineAt)setSession(result.session);
  },[result.action,result.session,activeSession]);
  const card=useMemo(()=>personalScore(fills,vehicleId,now,sample?.benchmarks??{}),[fills,vehicleId,now,sample]);
  function invalidate(){setConfirmation(null);setSession(null);setClock(Date.now())}
  function persist(rows:Fill[]){
    setActual(rows);
    try{localStorage.setItem(FUEL_CARD_KEY,JSON.stringify(rows));setStorageFailed(false)}
    catch{setStorageFailed(true)}
  }
  function update(rows:Fill[]){
    if(sample)setSample({...sample,fills:rows});
    else persist(rows);
    invalidate();
  }
  function confirm(days:number){
    if(!stationId||!Number.isInteger(days)||days<0||days>5)return;
    const ms=Date.now();
    setClock(ms);
    setConfirmation({stationId,grade,value:{vehicleId,confirmedAt:new Date(ms).toISOString(),maxSafeWaitDays:days}});
  }
  function add(details:{date:string;litres?:number;paidCpl?:number;fullTank?:boolean;atStation:boolean}){
    if(!loaded)throw Error("Finish loading your fuel card first.");
    const ms=Date.now(),stamp=visitTimestamp(details.date,ms);
    const id=typeof crypto!=="undefined"&&typeof crypto.randomUUID==="function"?crypto.randomUUID():String(ms)+"-"+Math.random().toString(36).slice(2);
    const f:Fill={id,vehicleId,at:stamp,grade,stationId:details.atStation?board?.selected?.id:undefined,
      litres:details.litres,paidCpl:details.paidCpl,fullTank:details.fullTank};
    update(recordFill(fills,f,new Date(ms).toISOString()));
  }
  function remove(id:string){update(deleteFill(fills,id))}
  function useSample(){setSample(exampleCard(board,Date.now()));invalidate()}
  function endSample(){setSample(null);invalidate()}
  function clear(){update([])}
  return {result,card,loaded,storageFailed,quote,clock,fills,sample:!!sample,activeConfirmation,activeSession,confirm,add,remove,useSample,endSample,clear,invalidate};
}
export type PersonalFuel=ReturnType<typeof usePersonalFuel>;
const formatDay=(s:string)=>new Intl.DateTimeFormat("en-AU",{day:"numeric",month:"short",year:"numeric",timeZone:"Australia/Brisbane"}).format(new Date(s));
const dayCount=(v:number)=>v===1?"1 day":v+" days";
const routineLabel=(p:PersonalFuel)=>{
  const c=p.card.cadence;
  if(c.medianDays===null)return "Learning";
  if(c.consistency!=="regular")return "Variable";
  const r=p.result.routine?.median;
  if(r==null)return "Learning";
  return r<=0?"Around now":"In "+dayCount(Math.ceil(r));
};

export function RangeControl({personal}:{personal:PersonalFuel}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const [days,setDays]=useState("");
  const result=personal.result;
  const label=result.action==="CHECK RANGE"?"Set waiting limit":personal.activeConfirmation?"Update waiting limit":"Confirm waiting limit";
  const chosen=personal.activeConfirmation?.maxSafeWaitDays;
  const value=result.action==="CHECK RANGE"?(chosen===undefined?"Set time":"Reconfirm"):chosen===0?"Today":chosen===undefined?"Set time":dayCount(chosen);
  return <>
    <button className="ft-dial-range" aria-label={label} onClick={()=>{setDays(personal.activeConfirmation?String(personal.activeConfirmation.maxSafeWaitDays):"");dialog.current?.showModal()}}>
      <span>When do you need fuel?</span><span>{value}<ChevronDown size={16}/></span>
    </button>
    {chosen!==undefined && result.action!=="CHECK RANGE" && result.confirmedDays!==null && result.confirmedDays<chosen &&
      <small className="ft-range-note">{result.confirmedDays===0?"No full-day wait remains.":dayCount(result.confirmedDays)+" of safe waiting time remain."}</small>}
    <dialog ref={dialog} className="ft-person-dialog" onClick={e=>{if(e.target===e.currentTarget)dialog.current?.close()}}>
      <div className="ft-person-inner">
        <div className="ft-person-head"><h2>How long can you safely wait?</h2><button type="button" aria-label="Close" onClick={()=>dialog.current?.close()}><X size={21}/></button></div>
        <p>Check your actual fuel gauge and planned driving. Your routine is not a measure of fuel remaining.</p>
        <form onSubmit={e=>{e.preventDefault();if(days==="")return;personal.confirm(Number(days));dialog.current?.close()}}>
          <label className="ft-person-label">Maximum safe waiting time
            <span className="ft-person-select"><select required value={days} onChange={e=>setDays(e.target.value)}>
              <option value="">Choose a limit</option><option value="0">Today — I need fuel now</option><option value="1">24 hours</option>{[2,3,4,5].map(d=><option value={d} key={d}>{d} days</option>)}
            </select><ChevronDown size={17}/></span>
          </label>
          <button type="submit" className="ft-action ft-person-primary" disabled={days===""}>Confirm range</button>
        </form>
        <small>Test prices and frozen experimental forecasts. One simulated day passes every five minutes in the hosted demo. Never wait beyond a safe range.</small>
        {personal.activeConfirmation&&<button type="button" className="ft-person-text" onClick={()=>{personal.invalidate();dialog.current?.close()}}>Clear this timing check</button>}
      </div>
    </dialog>
  </>;
}

export function FuelCard({personal,board,grade}:{personal:PersonalFuel;board:Board|null;grade:Fuel}) {
  const dlg=useRef<HTMLDialogElement>(null),hist=useRef<HTMLDialogElement>(null);
  const [date,setDate]=useState(""),[litres,setLitres]=useState(""),[price,setPrice]=useState(""),[tank,setTank]=useState(""),[atStation,setAtStation]=useState(true),[error,setError]=useState(""),[notice,setNotice]=useState("");
  const {card}=personal;
  const c=card.cadence;
  // The month is derived from the real, periodically refreshed clock, not demo time.
  // All visits stay in the existing store and in the recommendation engine.
  const months=useMemo(()=>fuelCardMonths(personal.fills,personal.sample?SAMPLE_VEHICLE:VEHICLE,personal.clock),
    [personal.fills,personal.sample,personal.clock]);
  const count=months.current.fills.length;
  const title=personal.sample?"Sample Fuel Card":"My Fuel Card";
  function openLog(){
    setDate(brisbaneDate(Date.now()));setLitres("");setPrice("");setTank("");setAtStation(!!board?.selected);setError("");dlg.current?.showModal();
  }
  function clearAll(){
    if(window.confirm(personal.sample?"Clear the sample visits?":"Delete all fuel-up history stored on this device?")){
      personal.clear();setNotice("Fuel-up history cleared.");
    }
  }
  return <section className="ft-card ft-fuel-card" aria-label="My Fuel Card">
    <div className="ft-fuel-wallet">
      <div className="ft-fuel-top">
        <span><WalletCards size={19} aria-hidden="true"/>{title}</span>
        <span className="ft-fuel-month">{months.current.label}</span>
      </div>
      <div className="ft-fuel-overview">
        <div className="ft-fuel-monthly-count" aria-live="polite">
          <strong>{count}</strong><span>{count===1?"fuel-up":"fuel-ups"} this month</span>
        </div>
        {card.timingScore!==null&&<div className="ft-fuel-score"><strong>{card.timingScore}%</strong><small>{personal.sample?"Sample timing score":"Timing score"}</small></div>}
      </div>
      <MonthlyFuelStamps month={months.current} loaded={personal.loaded} sample={personal.sample} onAdd={openLog}/>
      <div className="ft-fuel-compact-footer">
        <small>{c.medianDays===null?"Learning your routine":c.consistency==="regular"?"Usual refill every "+Number(c.medianDays.toFixed(1))+" days":"Your refill intervals vary"}</small>
        <button type="button" onClick={()=>hist.current?.showModal()}>View history</button>
      </div>
      {personal.storageFailed&&<p className="ft-fuel-notice" role="status">Your browser blocked saving; entries are only in this session.</p>}
      {notice&&<p className="ft-fuel-notice" role="status">{notice}</p>}
    </div>
    <dialog ref={dlg} className="ft-person-dialog" onClick={e=>{if(e.target===e.currentTarget)dlg.current?.close()}}>
      <div className="ft-person-inner">
        <div className="ft-person-head"><h2>{personal.sample?"Log a sample fill":"Log a fuel-up"}</h2><button aria-label="Close" onClick={()=>dlg.current?.close()}><X size={21}/></button></div>
        <p>{personal.sample?"Fictional visits stay separate from your own card.":"Only log a genuine visit. No simulated pump price is copied to your purchase."}</p>
        <form onSubmit={e=>{
          e.preventDefault();try{personal.add({date,litres:litres===""?undefined:Number(litres),paidCpl:price===""?undefined:Number(price),fullTank:tank===""?undefined:tank==="full",atStation});dlg.current?.close();setNotice(date.slice(0,7)===brisbaneDate(Date.now()).slice(0,7)?"Fuel-up recorded. Confirm your range again before waiting.":"Fuel-up recorded in the month of your visit. View it in history. Confirm your range again before waiting.")}
          catch(err){setError(err instanceof Error?err.message:"Could not save this visit.")}
        }}>
          <label className="ft-person-label">Visit date<input type="date" required max={brisbaneDate(Date.now())} value={date} onChange={e=>setDate(e.target.value)}/></label>
          <label className="ft-person-label">Fuel type<strong>{fuelShort[grade]}</strong></label>
          {board?.selected&&<label className="ft-check"><input type="checkbox" checked={atStation} onChange={e=>setAtStation(e.target.checked)}/><span>At {board.selected.name}</span></label>}
          <div className="ft-person-grid">
            <label className="ft-person-label">Litres (optional)<input inputMode="decimal" type="number" min="0.1" max="1000" step="0.1" placeholder="45" value={litres} onChange={e=>setLitres(e.target.value)}/></label>
            <label className="ft-person-label">Paid ¢/L (optional)<input inputMode="decimal" type="number" min="0.1" max="1000" step="0.1" placeholder="169.9" value={price} onChange={e=>setPrice(e.target.value)}/></label>
          </div>
          <label className="ft-person-label">Fill type (optional)<span className="ft-person-select"><select value={tank} onChange={e=>setTank(e.target.value)}><option value="">Not specified</option><option value="full">Full tank</option><option value="partial">Partial fill</option></select><ChevronDown size={17}/></span></label>
          {error&&<p className="ft-fuel-error" role="alert">{error}</p>}
          <button className="ft-action ft-person-primary" type="submit"><Check size={18}/> Add stamp</button>
        </form>
      </div>
    </dialog>
    <dialog ref={hist} className="ft-person-dialog" onClick={e=>{if(e.target===e.currentTarget)hist.current?.close()}}>
      <div className="ft-person-inner">
        <div className="ft-person-head"><h2>{personal.sample?"Sample history":"Your fuel-up history"}</h2><button aria-label="Close" onClick={()=>hist.current?.close()}><X size={21}/></button></div>
        <p>{personal.sample?"Fictional visits and simulated timing outcomes.":"Your visits are stored on this device. Only the displayed stamps reset; your full history is kept."}</p>
        <div className="ft-fuel-history-summary">
          <strong>{card.stamps} {card.stamps===1?"fuel-up":"fuel-ups"} in total</strong>
          <small>{card.timingScore!==null?card.timingScore+"% timing score · "+card.nearBest+" of "+card.eligible+" comparable purchases within 2¢/L of best price":personal.sample?"Sample score needs complete simulated price windows.":"Timing score awaits verified price observations."}</small>
        </div>
        <div className="ft-fuel-stats ft-fuel-history-routine">
          <div><small>Last fuel-up</small><strong>{c.lastFillAt?formatDay(c.lastFillAt):"—"}</strong></div>
          <div><small>Likely next fill</small><strong>{routineLabel(personal)}</strong></div>
        </div>
        {c.medianDays===null&&<p>{Math.max(0,5-card.stamps)} more visits to learn your routine.</p>}
        {months.history.length===0&&<p>No fuel-ups recorded.</p>}
        <div className="ft-history-list">
          {months.history.map(month=><section key={month.key} className="ft-history-month">
            <h3>{month.label}<span>{month.fills.length} {month.fills.length===1?"stamp":"stamps"}</span></h3>
            {month.fills.map(f=><div className="ft-history-row" key={f.id}><div><strong>{formatDay(f.at)}</strong><small>{[f.grade,f.litres!==undefined?f.litres+" L":undefined,f.paidCpl!==undefined?f.paidCpl.toFixed(1)+"¢/L":undefined,f.fullTank===true?"Full":f.fullTank===false?"Partial":undefined].filter(Boolean).join(" · ")||"Stamp"}</small></div><button aria-label={"Delete fuel-up "+formatDay(f.at)} onClick={()=>personal.remove(f.id)}><Trash2 size={17}/></button></div>)}
          </section>)}
        </div>
        <div className="ft-fuel-actions">
          {personal.sample
            ?<button type="button" onClick={()=>{personal.endSample();setNotice("Returned to your own card.");hist.current?.close()}}>Exit sample</button>
            :<button type="button" onClick={()=>{personal.useSample();setNotice("Sample history only. Your real card is unchanged.");hist.current?.close()}}>Try sample routine</button>}
          {personal.fills.length>0&&<button type="button" className="ft-person-text ft-fuel-error" onClick={clearAll}>Clear all history</button>}
        </div>
      </div>
    </dialog>
  </section>;
}
