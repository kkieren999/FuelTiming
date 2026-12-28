// Hosted background monitoring. All publisher/transport credentials stay
// server-side. The private Site's authenticated service caller is the clock.
import type { Grade } from "../lib/types";
import type { Payload, Subscription } from "../server/push-types";
import type { QuoteForecast } from "../lib/personal-timing";
import { phase6At } from "../lib/phase6";
import { cyclePrice, DEMO_DAY } from "../server/cycle";
import { CYCLE_DAYS, type Tape } from "./board";
import { smartSignal, type AlertPlan, type AlertSignal, type SmartResult, DEFAULT_ALERT_HORIZON, ALERT_DAY_MS } from "../lib/smart-alert";
import { parseSubscription, send } from "./transport";
import type { Environment } from "./push";

export const DEMO_STEP=300_000;
export const MONITOR_MS=ALERT_DAY_MS;
export type DeviceRow={device:string;station:string;grade:Grade;watch:number;revision:string;test_at:number|null;
  sealed:string|null;monitor_until:number|null;demo_start:number|null;horizon:number|null;plan_id:string|null;
  last_state:string|null;last_checked:number|null;last_alert:number|null;last_alert_kind:string|null};
type Envelope={subscription:Subscription;plan:AlertPlan|null};
export const keysFor=(env:Environment)=>({publicKey:env.DEMO_VAPID_PUBLIC_KEY,privateKey:env.DEMO_VAPID_PRIVATE_KEY});
export const sql=(env:Environment,query:string,...params:(string|number|null)[])=>env.DB.prepare(query).bind(...params);
export const readDevice=(env:Environment,device:string)=>sql(env,"SELECT * FROM devices WHERE device=?",device).first<DeviceRow>();
const enc=new TextEncoder(),dec=new TextDecoder();
function b64(bytes:Uint8Array){return btoa(String.fromCharCode(...bytes))}
function unb64(value:string){return Uint8Array.from(atob(value),c=>c.charCodeAt(0))}
async function encryptionKey(privateKey:string){
  // Domain-separated key derivation. VAPID key rotation invalidates the old
  // encrypted device records as well as old browser subscriptions.
  const key=await crypto.subtle.importKey("raw",enc.encode(privateKey),"HKDF",false,["deriveKey"]);
  return crypto.subtle.deriveKey({name:"HKDF",hash:"SHA-256",salt:enc.encode("FuelTiming storage v1"),
    info:enc.encode("background Web Push subscription and timing plan")},key,{name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
}
export async function seal(privateKey:string,device:string,value:Envelope){
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const bytes=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:enc.encode(device)},await encryptionKey(privateKey),enc.encode(JSON.stringify(value)));
  return "v1."+b64(iv)+"."+b64(new Uint8Array(bytes));
}
export async function unseal(privateKey:string,device:string,value:string|null):Promise<Envelope|null>{
  if(!value||value.length>16000)return null;
  try{
    const [version,iv,data,...extra]=value.split(".");
    if(version!=="v1"||extra.length||unb64(iv).length!==12)return null;
    const bytes=await crypto.subtle.decrypt({name:"AES-GCM",iv:unb64(iv),additionalData:enc.encode(device)},await encryptionKey(privateKey),unb64(data));
    const parsed=JSON.parse(dec.decode(bytes)),subscription=await parseSubscription(parsed.subscription);
    return subscription?{subscription,plan:parsed.plan??null}:null;
  }catch{return null}
}
export function playbackAt(start:number,now:number){
  if(!Number.isSafeInteger(start)||start<=0||!Number.isFinite(now)||now<start)return null;
  const span=CYCLE_DAYS*DEMO_STEP,cycleStart=start+Math.floor((now-start)/span)*span;
  const index=Math.floor((now-cycleStart)/DEMO_STEP),checkedAt=cycleStart+index*DEMO_STEP;
  return {index,checkedAt,cycleStart,expiresAt:checkedAt+DEMO_STEP,day:DEMO_DAY+index};
}
export function quoteAt(tape:Tape,station:string,grade:Grade,start:number,now:number):{quote:QuoteForecast|null;checkedAt:number;expiresAt:number;day:number}|null{
  const clock=playbackAt(start,now);
  if(!clock||(grade!=="E10"&&grade!=="U91"))return null;
  const p=cyclePrice(station,grade,clock.day),f=phase6At(tape.phase6[grade],station,clock.day,p);
  const quote:QuoteForecast|null=f?{stationId:station,grade,observationAt:new Date(clock.checkedAt).toISOString(),
    pumpCpl:f.tenths/10,consistentlyCheap:f.consistentlyCheap,modelSupported:true,waitCostCpl:f.waitCostCpl,
    phase4BuyNow:f.phase4BuyNow,simulationDay:clock.day,simulationStepMs:DEMO_STEP}:null;
  return {...clock,quote};
}
export function payloadFor(row:Pick<DeviceRow,"station"|"grade">,name:string,quote:QuoteForecast|null,
  result:SmartResult,checkedAt:number,expiresAt:number,test=false):Payload {
  const title=result.signal==="FILL"?"Fill-up opportunity":result.signal==="REVIEW"?"Timing check due":
    result.signal==="WATCH"?"Watch prices":"No fresh forecast";
  const price=quote? " · "+quote.pumpCpl.toFixed(1)+"¢/L":"";
  const scope=result.personalised?"Saved timing check":`${result.horizon}-day model outlook`;
  return {station:row.station,grade:row.grade,tag:test?`smart-test-${checkedAt}`:`smart-${row.station}-${row.grade}-${checkedAt}-${result.signal}`,
    title:`FuelTiming Demo · ${test?"Smart test · ":""}${title}`,expiresAt,
    body:`${name} · ${row.grade}${price}. ${scope}: ${result.reason} Check your actual fuel range and price.`};
}
type Check="accepted"|"skipped"|"failed";
function active(row:DeviceRow|null,now:number):row is DeviceRow{
  return !!row?.sealed&&row.monitor_until!==null&&row.monitor_until>now&&row.demo_start!==null;
}
async function disable(env:Environment,row:DeviceRow){
  await sql(env,"UPDATE devices SET sealed=NULL,plan_id=NULL WHERE device=? AND revision=?",row.device,row.revision).run();
}
// Prove the current revision and expiry again immediately before transport.
// A claimed result is never replayed from an old close.
async function deliver(env:Environment,row:DeviceRow,sub:Subscription,payload:Payload,expiresAt:number,allowLegacy=false){
  const current=await readDevice(env,row.device),now=Date.now();
  if(!current||current.revision!==row.revision||(!allowLegacy&&!active(current,now)))return null;
  const ttl=Math.floor((expiresAt-now)/1000);
  if(ttl<1)return null;
  const code=await send(sub,payload,Math.min(300,ttl),keysFor(env));
  if(code===404||code===410)await sql(env,"DELETE FROM devices WHERE device=? AND revision=?",row.device,row.revision).run();
  return code;
}
export async function checkDevice(env:Environment,tape:Tape,row:DeviceRow,now=Date.now()):Promise<Check>{
  if(!active(row,now))return "skipped";
  const f=quoteAt(tape,row.station,row.grade,row.demo_start!,now);
  if(!f||f.checkedAt<=(row.last_checked??-1))return "skipped";
  const name=tape.sites.find(s=>s.id===row.station)?.name;
  const envelope=await unseal(env.DEMO_VAPID_PRIVATE_KEY,row.device,row.sealed);
  if(!name||!envelope){await disable(env,row);return "failed"}
  const result=smartSignal(f.quote,row.horizon??DEFAULT_ALERT_HORIZON,envelope.plan,now);
  const signal:AlertSignal=result.signal;
  const state=signal==="NONE"?row.last_state:signal;
  const nextPlanId=result.plan?.confirmation.confirmedAt??null;
  const sealed=JSON.stringify(result.plan)===JSON.stringify(envelope.plan)?row.sealed:
    await seal(env.DEMO_VAPID_PRIVATE_KEY,row.device,{subscription:envelope.subscription,plan:result.plan});
  // Atomic compare-and-set ensures foreground and scheduled runs cannot both
  // claim a close. Revision changes cancel an old queued action.
  const checked=await sql(env,`UPDATE devices SET last_checked=?,last_state=?,sealed=?,plan_id=?
    WHERE device=? AND revision=? AND monitor_until>? AND (last_checked IS NULL OR last_checked<?)
    RETURNING device`,f.checkedAt,state,sealed,nextPlanId,row.device,row.revision,now,f.checkedAt).first();
  if(!checked||signal==="NONE"||signal===row.last_state)return "skipped";
  if(signal==="WATCH"&&!row.watch)return "skipped";
  // Same-type repeats in adjacent synthetic closes are suppressed. A new
  // fill signal after a Watch may still notify immediately.
  if(row.last_alert_kind===signal&&row.last_alert!==null&&now-row.last_alert<2*DEMO_STEP)return "skipped";
  const expires=Math.min(f.expiresAt,row.monitor_until!);
  if(expires-Date.now()<1000)return "skipped";
  const payload=payloadFor(row,name,f.quote,result,f.checkedAt,expires);
  const claimed=await sql(env,"INSERT OR IGNORE INTO claims (key,expires) VALUES (?,?) RETURNING key",row.device+payload.tag,expires).first();
  if(!claimed)return "skipped";
  let status=await deliver(env,row,envelope.subscription,payload,expires);
  // Only a known transient rejection gets one retry. An ambiguous network
  // failure is not retried (it might already have been accepted).
  if((status===429||(status!==null&&status>=500))&&expires-Date.now()>3000){
    await new Promise<void>(resolve=>setTimeout(resolve,1000));
    status=await deliver(env,row,envelope.subscription,payload,expires);
  }
  if(status!==null&&status>=200&&status<300){
    await sql(env,"UPDATE devices SET last_alert=?,last_alert_kind=? WHERE device=? AND revision=? AND last_checked=?",
      Date.now(),signal,row.device,row.revision,f.checkedAt).run();
    return "accepted";
  }
  if(status===429||(status!==null&&status>=500))await sql(env,"UPDATE devices SET last_state=NULL WHERE device=? AND revision=? AND last_checked=?",
    row.device,row.revision,f.checkedAt).run(); // retry only on next fresh close
  return status===null?"skipped":"failed";
}
export async function smartTest(env:Environment,tape:Tape,row:DeviceRow){
  const current=await readDevice(env,row.device),now=Date.now();
  if(!active(current,now)||current.revision!==row.revision)return false;
  const f=quoteAt(tape,current.station,current.grade,current.demo_start!,now);
  const name=tape.sites.find(s=>s.id===current.station)?.name;
  const envelope=await unseal(env.DEMO_VAPID_PRIVATE_KEY,current.device,current.sealed);
  if(!f||!name||!envelope)return false;
  const result=smartSignal(f.quote,current.horizon??DEFAULT_ALERT_HORIZON,envelope.plan,now);
  const expires=Math.min(f.expiresAt,current.monitor_until!,now+30_000);
  const code=await deliver(env,current,envelope.subscription,payloadFor(current,name,f.quote,result,f.checkedAt,expires,true),expires);
  return code!==null&&code>=200&&code<300;
}
export type BackgroundRun={checked_at:number;checked:number;accepted:number;failed:number};
export async function runBackground(env:Environment,tape:Tape,now=Date.now()):Promise<BackgroundRun>{
  await sql(env,"UPDATE devices SET sealed=NULL,plan_id=NULL WHERE monitor_until<=? AND sealed IS NOT NULL",now).run();
  await sql(env,"DELETE FROM claims WHERE expires<=?",now).run();
  const {results:rows}=await sql(env,`SELECT * FROM devices WHERE sealed IS NOT NULL AND monitor_until>?
    ORDER BY COALESCE(last_checked,0),device LIMIT 24`,now).all<DeviceRow>();
  const stats={checked_at:now,checked:rows.length,accepted:0,failed:0};
  for(let i=0;i<rows.length;i+=4){
    const group=await Promise.all(rows.slice(i,i+4).map(row=>checkDevice(env,tape,row,Date.now()).catch(()=>"failed" as const)));
    stats.accepted+=group.filter(s=>s==="accepted").length;
    stats.failed+=group.filter(s=>s==="failed").length;
  }
  await sql(env,`INSERT INTO background_status (id,checked_at,checked,accepted,failed) VALUES (1,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET checked_at=excluded.checked_at,checked=excluded.checked,accepted=excluded.accepted,failed=excluded.failed
    WHERE background_status.checked_at<=excluded.checked_at`,stats.checked_at,stats.checked,stats.accepted,stats.failed).run();
  return stats;
}
export async function handleBackground(request:Request,env:Environment,tape:Tape){
  // This shared writer relies on the owner-private Sites access boundary.
  // Service callers authenticate with OAI-Sites-Authorization at dispatch.
  // A custom marker and same-origin check prevent cross-site browser POSTs.
  const origin=request.headers.get("origin");
  if(request.headers.get("x-fueltiming-job")!=="phase10"||(origin&&origin!==new URL(request.url).origin))
    return Response.json({error:"forbidden"},{status:403});
  if(!env.DB||!env.DEMO_VAPID_PUBLIC_KEY||!env.DEMO_VAPID_PRIVATE_KEY)return Response.json({error:"configuration"},{status:503});
  const headers={"Cache-Control":"private, no-store"};
  if(request.method==="GET")return Response.json({lastRun:await sql(env,"SELECT checked_at,checked,accepted,failed FROM background_status WHERE id=1").first<BackgroundRun>()},{headers});
  if(request.method!=="POST")return Response.json({error:"method"},{status:405,headers});
  return Response.json({run:await runBackground(env,tape)},{headers});
}
