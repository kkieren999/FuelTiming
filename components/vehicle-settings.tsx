"use client";
import { publicLive, uiPath, pricesPath } from "../lib/public-deployment";

import {useEffect,useRef,useState} from "react";
import {CarFront,ChevronDown,Plus,Search,X} from "lucide-react";
import {registrationStates,normalisePlate,validPlate,emptyVehicleDetails,cleanVehicleDetails,type RegoState} from "../lib/vehicle-profile";
import {activeVehicle,displayVehicle,MAX_VEHICLES,newVehicle,type Garage,type Vehicle} from "../lib/vehicle-garage";
import {fuelShort,fuels,fuelName,type Fuel} from "../lib/fuels";
import {learnedRoutine} from "../lib/fuel-intelligence";
import {vehicleConsumption,vehicleSpend} from "../lib/vehicle-intelligence";
import {REFILL_INTERVAL_OPTIONS,normalizeRefillInterval,type Fill,type RefillInterval} from "../lib/fuel-card";
import "./vehicle-settings.css";
const aud=(cents:number)=>new Intl.NumberFormat("en-AU",{style:"currency",currency:"AUD"}).format(cents/100);
const asNumber=(s:string)=>s.trim()?Number(s):null;
function id(){return "vehicle-"+(typeof crypto!=="undefined"&&typeof crypto.randomUUID==="function"?crypto.randomUUID():Date.now()+"-"+Math.random().toString(36).slice(2));}
type Props={garage:Garage;loaded:boolean;fills:Fill[];now:number;onSelect:(id:string)=>void;onSave:(v:Vehicle)=>void;onArchive:(id:string)=>void;onRestore:(id:string)=>void};
export function VehicleSettings({garage,loaded,fills,now,onSelect,onSave,onArchive,onRestore}:Props){
 const selected=activeVehicle(garage),live=garage.vehicles.filter(v=>!v.archived),archived=garage.vehicles.filter(v=>v.archived);
 const [draft,setDraft]=useState<Vehicle|null>(null),[isNew,setIsNew]=useState(false);
 const [tank,setTank]=useState(""),[manual,setManual]=useState(""),[usual,setUsual]=useState("");
 const [available,setAvailable]=useState(false),[loading,setLoading]=useState(false),[message,setMessage]=useState(""),[notice,setNotice]=useState("");
 const dialog=useRef<HTMLDialogElement>(null),pending=useRef<AbortController|null>(null);
 const efficiency=vehicleConsumption(fills,selected,now),routine=learnedRoutine(fills,selected.id,new Date(now).toISOString(),selected.refillDays),spend=vehicleSpend(fills,selected.id,now);
 useEffect(()=>{
  if (publicLive) return;
  const controller=new AbortController();fetch("/api/vehicle",{signal:controller.signal,cache:"no-store"}).then(r=>r.ok?r.json():null).then(r=>setAvailable(r?.available===true)).catch(()=>{});
  return()=>{controller.abort();pending.current?.abort()};
 },[]);
 function open(add:boolean){
  pending.current?.abort();pending.current=null;setLoading(false);
  const vehicle=add?{...newVehicle(id(),{grade:selected.grade,litres:selected.usualLitres}),name:"Vehicle "+(garage.vehicles.length+1)}:selected;
  setIsNew(add);setDraft({...vehicle,details:{...vehicle.details}});setTank(vehicle.tankLitres?.toString()??"");setManual(vehicle.manualConsumption?.toString()??"");setUsual(String(vehicle.usualLitres));setMessage("");dialog.current?.showModal();
 }
 function close(){pending.current?.abort();pending.current=null;setLoading(false);dialog.current?.close()}
 function identity(patch:Partial<Vehicle>){
  pending.current?.abort();pending.current=null;setLoading(false);setMessage("");
  setDraft(v=>v?{...v,...patch,details:v.source==="lookup"?emptyVehicleDetails():v.details,source:"manual"}:v);
 }
 async function lookup(){
  if(!draft||!available||!validPlate(draft.plate)||loading)return;
  const c=new AbortController();pending.current?.abort();pending.current=c;setLoading(true);setMessage("");
  try{
   const res=await fetch("/api/vehicle",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({plate:normalisePlate(draft.plate),state:draft.state}),signal:c.signal,cache:"no-store"});
   const result=await res.json();if(c.signal.aborted||pending.current!==c)return;
   if(!res.ok){
    const info:Record<string,string>={not_found:"No vehicle found. Check the rego or enter details manually.",lookup_limit:"Lookup limit reached. Try later or enter details manually.",sandbox_plate:"That is a provider test plate, not a real vehicle."};
    setMessage(info[result?.error]??"Lookup unavailable. Enter details manually.");return;
   }
   const found=cleanVehicleDetails(result.details);if(!found.make||!found.model){setMessage("No usable vehicle details were returned.");return}
   setDraft(v=>v?{...v,details:found,source:"lookup"}:v);setMessage(result.exact?"Vehicle found. Check the details before saving.":"Possible match. Check the details before saving.");
  }catch{if(!c.signal.aborted)setMessage("Vehicle lookup unavailable. Enter details manually.")}
  finally{if(pending.current===c){pending.current=null;setLoading(false)}}
 }
 function save(){
  if(!draft)return;
  try{
   onSave({...draft,plate:normalisePlate(draft.plate),name:draft.name.trim(),tankLitres:asNumber(tank),manualConsumption:asNumber(manual),usualLitres:Number(usual)});
   setNotice(isNew?"Vehicle added. The fuel card and fill estimate are now set to this vehicle.":"Vehicle updated.");close();
  }catch(e){setMessage(e instanceof Error?e.message:"Could not save vehicle.")}
 }
 function chooseRefillDays(refillDays:RefillInterval|null){
  try{onSave({...selected,refillDays});setNotice("");}catch(e){setNotice(e instanceof Error?e.message:"Could not save refill frequency.")}
 }
 const refillDays=normalizeRefillInterval(selected.refillDays);
 const cadence=routine.cadence;
 const description=[selected.details.make,selected.details.model,selected.details.yearRange].filter(Boolean).join(" ");
 const change=(id:string)=>{try{onSelect(id);setNotice("Vehicle switched. Confirm range again before waiting.")}catch(e){setNotice(e instanceof Error?e.message:"Could not switch vehicle.")}};
 const arch=()=>{if(!window.confirm("Archive this vehicle? Its fuel-ups will be kept. You can restore it here anytime."))return;try{onArchive(selected.id);setNotice("Vehicle archived. Its fuel-up history has been retained.");close()}catch(e){setMessage(e instanceof Error?e.message:"Could not archive vehicle.")}};
 const restore=(id:string)=>{try{onRestore(id);setNotice("Vehicle restored and selected.")}catch(e){setNotice(e instanceof Error?e.message:"Could not restore vehicle.")}};
 const official=draft?registrationStates.find(s=>s.id===draft.state):null;
 return <section className="ft-card ft-vehicle-card" aria-label="My vehicles">
  <div className="ft-garage-heading"><h2><CarFront size={19}/> My vehicles</h2><button type="button" className="ft-garage-add" disabled={!loaded||garage.vehicles.length>=MAX_VEHICLES} onClick={()=>open(true)}><Plus size={17}/> Add</button></div>
  {live.length>1&&<label className="ft-person-label ft-garage-switch">Active vehicle<span className="ft-person-select"><select disabled={!loaded} value={selected.id} onChange={e=>change(e.target.value)}>{live.map(v=><option key={v.id} value={v.id}>{displayVehicle(v)}</option>)}</select><ChevronDown size={16}/></span></label>}
  <div className="ft-vehicle-summary">
   <span className="ft-vehicle-icon"><CarFront size={28}/></span>
   <div><strong>{displayVehicle(selected)}</strong><small>{[description&&description!==displayVehicle(selected)?description:null,fuelShort[selected.grade],selected.plate?selected.plate+" · "+selected.state:null].filter(Boolean).join(" · ")}</small></div>
   <button className="ft-garage-edit" type="button" disabled={!loaded} onClick={()=>open(false)}>Edit</button>
  </div>
  <fieldset className="ft-refill-frequency">
   <legend>How often do you usually need fuel?</legend>
   <p>Choose your usual refill interval. FuelTiming learns from your logged fuel-ups over time.</p>
   <div className="ft-refill-options" role="group" aria-label="Usual refill frequency">
    {REFILL_INTERVAL_OPTIONS.map(days=><button type="button" key={days} disabled={!loaded} aria-pressed={refillDays===days} onClick={()=>chooseRefillDays(days)}>{days===1?"Daily":days===7?"Weekly":days===14?"Fortnightly":days===30?"Monthly":days+" days"}</button>)}
    <button type="button" disabled={!loaded} aria-pressed={refillDays===null} onClick={()=>chooseRefillDays(null)}>Not sure</button>
   </div>
   <small aria-live="polite">{cadence.source==="starting"?"Starting estimate: every "+cadence.medianDays+" days. "+(cadence.lastFillAt?"Based on your preference and last fuel-up.":"Log a fuel-up to estimate the next visit."):cadence.source==="blending"?"Learning your routine from "+cadence.intervals+" of 4 refill intervals.":cadence.medianDays!==null?"Using your recorded refill history.": "Log 5 fuel-ups to learn your routine."}</small>
  </fieldset>
  <div className="ft-garage-grid">
   <div><small>Tank capacity</small><strong>{selected.tankLitres===null?"Not set":selected.tankLitres+" L"}</strong></div>
   <div><small>Fuel consumption</small><strong>{efficiency.rate===null?"Learning":efficiency.rate.toFixed(1)+" L/100km"}</strong><span>{efficiency.source==="logged"?"From "+efficiency.segments+" full-to-full intervals":efficiency.source==="manual"?"Manual estimate":"Record full tanks + odometer"}</span></div>
   <div><small>{routine.typicalLitres===null?"Fill estimate":"Typical purchase"}</small><strong>{(routine.typicalLitres??selected.usualLitres)+" L"}</strong><span>{routine.typicalLitres===null?"Your preference":routine.volumeRecords+" measured purchases"}</span></div>
   <div><small>Refill frequency</small><strong>{routine.cadence.medianDays===null?"Learning":routine.cadence.consistency==="regular"||routine.cadence.source?Number(routine.cadence.medianDays.toFixed(1))+" days":"Variable"}</strong><span>{routine.cadence.medianDays===null?"Log 5 fuel-ups":routine.cadence.source==="starting"?"Your preference":routine.cadence.source==="blending"?"Learning from your visits":routine.cadence.intervals+" recent intervals"}</span></div>
  </div>
  <details className="ft-vehicle-more">
   <summary>Fuel costs &amp; vehicle estimates <ChevronDown size={16}/></summary>
   <div className="ft-garage-grid">
    <div><small>Full-tank distance</small><strong>{efficiency.fullTankKm===null?"—":efficiency.fullTankKm+" km"}</strong><span>Indicative, not remaining range</span></div>
    <div><small>This month</small><strong>{spend.current.averageCents===null?"—":aud(spend.current.averageCents)}</strong><span>{spend.current.priced}/{spend.current.records} priced receipts</span></div>
    <div><small>Weekly average</small><strong>{spend.week.averageCents===null?"—":aud(spend.week.averageCents)}</strong><span>Last 28 days · {spend.week.priced}/{spend.week.records} priced</span></div>
    <div><small>Monthly average</small><strong>{spend.month.averageCents===null?"—":aud(spend.month.averageCents)}</strong><span>3 complete months · {spend.month.priced}/{spend.month.records} priced</span></div>
   </div>
   <p>Costs include only recorded receipts; averages require enough history. Fuel consumption learns from at least two complete full-to-full intervals, including intermediate partial fills. Log exact litres and odometer to help it learn.</p>
   <p>Use your actual fuel gauge and planned travel to confirm your safe waiting limit. Tank capacity is not the amount to purchase.</p>
  </details>
  {archived.length>0&&<details className="ft-vehicle-more"><summary>Archived vehicles ({archived.length}) <ChevronDown size={16}/></summary>{archived.map(v=><div className="ft-garage-archive" key={v.id}><span>{displayVehicle(v)}</span><button type="button" onClick={()=>restore(v.id)}>Restore</button></div>)}</details>}
  {notice&&<p role="status">{notice}</p>}
  <dialog ref={dialog} className="ft-person-dialog" onClose={()=>{pending.current?.abort();pending.current=null;setLoading(false)}} onClick={e=>{if(e.target===e.currentTarget)close()}}>
   <div className="ft-person-inner">
    <div className="ft-person-head"><h2>{isNew?"Add vehicle":"Edit vehicle"}</h2><button type="button" aria-label="Close" onClick={close}><X size={21}/></button></div>
    {draft&&<form className="ft-vehicle-form" onSubmit={e=>{e.preventDefault();save()}}>
     <label className="ft-person-label">Vehicle name<input required maxLength={40} placeholder="e.g. Daily car" value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})}/></label>
     <div className="ft-person-grid">
      <label className="ft-person-label">Fuel grade<span className="ft-person-select"><select value={draft.grade} onChange={e=>setDraft({...draft,grade:e.target.value as Fuel})}>{fuels.map(f=><option key={f} value={f}>{fuelName[f]}</option>)}</select><ChevronDown size={16}/></span></label>
      <label className="ft-person-label">Usual fill (L)<input type="number" inputMode="numeric" min="5" max="100" step="1" required value={usual} onChange={e=>setUsual(e.target.value)}/></label>
     </div>
     <div className="ft-person-grid">
      <label className="ft-person-label">Tank capacity (L)<input type="number" inputMode="decimal" min="5" max="300" step="0.1" placeholder="Optional" value={tank} onChange={e=>setTank(e.target.value)}/></label>
      <label className="ft-person-label">Consumption (L/100km)<input type="number" inputMode="decimal" min="1" max="100" step="0.1" placeholder="Optional" value={manual} onChange={e=>setManual(e.target.value)}/></label>
     </div>
     <small>Enter specifications you know. Measured consumption replaces the optional manual estimate when sufficient fuel-ups are logged.</small>
     <details className="ft-vehicle-optional">
      <summary>Vehicle details &amp; registration (optional) <ChevronDown size={16}/></summary>
      <div className="ft-vehicle-details">
       {([{key:"make",label:"Make",placeholder:"e.g. Toyota"},{key:"model",label:"Model",placeholder:"e.g. Corolla"},{key:"yearRange",label:"Year or range",placeholder:"e.g. 2020"},{key:"engine",label:"Engine",placeholder:"e.g. 2.0 L"},{key:"body",label:"Body type",placeholder:"e.g. Hatchback"}] as const).map(({key,label,placeholder})=><label className="ft-person-label" key={key}>{label}<input value={draft.details[key]} maxLength={key==="yearRange"?24:90} placeholder={placeholder} onChange={e=>{pending.current?.abort();pending.current=null;setLoading(false);setDraft(v=>v?{...v,details:{...v.details,[key]:e.target.value},source:"manual"}:v)}}/></label>)}
      </div>
      <div className="ft-vehicle-rego">
       <label className="ft-person-label">Registration number<input autoCapitalize="characters" autoComplete="off" maxLength={14} placeholder="Optional" value={draft.plate} onChange={e=>identity({plate:e.target.value.toUpperCase()})}/></label>
       <label className="ft-person-label">State<span className="ft-person-select"><select value={draft.state} onChange={e=>identity({state:e.target.value as RegoState})}>{registrationStates.map(s=><option key={s.id} value={s.id}>{s.id}</option>)}</select><ChevronDown size={16}/></span></label>
      </div>
      {available?<><button type="button" className="ft-action ft-person-primary" disabled={!validPlate(draft.plate)||loading} onClick={lookup}><Search size={17}/>{loading?"Finding vehicle…":"Find vehicle"}</button><small>Lookup sends rego and state to PlateAPI only when requested.</small></>:<small>Automatic lookup not connected. Enter details manually.</small>}
      {official&&<a className="ft-vehicle-check" href={official.check} target="_blank" rel="noopener noreferrer">Open {official.id} registration check</a>}
     </details>
     {message&&<p role="status" className="ft-vehicle-message">{message}</p>}
     <button className="ft-action ft-person-primary" type="submit" disabled={loading||!draft.name.trim()}>Save vehicle</button>
     <small>Saved on this device. Switching vehicles resets the current range check; station alerts remain as selected.</small>
     {!isNew&&live.length>1&&<button className="ft-person-text ft-fuel-error" type="button" onClick={arch}>Archive vehicle</button>}
    </form>}
   </div>
  </dialog>
 </section>
}
