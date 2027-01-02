"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Check, CheckCircle2, ChevronDown, Circle, CarFront, Droplets, Fuel as FuelIcon, Gauge, Pencil, Trash2, WalletCards, X } from "lucide-react";
import type { Board } from "../lib/board";
import { FUEL_CARD_KEY, SAMPLE_VEHICLE, exampleCard, loadGarageFuelCard, loadSampleCard, currentForecast, fuelCardMonths } from "../lib/dashboard-personal";
import { deleteFill, recordFill, scorecard, type Confirmation, type Fill } from "../lib/fuel-card";
import { recommend, type Session } from "../lib/personal-timing";
import { fuelShort, type Fuel } from "../lib/fuels";
import { MonthlyFuelStamps } from "./fuel-stamps";
import { fuelUpContext, makeFuelUp, type FuelUpContext } from "../lib/fuel-up-entry";
import { SAMPLE_CARD_KEY, captureDemoEvidence, loadEvidence, fuelPerformance, fillPerformance, learnedRoutine, editReceipt } from "../lib/fuel-intelligence";
import { activeVehicle, displayVehicle, replaceVehicleFills, type Garage } from "../lib/vehicle-garage";
import { vehicleConsumption, vehicleSpend } from "../lib/vehicle-intelligence";
import "./personal-fuel.css";

type Example = ReturnType<typeof exampleCard>;
type Context = {stationId:string;grade:Fuel;value:Confirmation};

