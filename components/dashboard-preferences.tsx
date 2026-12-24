import { useEffect, useId, useRef, useState } from "react";
import { Check, ChevronDown, Fuel as Pump, MapPin, Search, X } from "lucide-react";
import { fuelName, fuelShort, fuels, type Fuel } from "../lib/fuels";
import { dashboardStationSearchUrl, stationIdentity, type DashboardStation } from "../lib/dashboard-preferences";
import type { Prices } from "../lib/board";
import { Brand } from "./station-brand";

type SearchState={url:string;rows:DashboardStation[];error:boolean};

export function DashboardToolbar({
  station,stationId,primary,grade,loaded,onApply,onBrowse,
}:{
  station:DashboardStation|null;stationId:string|null;primary:string|null;grade:Fuel;loaded:boolean;
  onApply:(grade:Fuel,chosen?:DashboardStation)=>void;onBrowse:(grade:Fuel)=>void;
}) {
  const trigger=useRef<HTMLButtonElement>(null),sheet=useRef<HTMLDialogElement>(null);
  const title=useId(),searchId=useId();
  const [open,setOpen]=useState(false),[searching,setSearching]=useState(false);
  const [draftGrade,setDraftGrade]=useState(grade),[draftStation,setDraftStation]=useState(station);
  const [chosen,setChosen]=useState<DashboardStation|undefined>();
  const [query,setQuery]=useState(""),[result,setResult]=useState<SearchState|null>(null);
  const searchUrl=open&&searching?dashboardStationSearchUrl(query,draftGrade,draftStation?.id??stationId):null;
  useEffect(()=>{
    if(!searchUrl)return;
    const controller=new AbortController();
    const timer=window.setTimeout(async()=>{
      try{
        const response=await fetch(searchUrl,{signal:controller.signal,cache:"no-store"});
        const body:Prices=await response.json();
        if(!response.ok||body.state!=="ready"||body.grade!==draftGrade)throw Error("Station search unavailable");
        if(!controller.signal.aborted)setResult({url:searchUrl,rows:body.rows.map(stationIdentity),error:false});
      }catch{
        if(!controller.signal.aborted)setResult({url:searchUrl,rows:[],error:true});
      }
    },250);
    return ()=>{window.clearTimeout(timer);controller.abort()};
  },[searchUrl,draftGrade]);
  const matches=result?.url===searchUrl?result:null;
  const name=station?.name??(stationId?"Selected station":"No favourite station");
  const draftName=draftStation?.name??(stationId?"Selected station":"Choose a station");
  function show(){
    setDraftGrade(grade);setDraftStation(station);setChosen(undefined);setQuery("");setResult(null);
    setSearching(!stationId);setOpen(true);sheet.current?.showModal();
  }
  function select(site:DashboardStation){
    setDraftStation(site);setChosen(site);setQuery("");setSearching(false);
  }
  function close(){sheet.current?.close()}
  return <>
    <button type="button" className="ft-toolbar-pref" data-grade={grade}
      aria-label={"Dashboard fuel preferences: "+name+", "+fuelName[grade]}
      aria-haspopup="dialog" aria-expanded={open} disabled={!loaded} ref={trigger} onClick={show}>
      {station?<Brand key={station.id} site={station}/>:<span className="ft-toolbar-empty-logo"><Pump size={18} aria-hidden="true"/></span>}
      <span className="ft-toolbar-grade">{fuelShort[grade]}</span><ChevronDown size={15} aria-hidden="true"/>
    </button>
    <dialog ref={sheet} className="ft-pref-sheet" aria-labelledby={title} onClose={()=>{
      setOpen(false);setSearching(false);setQuery("");setResult(null);trigger.current?.focus({preventScroll:true});
    }} onClick={e=>{if(e.target===e.currentTarget)close()}}>
      <div className="ft-pref-inner">
        <div className="ft-pref-header"><h2 id={title}>Fuel preferences</h2><button type="button" aria-label="Close fuel preferences" onClick={close}><X size={21}/></button></div>
        <div className="ft-pref-field">
          <span className="ft-pref-label">Favourite station</span>
          <button type="button" className="ft-pref-station" aria-expanded={searching} aria-controls={searchId} onClick={()=>{setSearching(v=>!v);setQuery("");setResult(null)}}>
            {draftStation?<Brand key={draftStation.id} site={draftStation}/>:<span className="ft-toolbar-empty-logo"><Pump size={21}/></span>}
            <span><strong>{draftName}</strong>{draftStation&&<small>{chosen?.id===draftStation.id?"New favourite":primary===draftStation.id?"Saved favourite":"Currently viewing"}</small>}</span>
            <ChevronDown size={18} aria-hidden="true"/>
          </button>
          {draftStation&&draftStation.id!==primary&&!chosen&&<button type="button" className="ft-pref-link" onClick={()=>select(draftStation)}>Use this station as favourite</button>}
          <div id={searchId} hidden={!searching}>
            {searching&&<div className="ft-pref-search">
              <label className="ft-pref-search-input"><Search size={18} aria-hidden="true"/><input aria-label="Search Queensland fuel stations" type="search" maxLength={80} placeholder="Search station or suburb" value={query} onChange={e=>setQuery(e.target.value)}/></label>
              {query.trim().length>=2&&<div className="ft-pref-results" aria-live="polite">
                {!matches?<p role="status">Searching…</p>:matches.error?<p role="status">Search unavailable. Try the station map.</p>:matches.rows.length===0?<p>No stations found for {fuelName[draftGrade]}.</p>:matches.rows.map(site=><button type="button" className="ft-pref-result" key={site.id} onClick={()=>select(site)}>
                  <Brand site={site}/><span><strong>{site.name}</strong><small>{site.address}</small></span>{draftStation?.id===site.id&&<Check size={17} aria-hidden="true"/>}
                </button>)}
              </div>}
              <button type="button" className="ft-pref-link" onClick={()=>{close();onBrowse(draftGrade)}}><MapPin size={17} aria-hidden="true"/> Choose on map</button>
            </div>}
          </div>
        </div>
        <label className="ft-pref-field"><span className="ft-pref-label">Fuel type</span><span className="ft-pref-select">
          <select value={draftGrade} onChange={e=>{setDraftGrade(e.target.value as Fuel);setResult(null)}}>{fuels.map(fuel=><option key={fuel} value={fuel}>{fuelName[fuel]}</option>)}</select><ChevronDown size={18} aria-hidden="true"/>
        </span></label>
        {draftGrade!==grade&&<p className="ft-pref-note">The station stays selected when you change fuel. Search for a station that reports the new fuel if needed.</p>}
        <button type="button" className="ft-pref-done" onClick={()=>{close();onApply(draftGrade,chosen)}}>Done</button>
      </div>
    </dialog>
  </>;
}
