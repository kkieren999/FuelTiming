"use client";
import { useEffect, useRef, useState } from "react";
import { Bell, X } from "lucide-react";
import type { Board } from "../lib/board";
import { livePushPath, uiPath } from "../lib/public-deployment";
import "./live-push-alerts.css";

type Settings={station:string;grade:"E10"|"U91";horizon:number;threshold:number;checkedAt:number;risk:number|null;lastAccepted:number};
type Result={state:string;publicKey?:string;settings?:Settings};
const errorText:Record<string,string>={no_forecast:"This station has no current usable forecast. Try a supported Brisbane E10 or U91 station.",capacity:"Notification capacity is currently full.",test_limit:"Test limit reached. Wait a minute or try tomorrow.",gone:"Your subscription expired. Turn alerts off and enable again.",conflict:"This subscription could not be saved. Turn alerts off and try again.",off:"Live alerts are temporarily unavailable.",unavailable:"Live alerts are temporarily unavailable.",failed:"The push provider did not accept the test. Try again later."};
function keyBytes(key:string){return Uint8Array.from(atob(key.replaceAll("-","+").replaceAll("_","/")),c=>c.charCodeAt(0))}
async function api(action?:string,subscription?:PushSubscription,settings?:Partial<Settings>):Promise<Result>{
 const r=await fetch(livePushPath(),action?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,subscription:subscription?.toJSON(),...settings}),cache:"no-store"}:{cache:"no-store"});return await r.json();
}
function time(t:number){return new Intl.DateTimeFormat("en-AU",{timeZone:"Australia/Brisbane",day:"numeric",month:"short",hour:"numeric",minute:"2-digit"}).format(t)+" AEST"}
function support(){
 if(typeof window==="undefined")return "";
 const ios=/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform==="MacIntel"&&navigator.maxTouchPoints>1);
 const standalone=window.matchMedia("(display-mode: standalone)").matches||(navigator as Navigator&{standalone?:boolean}).standalone;
 if(ios&&!standalone)return "On iPhone or iPad, open FuelTiming in Safari, tap Share → Add to Home Screen, then open the installed app.";
 if(!window.isSecureContext||!("serviceWorker" in navigator)||!("PushManager" in window)||!("Notification" in window))return "This browser does not support Web Push. Try an up-to-date browser or the installed Home Screen app.";
 return "";
}
export function LivePushAlerts({board,variant="bell"}:{board:Board|null;variant?:"bell"|"settings"}){
 const dialog=useRef<HTMLDialogElement>(null),reg=useRef<ServiceWorkerRegistration|null>(null),pub=useRef<string>(""),sub=useRef<PushSubscription|null>(null);
 const [open,setOpen]=useState(false),[loading,setLoading]=useState(false),[available,setAvailable]=useState(false),[saved,setSaved]=useState<Settings|null>(null),[horizon,setHorizon]=useState(5),[threshold,setThreshold]=useState(20),[message,setMessage]=useState(""),[blocked,setBlocked]=useState("");
 const chosen=board?.source==="qld"&&board.selected&&board.livePrediction&&board.livePrediction.stationId===board.selected.id&&board.livePrediction.grade===board.grade&&(board.grade==="E10"||board.grade==="U91")?{station:board.selected.id,grade:board.grade,name:board.selected.name}:null;
 useEffect(()=>{if(!open)return;let cancelled=false;
  setBlocked(support());setMessage("");setAvailable(false);if(support())return;
  setLoading(true);
  (async()=>{
   const response=await api();if(response.state!=="ready"||!response.publicKey)throw Error(errorText[response.state]||errorText.unavailable);
   pub.current=response.publicKey;
   const registration=await navigator.serviceWorker.register(uiPath("/sw.js"),{scope:uiPath("/")});
   const ready=await Promise.race([navigator.serviceWorker.ready,new Promise<never>((_,reject)=>setTimeout(()=>reject(Error("Notification setup timed out. Reopen FuelTiming.")),15000))]);
   if(ready.scope!==registration.scope)throw Error("Notification setup scope does not match FuelTiming.");
   reg.current=registration;sub.current=await registration.pushManager.getSubscription();
   let data:Result={state:"disabled"};
   if(sub.current)data=await api("status",sub.current);
   if(!cancelled){setSaved(data.settings??null);if(data.settings){setHorizon(data.settings.horizon);setThreshold(data.settings.threshold)}setAvailable(true);if(Notification.permission==="denied")setMessage("Notifications are blocked in device or browser settings. Allow them there, or turn off an existing subscription.")}
  })().catch(e=>{if(!cancelled)setMessage(e instanceof Error?e.message:errorText.unavailable)}).finally(()=>{if(!cancelled)setLoading(false)});
  return()=>{cancelled=true};
 },[open]);
 function show(){setOpen(true);dialog.current?.showModal()}
 function close(){if(!loading){dialog.current?.close();setOpen(false)}}
 async function save(){
  if(!reg.current||!chosen||!pub.current)return;
  if(Notification.permission==="denied"){setMessage("Allow notifications in your device or browser settings, then try again.");return}
  setLoading(true);setMessage("");
  try{
   // Called directly by a user gesture. subscribe requests notification permission.
   let subscription=sub.current;
   if(!subscription){subscription=await reg.current.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:keyBytes(pub.current)});sub.current=subscription}
   const result=await api("save",subscription,{station:chosen.station,grade:chosen.grade,horizon,threshold});
   if(result.state!=="enabled"||!result.settings)throw Error(errorText[result.state]||"Could not enable alerts. Try again.");
   setSaved(result.settings);setMessage("Alerts enabled. Tap Send test to check this device.");
  }catch(e){setBlocked(support());setMessage(e instanceof Error?e.message:"Could not enable notifications.")}
  finally{setLoading(false)}
 }
 async function test(){
  if(!sub.current||!saved)return;setLoading(true);setMessage("");
  try{const result=await api("test",sub.current);if(result.state!=="accepted"){if(result.state==="gone"){setSaved(null);await sub.current.unsubscribe();sub.current=null}throw Error(errorText[result.state]||"Test could not be sent.")}
   setMessage("Test accepted by the push service. Check your notifications (or background the app).");
  }catch(e){setMessage(e instanceof Error?e.message:"Test failed.")}finally{setLoading(false)}
 }
 async function remove(){
  if(!sub.current)return;setLoading(true);setMessage("");
  try{const result=await api("remove",sub.current);if(result.state!=="disabled")throw Error("Could not remove alerts. Try again.");
   await sub.current.unsubscribe();sub.current=null;setSaved(null);setMessage("Alerts turned off on this device.");
  }catch(e){setMessage(e instanceof Error?e.message:"Could not turn off alerts.")}finally{setLoading(false)}
 }
 const same=saved&&chosen&&saved.station===chosen.station&&saved.grade===chosen.grade;
 return <>
 {variant==="settings"?<section className="ft-card ft-live-push-settings"><div><h2>Price rise notifications</h2><p>Choose one station for price rise alerts. Following other stations won’t change your alert.</p></div><button type="button" onClick={show}><Bell size={17}/> Manage alerts</button></section>:<button type="button" className="ft-live-bell" onClick={show} aria-label="Price rise notifications" title="Price rise notifications"><Bell size={19}/>{saved&&<span className="ft-live-bell-dot"/>}</button>}
 <dialog ref={dialog} className="ft-live-push-dialog" onCancel={e=>{e.preventDefault();close()}} onClose={()=>setOpen(false)}>
 <div className="ft-live-push-head"><div><h2>Price rise notifications</h2><p>Alerts on this device, even when FuelTiming is closed.</p></div><button type="button" aria-label="Close notifications" onClick={close} disabled={loading}><X size={22}/></button></div>
 {blocked?<p className="ft-live-push-note">{blocked}</p>:<>
 {saved&&<div className="ft-live-push-status"><strong>Alerts enabled · {saved.grade}</strong><p>{same?chosen?.name:"Alert station "+saved.station}</p><p>{saved.threshold}% risk · next {saved.horizon} daily closes</p>{saved.checkedAt>0&&<p>Last checked {time(saved.checkedAt)}{saved.risk!==null?" · "+saved.risk+"% estimated risk":" · forecast unavailable"}</p>}{saved.lastAccepted>0&&<p>Last alert accepted {time(saved.lastAccepted)}</p>}</div>}
 {chosen?<><p>Set alerts for <strong>{chosen.name} · {chosen.grade}</strong>. Alert when the estimated chance of a rise of at least 10¢/L reaches your threshold.</p>
 <label>Forecast window<select disabled={loading} value={horizon} onChange={e=>setHorizon(Number(e.target.value))}>{[1,2,3,4,5].map(n=><option key={n} value={n}>Next {n} daily close{n===1?"":"s"}</option>)}</select></label>
 <label>Alert threshold<select disabled={loading} value={threshold} onChange={e=>setThreshold(Number(e.target.value))}><option value={20}>20% · earlier warning</option><option value={35}>35% · elevated risk</option><option value={50}>50% · higher risk</option></select></label>
 <button className="ft-live-push-primary" disabled={loading||!available} onClick={save}>{saved?"Save alert preferences":"Enable notifications"}</button>
 </>:<p className="ft-live-push-note">On Today, select a Brisbane E10 or U91 station with a current forecast to enable alerts.</p>}
 {saved&&<div className="ft-live-push-actions"><button disabled={loading||!available} onClick={test}>Send test</button><button disabled={loading||!available} onClick={remove}>Turn off</button></div>}
 {!saved&&available&&sub.current&&<button disabled={loading} onClick={remove}>Remove browser subscription</button>}
 <p className="ft-live-push-muted">Not a guarantee. Alerts are checked in the background, with a minimum 24 hours between automatic warnings and no repeats while the same risk persists. Only your browser subscription and alert preferences are saved on the server.</p>
 </>}
 {loading&&<p role="status">Working…</p>}{message&&<p role="status" className="ft-live-push-note">{message}</p>}
 </dialog></>;
}