export function usePersonalFuel(board:Board|null, grade:Fuel, requestedStationId:string, garage:Garage,garageLoaded:boolean,onSelectVehicle:(id:string)=>void) {
  const [actual,setActual]=useState<Fill[]>([]);
  const [sample,setSample]=useState<Example|null>(null);
  const [cardLoaded,setLoaded]=useState(false);
  const loaded=cardLoaded&&garageLoaded;
  const [storageFailed,setStorageFailed]=useState(false);
  const [confirmation,setConfirmation]=useState<Context|null>(null);
  const [session,setSession]=useState<Session|null>(null);
  const [clock,setClock]=useState(()=>Date.now());
  const now=new Date(clock).toISOString();
  const stationId=requestedStationId;
  const selectedVehicle=activeVehicle(garage);
  const vehicle=sample?{...selectedVehicle,id:SAMPLE_VEHICLE,name:"Sample car",grade,tankLitres:55,manualConsumption:null}:selectedVehicle;
  const vehicleId=vehicle.id;
  const actualVehicleFills=useMemo(()=>actual.filter(f=>f.vehicleId===selectedVehicle.id),[actual,selectedVehicle.id]);
  const fills=sample?.fills??actualVehicleFills;
  const starter=sample?null:selectedVehicle.refillDays??null;
  useEffect(()=>{
    try{setActual(loadGarageFuelCard(localStorage.getItem(FUEL_CARD_KEY),new Date().toISOString()));}
    catch{setStorageFailed(true)}
    setLoaded(true);
    const tick=()=>setClock(Date.now());
    const id=window.setInterval(tick,30_000);
    document.addEventListener("visibilitychange",tick);
    window.addEventListener("pageshow",tick);
    const refreshFills=(e:StorageEvent)=>{if(e.key===FUEL_CARD_KEY){setActual(loadGarageFuelCard(e.newValue,new Date().toISOString()));setConfirmation(null);setSession(null);tick()}};
    window.addEventListener("storage",refreshFills);
    return()=>{window.clearInterval(id);document.removeEventListener("visibilitychange",tick);window.removeEventListener("pageshow",tick);window.removeEventListener("storage",refreshFills)}
  },[]);
  useEffect(()=>{setClock(Date.now())},[board?.checkedAt]);
  // A different selected station/fuel ends a timing check. A transient fetch
  // does not, so the original deadline survives refreshes and reconnects.
  useEffect(()=>{setConfirmation(null);setSession(null)},[stationId,grade,vehicleId]);
  useEffect(()=>{setSample(null);setConfirmation(null);setSession(null)},[garage.activeId]);
  const activeConfirmation=confirmation?.stationId===stationId&&confirmation.grade===grade&&confirmation.value.vehicleId===vehicleId?confirmation.value:null;
  const activeSession=session?.vehicleId===vehicleId&&session.stationId===stationId&&session.grade===grade?session:null;
  // A board change or stale feed cannot reuse another station's prediction.
  const quote=useMemo(()=>(board?.source==="qld"?(!sample&&grade===selectedVehicle.grade):sample||grade===selectedVehicle.grade)?currentForecast(board,clock):null,[board,clock,grade,selectedVehicle.grade,sample]);
  const result=useMemo(()=>recommend({policy:"personal_soft_zero",fills,vehicleId,stationId,grade,now,
    confirmation:activeConfirmation,quote,session:activeSession,starter}),[fills,vehicleId,stationId,grade,now,activeConfirmation,quote,activeSession,starter]);
  useEffect(()=>{
    if(result.session&&(result.action==="WAIT"||activeSession)&&
      JSON.stringify(result.session)!==JSON.stringify(activeSession))setSession(result.session);
  },[result.action,result.session,activeSession]);
  useEffect(()=>{
    // Re-evaluate at the exact scheduled review/confirmed limit, not just the
    // periodic refresh. No recommendation is renewed by a clock tick.
    const limits=[result.nextReviewAt,result.deadlineAt,activeConfirmation?
      new Date(Date.parse(activeConfirmation.confirmedAt)+86_400_000).toISOString():null]
      .filter((v):v is string=>v!==null).map(Date.parse).filter(t=>t>clock);
    if(!limits.length)return;
    const id=window.setTimeout(()=>setClock(Date.now()),Math.max(1,Math.min(...limits)-Date.now()));
    return()=>window.clearTimeout(id);
  },[result.nextReviewAt,result.deadlineAt,activeConfirmation,clock]);
  const card=useMemo(()=>scorecard(fills,vehicleId,now,starter),[fills,vehicleId,now,starter]);
  const learning=useMemo(()=>learnedRoutine(fills,vehicleId,now,starter),[fills,vehicleId,now,starter]);
  function invalidate(){setConfirmation(null);setSession(null);setClock(Date.now())}
  function persist(rows:Fill[]){
    setActual(rows);
    try{localStorage.setItem(FUEL_CARD_KEY,JSON.stringify(rows));setStorageFailed(false)}
    catch{setStorageFailed(true)}
  }
  function persistSample(next:Example){
    setSample(next);
    try{localStorage.setItem(SAMPLE_CARD_KEY,JSON.stringify({fills:next.fills,evidence:next.evidence}));setStorageFailed(false)}
    catch{setStorageFailed(true)}
  }
  function update(rows:Fill[]){
    if(sample)persistSample({...sample,fills:rows,evidence:loadEvidence(rows,sample.evidence)});
    else persist(replaceVehicleFills(actual,selectedVehicle.id,rows));
    invalidate();
  }
  function confirm(days:number){
    if(!stationId||board?.selected?.id!==stationId||(!sample&&grade!==selectedVehicle.grade)||!Number.isInteger(days)||days<0||days>5)return;
    const ms=Date.now();
    setClock(ms);
    setConfirmation({stationId,grade,value:{vehicleId,confirmedAt:new Date(ms).toISOString(),maxSafeWaitDays:days}});
  }
  function newVisit(){
    if(!loaded)throw Error("Finish loading your fuel card first.");
    const ms=Date.now();
    const id=typeof crypto!=="undefined"&&typeof crypto.randomUUID==="function"?crypto.randomUUID():String(ms)+"-"+Math.random().toString(36).slice(2);
    return {id,vehicleId,now:ms};
  }
  function addVisit(selected?:Board["selected"]){
    // A tap records the visit. Only a receipt can establish quantities, cost
    // and fill type. In particular a quick visit is never a full-tank reading.
    const {id,now}=newVisit();
    const at=new Date(now).toISOString();
    const matchingStation=selected && board?.grade===vehicle.grade && board.selected?.id===selected.id;
    update(recordFill(fills,{id,vehicleId,at,grade:vehicle.grade,stationId:matchingStation?selected.id:undefined},at));
    return id;
  }
  function add(details:{context:FuelUpContext;tank:"full"|"partial";litres:string;fullLitres?:string;price:string;odometer?:string;atStation:boolean;vehicleId?:string}){
    if(details.vehicleId!==undefined&&details.vehicleId!==vehicleId)throw Error("Vehicle changed. Reopen the fuel-up form.");
    const {id,now:ms}=newVisit();
    const f=makeFuelUp({...details, sample:!!sample,id,vehicleId,now:ms});
    const rows=recordFill(fills,f,new Date(ms).toISOString());
    if(sample){
      const current=captureDemoEvidence(board,details.context,f,ms);
      const evidence=loadEvidence(rows,sample.evidence);
      if(current)evidence[f.id]=current;
      persistSample({...sample,fills:rows,evidence});invalidate();
    }else update(rows);
  }
  function remove(id:string){update(deleteFill(fills,id))}
  function useSample(reset=false){
    const ms=Date.now();
    let saved:Example|null=null;
    if(!reset)try{saved=loadSampleCard(localStorage.getItem(SAMPLE_CARD_KEY),new Date(ms).toISOString())}catch{/* isolated fallback */}
    persistSample(saved??exampleCard(board,ms));invalidate();
  }
  function edit(id:string,litres:string,paid:string,odometer?:string,tank?:"full"|"partial"|"unknown"){update(editReceipt(fills,id,litres,paid,new Date().toISOString(),odometer,tank))}
  function endSample(){setSample(null);invalidate()}
  function clear(){update([])}
  return {result,card,learning,vehicle,vehicleId,garage,actualVehicleFills,onSelectVehicle,evidence:sample?.evidence??{},loaded,storageFailed,quote,clock,fills,sample:!!sample,activeConfirmation,activeSession,confirm,add,addVisit,remove,edit,useSample,endSample,clear,invalidate};
}
export type PersonalFuel=ReturnType<typeof usePersonalFuel>;
const formatDay=(s:string)=>new Intl.DateTimeFormat("en-AU",{day:"numeric",month:"short",year:"numeric",timeZone:"Australia/Brisbane"}).format(new Date(s));
const dayCount=(v:number)=>v===1?"1 day":v+" days";
const routineLabel=(p:PersonalFuel)=>{
  const c=p.card.cadence;
  if(c.medianDays===null)return "Learning";
  if(c.consistency!=="regular"&&!c.source)return "Variable";
  const r=p.result.routine?.median;
  if(r==null)return "Log a fuel-up";
  return r<=0?"Around now":"In "+dayCount(Math.ceil(r));
};

