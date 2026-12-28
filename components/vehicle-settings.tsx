"use client";

import { useEffect, useRef, useState } from "react";
import { CarFront, ChevronDown, Search, X } from "lucide-react";
import { VEHICLE_PROFILE_KEY, registrationStates, normalisePlate, validPlate, loadVehicleProfile, emptyVehicleDetails, parseVehicleProfile, cleanVehicleDetails, type VehicleDetails, type VehicleProfile, type RegoState } from "../lib/vehicle-profile";
import "./vehicle-settings.css";

export function VehicleSettings(){
  const [saved,setSaved]=useState<VehicleProfile|null>(null);
  const [plate,setPlate]=useState(""),[state,setState]=useState<RegoState>("QLD");
  const [details,setDetails]=useState<VehicleDetails>(emptyVehicleDetails);
  const [source,setSource]=useState<VehicleProfile["source"]>("manual");
  const [available,setAvailable]=useState(false),[loading,setLoading]=useState(false);
  const [message,setMessage]=useState(""),[notice,setNotice]=useState("");
  const dialog=useRef<HTMLDialogElement>(null),pending=useRef<AbortController|null>(null);
  useEffect(()=>{
    try{setSaved(loadVehicleProfile(localStorage.getItem(VEHICLE_PROFILE_KEY)))}catch{setNotice("Vehicle storage unavailable on this device.")}
    const controller=new AbortController();
    fetch("/api/vehicle",{signal:controller.signal,cache:"no-store"}).then(r=>r.ok?r.json():null).then(r=>setAvailable(r?.available===true)).catch(()=>{});
    return ()=>{controller.abort();pending.current?.abort()};
  },[]);
  function open(){
    pending.current?.abort();setLoading(false);setPlate(saved?.plate??"");setState(saved?.state??"QLD");
    setDetails(saved?.details??emptyVehicleDetails());setSource(saved?.source??"manual");setMessage("");dialog.current?.showModal();
  }
  function resetIdentity(){
    pending.current?.abort();pending.current=null;setLoading(false);setDetails(emptyVehicleDetails());setSource("manual");setMessage("");
  }
  function close(){pending.current?.abort();pending.current=null;setLoading(false);dialog.current?.close()}
  async function lookup(){
    if(!available||!validPlate(plate)||loading)return;
    const c=new AbortController();pending.current?.abort();pending.current=c;
    setLoading(true);setMessage("");
    try{
      const res=await fetch("/api/vehicle",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({plate:normalisePlate(plate),state}),signal:c.signal,cache:"no-store"});
      const result=await res.json();
      if(c.signal.aborted||pending.current!==c)return;
      if(!res.ok){
        const info:Record<string,string>={not_found:"No vehicle found. Check the rego or enter details manually.",lookup_limit:"Lookup limit reached. Try later or enter details manually.",sandbox_plate:"That is a provider test plate, not a real vehicle."};
        setMessage(info[result?.error]??"Vehicle lookup unavailable. Use the official check or enter details manually.");return;
      }
      const found=cleanVehicleDetails(result.details);
      if(!found.make||!found.model){setMessage("No usable vehicle details were returned.");return}
      setDetails(found);setSource("lookup");
      setMessage(result.exact?"Vehicle found. Check the details before saving.":"Possible match. Check the details before saving.");
    }catch{if(!c.signal.aborted)setMessage("Vehicle lookup unavailable. Try again or enter details manually.")}
    finally{if(pending.current===c){pending.current=null;setLoading(false)}}
  }
  function save(){
    const profile=parseVehicleProfile({plate,state,details,source});
    if(!profile){setMessage("Enter a valid registration number and state.");return}
    setSaved(profile);
    try{localStorage.setItem(VEHICLE_PROFILE_KEY,JSON.stringify(profile));setNotice("Vehicle saved on this device.")}
    catch{setNotice("Vehicle saved for this session only. Your browser blocked storage.")}
    close();
  }
  function remove(){
    if(!window.confirm("Remove this vehicle profile? Your fuel-up history will stay."))return;
    setSaved(null);
    try{localStorage.removeItem(VEHICLE_PROFILE_KEY);setNotice("Vehicle profile removed.")}
    catch{setNotice("Vehicle removed for this session only.")}
    close();
  }
  const official=registrationStates.find(x=>x.id===state)!;
  const description=saved?[saved.details.make,saved.details.model,saved.details.yearRange].filter(Boolean).join(" "):"";
  return <section className="ft-card ft-vehicle-card" aria-label="My vehicle">
    <h2><CarFront size={19}/> My vehicle</h2>
    {saved ? <div className="ft-vehicle-summary">
      <span className="ft-rego-plate">{saved.plate}<small>{saved.state}</small></span>
      <div><strong>{description||"Vehicle details not added"}</strong><small>{[saved.details.engine,saved.details.body].filter(Boolean).join(" · ")||"Registration saved"}</small></div>
    </div> : <p>Add your registration to identify your car.</p>}
    <button className="ft-action ft-vehicle-edit" onClick={open}>{saved?"Edit vehicle":"Add vehicle"}</button>
    {notice&&<p role="status">{notice}</p>}
    <dialog ref={dialog} className="ft-person-dialog" onClose={()=>{pending.current?.abort();pending.current=null;setLoading(false)}} onClick={e=>{if(e.target===e.currentTarget)close()}}>
      <div className="ft-person-inner">
        <div className="ft-person-head"><h2>My vehicle</h2><button type="button" aria-label="Close" onClick={close}><X size={21}/></button></div>
        <form className="ft-vehicle-form" onSubmit={e=>{e.preventDefault();save()}}>
          <div className="ft-vehicle-rego">
            <label className="ft-person-label">Registration number<input autoCapitalize="characters" autoComplete="off" maxLength={14} placeholder="ABC123" required value={plate} onChange={e=>{if(normalisePlate(e.target.value)!==normalisePlate(plate))resetIdentity();setPlate(e.target.value.toUpperCase())}}/></label>
            <label className="ft-person-label">State<span className="ft-person-select"><select value={state} onChange={e=>{resetIdentity();setState(e.target.value as RegoState)}}>{registrationStates.map(s=><option key={s.id} value={s.id}>{s.id}</option>)}</select><ChevronDown size={16}/></span></label>
          </div>
          {available ? <>
            <button type="button" className="ft-action ft-person-primary" disabled={!validPlate(plate)||loading} onClick={lookup}><Search size={17}/>{loading?"Finding vehicle…":"Find vehicle"}</button>
            <small>Lookup sends your rego and state to PlateAPI. Check the returned details before saving.</small>
          </> : <div className="ft-vehicle-lookup-note"><strong>Automatic lookup not connected</strong><small>Use the official registration check, then enter your vehicle details below.</small></div>}
          <a className="ft-vehicle-check" href={official.check} target="_blank" rel="noopener noreferrer">Open {official.id} registration check</a>
          {message&&<p role="status" className="ft-vehicle-message">{message}</p>}
          <div className="ft-vehicle-details">
            <h3>Vehicle details</h3>
            {([{key:"make",label:"Make",placeholder:"e.g. Toyota"},{key:"model",label:"Model",placeholder:"e.g. Corolla"},{key:"yearRange",label:"Year or range",placeholder:"e.g. 2020"},{key:"engine",label:"Engine",placeholder:"e.g. 2.0 L"},{key:"body",label:"Body type",placeholder:"e.g. Hatchback"}] as const).map(({key,label,placeholder})=><label className="ft-person-label" key={key}>{label}<input value={details[key]} maxLength={key==="yearRange"?24:90} placeholder={placeholder} onChange={e=>{pending.current?.abort();pending.current=null;setLoading(false);setDetails(d=>({...d,[key]:e.target.value}));setSource("manual")}}/></label>)}
          </div>
          <button className="ft-action ft-person-primary" type="submit" disabled={!validPlate(plate)||loading}>Save vehicle</button>
          <small>Saved on this device. Vehicle details do not establish your remaining fuel or safe waiting range.</small>
          {saved&&<button className="ft-person-text ft-fuel-error" type="button" onClick={remove}>Remove vehicle</button>}
        </form>
      </div>
    </dialog>
  </section>
}