export function RangeControl({personal,live=false}:{personal:PersonalFuel;live?:boolean}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const [days,setDays]=useState("");
  const result=personal.result;
  const label=result.action==="CHECK RANGE"?"Set waiting limit":personal.activeConfirmation?"Update waiting limit":"Confirm waiting limit";
  const chosen=personal.activeConfirmation?.maxSafeWaitDays;
  const value=result.action==="CHECK RANGE"?(chosen===undefined?"Set time":"Reconfirm"):chosen===0?"Today":chosen===undefined?"Set time":dayCount(chosen);
  return <>
    <button className="ft-dial-range" aria-label={label} onClick={()=>{setDays(personal.activeConfirmation?String(personal.activeConfirmation.maxSafeWaitDays):"");dialog.current?.showModal()}}>
      <span><Gauge size={18} aria-hidden="true"/>{result.action==="CHECK RANGE"?"When do you need fuel?":"Confirmed waiting limit"}</span><span>{value}<ChevronDown size={16} aria-hidden="true"/></span>
    </button>
    {chosen!==undefined && chosen>0 && result.action!=="CHECK RANGE" && result.deadlineAt &&
      <small className="ft-range-note">{result.remainingMs===0?"Your waiting limit has arrived.":"Waiting limit: "+new Intl.DateTimeFormat("en-AU",{day:"numeric",month:"short",hour:"numeric",minute:"2-digit",timeZone:"Australia/Brisbane"}).format(new Date(result.deadlineAt))}</small>}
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
        <small>{live?"Provisional estimates use historical daily closes and current reported prices. Check your gauge, recheck the price, and never wait beyond a safe range.":"Test prices and frozen experimental forecasts. One simulated day passes every five minutes in the hosted demo. Never wait beyond a safe range."}</small>
        {personal.activeConfirmation&&<button type="button" className="ft-person-text" onClick={()=>{personal.invalidate();dialog.current?.close()}}>Clear this timing check</button>}
      </div>
    </dialog>
  </>;
}

const aud=(cents:number)=>new Intl.NumberFormat("en-AU",{style:"currency",currency:"AUD"}).format(Math.abs(cents)/100);
const comparisonLabel=(cents:number)=>cents>0?aud(cents)+" saved":cents<0?aud(cents)+" extra":"$0.00 difference";
export type FuelCardControls = {
  openLog:()=>void;
  openSelectedLog:()=>void;
  openEdit:(fill:Fill)=>void;
  openPerformance:()=>void;
  months:ReturnType<typeof fuelCardMonths>;
  monthly:ReturnType<typeof fuelPerformance>;
  notice:string;
};

export function FuelCard({personal,board,grade,favourite,usualLitres,onUseLitres,renderCard,passive}:{personal:PersonalFuel;board:Board|null;grade:Fuel;favourite?:string|null;usualLitres?:number;onUseLitres?:(n:number)=>void;renderCard?:(controls:FuelCardControls)=>ReactNode;passive?:boolean}) {
  const dlg=useRef<HTMLDialogElement>(null),hist=useRef<HTMLDialogElement>(null);
  const receipt=useRef<HTMLDialogElement>(null);
  const [editing,setEditing]=useState<Fill|null>(null),[editLitres,setEditLitres]=useState(""),[editPrice,setEditPrice]=useState(""),[editOdometer,setEditOdometer]=useState(""),[editTank,setEditTank]=useState<"full"|"partial"|"unknown">("unknown"),[editError,setEditError]=useState("");
  const [period,setPeriod]=useState<"month"|"all">("all");
  const [fullLitres,setFullLitres]=useState(""),[showFullLitres,setShowFullLitres]=useState(false);
  const [context,setContext]=useState<FuelUpContext|null>(null),[logVehicleId,setLogVehicleId]=useState("");
  const [odometer,setOdometer]=useState("");
  const [litres,setLitres]=useState(""),[price,setPrice]=useState(""),[tank,setTank]=useState<"full"|"partial">("full"),[atStation,setAtStation]=useState(true),[error,setError]=useState(""),[notice,setNotice]=useState("");
  const {card}=personal;
  const c=card.cadence;
  // The month is derived from the real, periodically refreshed clock, not demo time.
  // All visits stay in the existing store and in the recommendation engine.
  const months=useMemo(()=>fuelCardMonths(personal.fills,personal.vehicleId,personal.clock),
    [personal.fills,personal.vehicleId,personal.clock]);
  const count=months.current.fills.length;
  const vehicle=personal.vehicleId,now=new Date(personal.clock).toISOString();
  const monthly=fuelPerformance(months.current.fills,vehicle,now,personal.evidence);
  const all=fuelPerformance(personal.fills,vehicle,now,personal.evidence);
  const selected=period==="month"?monthly:all;
  const groups=period==="month"?(count?[months.current]:[]):months.history;
  const typical=personal.learning.typicalLitres;
  const efficiency=vehicleConsumption(personal.fills,personal.vehicle,personal.clock),spend=vehicleSpend(personal.fills,personal.vehicleId,personal.clock);
  const activeChoices=personal.garage.vehicles.filter(v=>!v.archived);
  const suggested=typical===null?null:Math.round(typical);
  function openEdit(f:Fill){
    setEditing(f);setEditLitres(f.litres?.toString()??"");setEditPrice(f.paidCpl?.toString()??"");setEditOdometer(f.odometerKm?.toString()??"");setEditTank(f.fullTank===true?"full":f.fullTank===false?"partial":"unknown");setEditError("");receipt.current?.showModal();
  }
  const title=personal.sample?"Sample Fuel Card":"My Fuel Card";
  function startLog(fuel:Fuel){
    const next=fuelUpContext(board,fuel,Date.now(),personal.sample);
    setContext(next);setLogVehicleId(personal.vehicleId);setOdometer("");setLitres("");setFullLitres("");setShowFullLitres(false);setPrice(next.suggestedPaidCpl?.toFixed(1)??"");setTank("full");setAtStation(!!next.stationId);setError("");dlg.current?.showModal();
  }
  function openLog(){startLog(personal.sample?grade:personal.vehicle.grade)}
  function clearAll(){
    if(window.confirm(personal.sample?"Clear the sample visits?":"Delete all fuel-up history for "+displayVehicle(personal.vehicle)+" on this device? Other vehicles are unchanged.")){
      personal.clear();setNotice("This vehicle’s fuel-up history cleared.");
    }
  }
  const openPerformance=()=>{setPeriod("all");hist.current?.showModal()};
  return <>
    {renderCard ? renderCard({openLog,openSelectedLog:()=>startLog(board?.grade??grade),openEdit,openPerformance,months,monthly,notice}) :
    <section className="ft-card ft-fuel-card" aria-label="My Fuel Card">
    <div className="ft-fuel-wallet">
      <div className="ft-fuel-top">
        <span><WalletCards size={19} aria-hidden="true"/>{title}</span>
        <span className="ft-fuel-month">{months.current.label}</span>
      </div>
      {!personal.sample&&<div className="ft-fuel-vehicle"><CarFront size={15}/>{activeChoices.length>1?<label><select aria-label="Active vehicle" value={personal.vehicleId} disabled={!personal.loaded} onChange={e=>{setNotice("");personal.onSelectVehicle(e.target.value)}}>{activeChoices.map(v=><option value={v.id} key={v.id}>{displayVehicle(v)}</option>)}</select><ChevronDown size={14}/></label>:<span>{displayVehicle(personal.vehicle)}</span>}</div>}
      <div className="ft-fuel-overview">
        <div className="ft-fuel-monthly-count" aria-live="polite">
          <strong>{count}</strong><span>{count===1?"fuel-up":"fuel-ups"} this month</span>
        </div>
        <button type="button" className="ft-fuel-score" onClick={()=>{setPeriod("month");hist.current?.showModal()}} aria-label="View timing score">
          <strong>{monthly.timingScore!==null?monthly.timingScore+"%":"—"}</strong><small>{personal.sample?"Sample score":"Timing score"}</small>
        </button>
      </div>
      <MonthlyFuelStamps month={months.current} loaded={personal.loaded} sample={personal.sample} onAdd={openLog}/>
      {(monthly.spendCents!==null||monthly.comparisonCents!==null)&&<div className="ft-wallet-performance">
        {monthly.spendCents!==null&&<span><small>{personal.sample?"Sample spend":"Recorded spend"}</small><b>{aud(monthly.spendCents)}</b></span>}
        {monthly.comparisonCents!==null&&<span><small>Compared with weekly avg.</small><b>{comparisonLabel(monthly.comparisonCents)}</b></span>}
      </div>}
      <div className="ft-fuel-compact-footer">
        <small>{c.medianDays===null?"Learning your routine":c.source?(c.lastFillAt?"Estimated next refill: "+routineLabel(personal).toLowerCase():"Starting routine: every "+Number(c.medianDays.toFixed(1))+" days"):c.consistency==="regular"?"Usual refill every "+Number(c.medianDays.toFixed(1))+" days":"Your refill intervals vary"}</small>
        <button type="button" onClick={()=>{setPeriod("all");hist.current?.showModal()}}>View history</button>
      </div>
      {personal.sample&&<button type="button" className="ft-sample-exit" onClick={()=>{personal.endSample();setNotice("")}}>Exit simulated history</button>}
      {personal.storageFailed&&<p className="ft-fuel-notice" role="status">Your browser blocked saving; entries are only in this session.</p>}
      {notice&&<p className="ft-fuel-notice" role="status">{notice}</p>}
    </div>
    </section>}
    <dialog ref={dlg} className="ft-person-dialog" onClick={e=>{if(e.target===e.currentTarget)dlg.current?.close()}}>
      <div className="ft-person-inner">
        <div className="ft-person-head"><h2>{personal.sample?"Log a sample fill":"Log a fuel-up"}</h2><button aria-label="Close" onClick={()=>dlg.current?.close()}><X size={21}/></button></div>
        {context && <form className="ft-log-form" onSubmit={e=>{
          e.preventDefault();
          try{personal.add({context,litres,fullLitres:showFullLitres?fullLitres:undefined,price,tank,atStation,odometer,vehicleId:logVehicleId});dlg.current?.close();setNotice(renderCard?"Fuel-up recorded.":"Fuel-up recorded. Confirm your range again before waiting.")}
          catch(err){setError(err instanceof Error?err.message:"Could not save this visit.")}
        }}>
          <div className="ft-log-station">
            <span className="ft-log-icon"><FuelIcon size={22}/></span>
            <div><strong>{atStation?context.stationName:"Other station"}</strong><small>{displayVehicle(personal.vehicle)} · {fuelShort[context.grade]}{atStation && context.stationId===favourite?" · Favourite station":""}</small></div>
            {context.stationId && <button type="button" onClick={()=>{
              const next=!atStation;setAtStation(next);setPrice(next?context.suggestedPaidCpl?.toFixed(1)??"":"");setError("");
            }}>{atStation?"Change":"Use selected"}</button>}
          </div>
          <div className="ft-log-price">
            <label className="ft-person-label">
              <span className="ft-log-price-label"><span>{atStation&&context.suggestedPaidCpl!==undefined?"Pump price (¢/L)":"Paid price (¢/L)"}</span>
                {atStation && context.suggestedPaidCpl!==undefined && <small>{context.source==="demo"?"Sample quote":"Auto-filled"}</small>}
                {atStation && context.source==="demo" && !personal.sample && context.quotedCpl!==undefined && <small>Demo {context.quotedCpl.toFixed(1)}¢/L</small>}</span>
              <input inputMode="decimal" type="number" min="0.1" max="1000" step="0.1" placeholder="Enter price (optional)" value={price} onChange={e=>setPrice(e.target.value)}/>
            </label>
            <small>{atStation&&context.source==="demo"&&!personal.sample
              ? "Simulated pump quote only. Enter what you actually paid, or leave blank."
              : atStation&&context.suggestedPaidCpl!==undefined
                ? "Edit if you paid a different price after discounts."
                : "Enter your receipt price if known."}</small>
          </div>
          <fieldset className="ft-log-fieldset">
            <legend>How much did you fill?</legend>
            <div className="ft-log-tiles">
              {([{id:"full",label:"Full tank",Icon:FuelIcon},{id:"partial",label:"Enter litres",Icon:Droplets}] as const).map(({id,label,Icon})=><button
                type="button" key={id} className="ft-log-tile" aria-pressed={tank===id} onClick={()=>{setTank(id);setError("")}}>
                <Icon size={30}/><strong>{label}</strong>{tank===id?<CheckCircle2 size={18}/>:<Circle size={18}/>}
              </button>)}
            </div>
          </fieldset>
          {tank==="partial" && <label className="ft-person-label">Litres purchased<input inputMode="decimal" type="number" required min="0.01" max="1000" step="0.01" placeholder="e.g. 32.5" value={litres} onChange={e=>setLitres(e.target.value)}/></label>}
          {tank==="full"&&(!showFullLitres
            ?<button type="button" className="ft-person-text ft-receipt-more" onClick={()=>setShowFullLitres(true)}>+ Add exact litres (optional)</button>
            :<label className="ft-person-label">Litres purchased (optional)<input inputMode="decimal" type="number" min="0.01" max="1000" step="0.01" placeholder="From your receipt" value={fullLitres} onChange={e=>setFullLitres(e.target.value)}/></label>)}
          <label className="ft-person-label">Odometer (km, optional)<input inputMode="numeric" type="number" min="0" max="9999999" step="1" placeholder="Current dashboard reading" value={odometer} onChange={e=>setOdometer(e.target.value)}/></label>
          <small>Record exact litres and odometer at full tanks to learn fuel consumption. Log any partial refuels too.</small>
          {error&&<p className="ft-fuel-error" role="alert">{error}</p>}
          {renderCard&&Number(price)>0&&Number(tank==="partial"?litres:fullLitres)>0&&
            <strong>Fill cost {aud(Math.round(Number(price)*Number(tank==="partial"?litres:fullLitres)))}</strong>}
          <button className="ft-action ft-person-primary" type="submit" disabled={tank==="partial"&&!(Number(litres)>0&&Number(litres)<=1000)}><Check size={18}/> {renderCard?"Save fuel-up":"Add stamp"}</button>
          {personal.sample && <small>Sample visit only. Your real fuel card is unchanged.</small>}
        </form>}
      </div>
    </dialog>
    <dialog ref={hist} className="ft-person-dialog" onClick={e=>{if(e.target===e.currentTarget)hist.current?.close()}}>
      <div className="ft-person-inner">
        <div className="ft-person-head"><h2>{personal.sample?"Sample performance":"Your fuel performance"}</h2><button aria-label="Close" onClick={()=>hist.current?.close()}><X size={21}/></button></div>
        <p>{personal.sample?"Simulated purchases and price comparisons. No actual savings.":displayVehicle(personal.vehicle)+" · Your fuel-ups are kept on this device, including previous months."}</p>
        <div className="ft-performance-period" role="group" aria-label="History period">
          <button type="button" aria-pressed={period==="month"} onClick={()=>setPeriod("month")}>This month</button>
          <button type="button" aria-pressed={period==="all"} onClick={()=>setPeriod("all")}>All time</button>
        </div>
        <div className="ft-performance-grid">
          {(!renderCard||personal.sample)&&<div className="ft-performance-score"><small>Fuel timing score</small><strong>{selected.timingScore===null?"—":selected.timingScore+"%"}</strong><span>{selected.scored?selected.nearBest+" of "+selected.scored+" scored near best":personal.sample?"No comparable prices":"Awaiting live history"}</span></div>}
          <div><small>Recorded spend</small><strong>{selected.spendCents===null?"—":aud(selected.spendCents)}</strong><span>{selected.spendRecords} of {selected.stamps} with price + litres</span></div>
          {(!renderCard||personal.sample)&&<div><small>{personal.sample?"Timing vs weekly avg.":"Timing savings"}</small><strong>{selected.comparisonCents===null?"—":comparisonLabel(selected.comparisonCents)}</strong><span>{personal.sample?selected.compared+" of "+selected.stamps+" comparable fills":"Awaiting live history"}</span></div>}
          <div><small>Recorded volume</small><strong>{selected.litres===null?"—":selected.litres.toLocaleString("en-AU")+" L"}</strong><span>{selected.litreRecords} of {selected.stamps} with litres</span></div>
        </div>
        {(!renderCard||personal.sample)&&<details className="ft-performance-help"><summary>How timing &amp; savings are measured</summary>
          <p>In the sample, a fill scores near best when its pump price is within 2¢/L of the lowest of seven observed daily closes, including the purchase day, at that same station and fuel type. Score is the percentage of comparable fills that meet this rule. It does not predict future prices or prove the cycle bottom.</p>
          <p>Timing savings compare that fill’s undiscounted pump price with the average of those same seven closes, multiplied by the recorded litres. Higher-priced fills count as extra spend. Discounts affect recorded spend, not timing savings. Missing price evidence or volume is excluded, never guessed. Simulated results are not real-world savings.</p>
        </details>}
        {!passive&&<div className="ft-intelligence">
          <h3>Your refill routine</h3>
          <div className="ft-intelligence-grid">
            <div><small>Usually refill</small><strong>{c.medianDays===null?"Learning":c.consistency==="regular"||c.source?"Every "+Number(c.medianDays.toFixed(1))+" days":"Varies"}</strong></div>
            <div><small>Estimated next fill</small><strong>{routineLabel(personal)}</strong></div>
            <div><small>Typical fill</small><strong>{typical===null?"Learning":typical+" L"}</strong></div>
            <div><small>Last fuel-up</small><strong>{c.lastFillAt?formatDay(c.lastFillAt):"—"}</strong></div>
          </div>
          <small className="ft-intelligence-note">{c.medianDays===null?Math.max(0,5-card.stamps)+" more visits to learn refill timing. ":c.source==="starting"?"Starting estimate from your Settings preference, not tank range. ":c.source==="blending"?"Learning from "+c.intervals+" of 4 refill intervals, not tank range. ":"Based on your recent visit intervals, not tank range. "}{typical===null?Math.max(0,3-personal.learning.volumeRecords)+" more measured fills to learn volume.":"Typical fill uses the median of "+personal.learning.volumeRecords+" measured fills."}</small>
          {!personal.sample&&usualLitres!==undefined&&<small className="ft-intelligence-note">Outlook estimates use {usualLitres} L.</small>}
          {!personal.sample&&suggested!==null&&suggested>=5&&suggested<=Math.min(100,personal.vehicle.tankLitres??100)&&onUseLitres&&usualLitres!==suggested&&<button type="button" className="ft-person-text" onClick={()=>onUseLitres(suggested)}>Use {suggested} L for future estimates</button>}
        </div>}
        <div className="ft-intelligence ft-efficiency"><h3>Vehicle intelligence</h3><div className="ft-intelligence-grid">
          <div><small>Fuel consumption</small><strong>{efficiency.rate===null?"Learning":efficiency.rate.toFixed(1)+" L/100km"}</strong><small>{efficiency.source==="logged"?efficiency.segments+" complete intervals":efficiency.source==="manual"?"Manual estimate":"2 complete intervals needed"}</small></div>
          <div><small>Full-tank distance estimate</small><strong>{efficiency.fullTankKm===null?"—":efficiency.fullTankKm+" km"}</strong></div>
          <div><small>Recorded weekly average</small><strong>{spend.week.averageCents===null?"—":aud(spend.week.averageCents)}</strong><small>Last 28 days · {spend.week.priced}/{spend.week.records} priced</small></div>
          <div><small>Recorded monthly average</small><strong>{spend.month.averageCents===null?"—":aud(spend.month.averageCents)}</strong><small>Last 3 complete months · {spend.month.priced}/{spend.month.records} priced</small></div>
        </div><small className="ft-intelligence-note">Logged costs only, not an estimate of missing receipts. Full-tank distance is indicative, not your remaining range. Learn from full-to-full intervals with every purchase recorded.</small></div>
        <h3 className="ft-fuel-history-title">{selected.stamps} {selected.stamps===1?"fuel-up":"fuel-ups"}</h3>
        {groups.length===0&&<p>No fuel-ups recorded for this period.</p>}
        <div className="ft-history-list">
          {groups.map(month=><section key={month.key} className="ft-history-month">
            <h3>{month.label}<span>{month.fills.length} {month.fills.length===1?"stamp":"stamps"}</span></h3>
            {month.fills.map(f=>{
              const row=fillPerformance(f,personal.evidence[f.id]);
              return <div className="ft-history-row" key={f.id}><div className="ft-history-detail">
                <strong>{formatDay(f.at)}{row.spendCents!==null&&<span className="ft-history-cost">{aud(row.spendCents)}</span>}</strong>
                <small>{[f.grade,f.litres!==undefined?f.litres+" L":undefined,f.paidCpl!==undefined?f.paidCpl.toFixed(1)+"¢/L":undefined,f.fullTank===true?"Full":f.fullTank===false?"Partial":undefined,f.odometerKm!==undefined?f.odometerKm.toLocaleString("en-AU")+" km":undefined].filter(Boolean).join(" · ")||"Stamp"}</small>
                {row.gapCpl!==null&&<small className={row.nearBest?"ft-near-best":""}>{row.nearBest?"Near best":row.gapCpl.toFixed(1)+"¢/L above best"}{row.comparisonCents!==null?" · "+comparisonLabel(row.comparisonCents):""}</small>}
              </div><button aria-label={"Edit fuel-up "+formatDay(f.at)} className="ft-history-edit" onClick={()=>openEdit(f)}><Pencil size={17}/></button><button aria-label={"Delete fuel-up "+formatDay(f.at)} onClick={()=>{if(window.confirm("Delete this fuel-up?"))personal.remove(f.id)}}><Trash2 size={17}/></button></div>
            })}
          </section>)}
        </div>
        <div className="ft-fuel-actions">
          {personal.sample
            ?<button type="button" onClick={()=>{personal.endSample();setNotice("");hist.current?.close()}}>Exit sample</button>
            :!renderCard&&<button type="button" disabled={!personal.loaded} onClick={()=>{personal.useSample();setNotice("");hist.current?.close()}}>Try sample performance</button>}
          {personal.sample
            ?<button type="button" onClick={()=>{if(window.confirm("Replace sample visits with a fresh simulated history?"))personal.useSample(true)}}>Reset sample</button>
            :personal.fills.length>0&&<button type="button" className="ft-person-text ft-fuel-error" onClick={clearAll}>Clear this vehicle’s history</button>}
        </div>
      </div>
    </dialog>
    <dialog ref={receipt} className="ft-person-dialog" onClick={e=>{if(e.target===e.currentTarget)receipt.current?.close()}}>
      <div className="ft-person-inner">
        <div className="ft-person-head"><h2>Edit {personal.sample?"sample receipt":"receipt"}</h2><button aria-label="Close" onClick={()=>receipt.current?.close()}><X size={21}/></button></div>
        {editing&&<form className="ft-log-form" onSubmit={e=>{
          e.preventDefault();try{if(editing.vehicleId!==personal.vehicleId)throw Error("Vehicle changed. Reopen the receipt.");personal.edit(editing.id,editLitres,editPrice,editOdometer,editTank);receipt.current?.close()}catch(err){setEditError(err instanceof Error?err.message:"Could not update receipt.")}
        }}>
          <p>{formatDay(editing.at)} · {editing.grade??"Fuel-up"} · Leave unknown amounts blank.</p>
          <label className="ft-person-label">Litres purchased<input type="number" inputMode="decimal" min="0.01" max="1000" step="0.01" value={editLitres} onChange={e=>setEditLitres(e.target.value)} placeholder="Optional"/></label>
          <label className="ft-person-label">Paid price (¢/L)<input type="number" inputMode="decimal" min="0.1" max="1000" step="0.1" value={editPrice} onChange={e=>setEditPrice(e.target.value)} placeholder="After discounts, if known"/></label>
          <label className="ft-person-label">Fill type<span className="ft-person-select"><select value={editTank} onChange={e=>setEditTank(e.target.value as typeof editTank)}><option value="full">Full tank</option><option value="partial">Partial fill</option><option value="unknown">Not recorded</option></select><ChevronDown size={16}/></span></label>
          <label className="ft-person-label">Odometer (km)<input type="number" inputMode="numeric" min="0" max="9999999" step="1" value={editOdometer} onChange={e=>setEditOdometer(e.target.value)} placeholder="Optional"/></label>
          {editError&&<p className="ft-fuel-error" role="alert">{editError}</p>}
          <button type="submit" className="ft-action ft-person-primary">Save receipt</button>
          {renderCard&&<button type="button" className="ft-person-text ft-fuel-error" onClick={()=>{
            if(editing.vehicleId!==personal.vehicleId)return;
            if(window.confirm("Delete this fuel-up?")){personal.remove(editing.id);receipt.current?.close()}
          }}><Trash2 size={17}/>Delete fuel-up</button>}
        </form>}
      </div>
    </dialog>
  </>;
}
