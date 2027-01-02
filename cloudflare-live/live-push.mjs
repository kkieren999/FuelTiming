import { feedValidity } from './feed-policy.mjs';
// Only opted-in, encrypted Web Push subscriptions; no API token or raw feed in messages.
import { readLearning } from './learning.mjs';
import { estimate, marketStats } from './performance-original.mjs';
const DAY=86400000,AEST=36000000, MIN=60000, CAP=48, BATCH=4;
const ROOT='https://kkieren999.github.io/FuelTiming/';
const encode=s=>new TextEncoder().encode(s);
const decode=v=>new TextDecoder().decode(v);
const concat=(...parts)=>{const a=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));let i=0;for(const p of parts){a.set(p,i);i+=p.length}return a};
export const b64=a=>btoa(String.fromCharCode(...new Uint8Array(a))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
export const un64=s=>Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));
const hash=async s=>b64(await crypto.subtle.digest('SHA-256',encode(s)));
const finite=(v,t)=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=t;
const config=env=>{try{const c=JSON.parse(env.PUSH_CONFIG);return c.publicKey&&c.privateJwk&&c.storageKey?c:null}catch{return null}};
export function trustedEndpoint(value){
 if(typeof value!=='string'||value.length>2048||!value.startsWith('https://'))return false;
 try{const u=new URL(value);if(u.href!==value||u.port||u.username||u.password||u.hash)return false;
  return u.hostname==='fcm.googleapis.com'?/^\/(fcm\/send|wp)\/.+/.test(u.pathname):
  u.hostname==='updates.push.services.mozilla.com'?u.pathname.startsWith('/wpush/'):
  u.hostname==='web.push.apple.com'?u.pathname.length>1:
  /^[a-z0-9-]+\.notify\.windows\.com$/.test(u.hostname)&&u.pathname.startsWith('/w/');
 }catch{return false}
}
export async function validateSubscription(s){
 if(!trustedEndpoint(s?.endpoint)||! /^[A-Za-z0-9_-]{87}$/.test(s?.keys?.p256dh||'')||! /^[A-Za-z0-9_-]{22}$/.test(s?.keys?.auth||''))return null;
 try{const p=un64(s.keys.p256dh),a=un64(s.keys.auth);if(p.length!==65||p[0]!==4||a.length!==16||b64(p)!==s.keys.p256dh||b64(a)!==s.keys.auth)return null;
 await crypto.subtle.importKey('raw',p,{name:'ECDH',namedCurve:'P-256'},false,[]);
 return {endpoint:s.endpoint,keys:{p256dh:s.keys.p256dh,auth:s.keys.auth}};
 }catch{return null}
}
async function hkdf(key,salt,info,length){
 const k=await crypto.subtle.importKey('raw',key,'HKDF',false,['deriveBits']);
 return new Uint8Array(await crypto.subtle.deriveBits({name:'HKDF',hash:'SHA-256',salt,info},k,length*8));
}
export async function encryptPush(subscription,payload){
 const p=un64(subscription.keys.p256dh),auth=un64(subscription.keys.auth);
 const user=await crypto.subtle.importKey('raw',p,{name:'ECDH',namedCurve:'P-256'},false,[]);
 const pair=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
 const pub=new Uint8Array(await crypto.subtle.exportKey('raw',pair.publicKey));
 const shared=new Uint8Array(await crypto.subtle.deriveBits({name:'ECDH',public:user},pair.privateKey,256));
 const ikm=await hkdf(shared,auth,concat(encode('WebPush: info\0'),p,pub),32);
 const salt=crypto.getRandomValues(new Uint8Array(16));
 const cek=await hkdf(ikm,salt,encode('Content-Encoding: aes128gcm\0'),16);
 const nonce=await hkdf(ikm,salt,encode('Content-Encoding: nonce\0'),12);
 const key=await crypto.subtle.importKey('raw',cek,'AES-GCM',false,['encrypt']);
 const message=concat(encode(JSON.stringify(payload)),new Uint8Array([2]));
 if(message.length>3800)throw Error('Push payload too large');
 const cipher=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv:nonce},key,message));
 const header=new Uint8Array(21);header.set(salt);new DataView(header.buffer).setUint32(16,4096);header[20]=pub.length;
 return concat(header,pub,cipher);
}
export async function vapid(c,endpoint,now){
 const head=b64(encode(JSON.stringify({typ:'JWT',alg:'ES256'}))),body=b64(encode(JSON.stringify({aud:new URL(endpoint).origin,exp:Math.floor(now/1000)+43200,sub:'https://kkieren999.github.io/FuelTiming/'})));
 const key=await crypto.subtle.importKey('jwk',c.privateJwk,{name:'ECDSA',namedCurve:'P-256'},false,['sign']);
 const sig=await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},key,encode(head+'.'+body));
 return 'vapid t='+head+'.'+body+'.'+b64(sig)+',k='+c.publicKey;
}
async function seal(c,s){
 const iv=crypto.getRandomValues(new Uint8Array(12)),key=await crypto.subtle.importKey('raw',un64(c.storageKey),'AES-GCM',false,['encrypt']);
 return b64(concat(iv,new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},key,encode(JSON.stringify(s))))));
}
async function open(c,value){
 const a=un64(value),key=await crypto.subtle.importKey('raw',un64(c.storageKey),'AES-GCM',false,['decrypt']);
 return JSON.parse(decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:a.slice(0,12)},key,a.slice(12))));
}
export async function sendPush(c,s,payload,now,request=fetch){
 if(!trustedEndpoint(s.endpoint))return 'gone';
 try{const r=await request(s.endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),
 headers:{Authorization:await vapid(c,s.endpoint,now),'Content-Encoding':'aes128gcm','Content-Type':'application/octet-stream',TTL:'1800',Urgency:'normal'},body:await encryptPush(s,payload)});
 return r.ok?'accepted':r.status===404||r.status===410?'gone':'failed';
 }catch{return 'failed'}
}
function fresh(record,now){return record&&feedValidity(record.checked_at,record.catalogue_at,now)>0}
function validLive(s,checked){
 return !!s&&s.lat>=-27.6&&s.lat<=-27.35&&s.lng>=152.92&&s.lng<=153.16&&Number.isInteger(s.tenths)&&s.tenths>=500&&s.tenths<=5000&&typeof s.reportedAt==='number'&&s.reportedAt<=checked&&checked-s.reportedAt<=30*DAY;
}
async function boundedJSON(response,max){
 if(!response.body)throw Error('missing body');
 const reader=response.body.getReader(),parts=[];let n=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;n+=value.length;if(n>max){await reader.cancel();throw Error('large body')}parts.push(value)}return JSON.parse(decode(concat(...parts)))}finally{reader.releaseLock()}
}
export async function forecastFor(db,grade,id,now,request=fetch,cache=new Map()){
 if(!['E10','U91'].includes(grade)||!/^\d{1,15}$/.test(id))return null;
 let record=cache.get(grade);if(!record){record=await db.prepare('SELECT checked_at,catalogue_at,items FROM live_display WHERE grade=?').bind(grade).first();if(record){record={...record,items:JSON.parse(record.items)};cache.set(grade,record)}}
 if(!fresh(record,now))return null;
 const items=record.items,live=items.find(s=>s.id===id),checked=record.checked_at;if(!validLive(live,checked))return null;
 try{const {livePrediction:f}=await readLearning(db,grade,id,items,checked,now);
 if(f&&f.stationId===id&&f.grade===grade&&f.checkedAt===checked&&f.tenths===live.tenths&&f.riseProbability?.length===5&&f.riseProbability.every(x=>finite(x,1)))return {rise:f.riseProbability,model:'adaptive'};
 }catch{/* original reference is still eligible */}
 const url=ROOT+'alert-reference/v1/'+grade+'/'+id+'.json';
 try{const r=await request(url,{redirect:'error',signal:AbortSignal.timeout(7000),cf:{cacheEverything:true,cacheTtl:3600}});if(!r.ok)return null;
 const a=await boundedJSON(r,150000);if(a.grade!==grade||a.id!==id||!Array.isArray(a.cohort)||a.cohort.length>1500||!Array.isArray(a.examples)||a.examples.length>365||!Number.isFinite(a.lat)||!Number.isFinite(a.lng)||Math.abs(a.lat-live.lat)>.015||Math.abs(a.lng-live.lng)>.015||!Number.isInteger(a.minCoverage)||a.minCoverage<50) return null;
 const end=Date.parse(a.end)+DAY-AEST,start=Date.parse(a.start),today=Math.floor((checked+AEST)/DAY);
 if(!Number.isFinite(end)||!Number.isFinite(start)||checked<=end||checked-end>90*DAY)return null;
 const cohort=new Set(a.cohort),seen=new Set(),values=[];
 for(const s of items){if(cohort.has(s.id)&&!seen.has(s.id)&&validLive(s,checked)){seen.add(s.id);values.push(s.tenths/10)}}
 const m=marketStats(values);if(!m||m.count<a.minCoverage)return null;
 const first=today-Math.round(start/DAY)-365;
 const examples=a.examples.filter(e=>Array.isArray(e)&&e.length===10&&e.every(Number.isFinite)&&e[0]>=first).map(e=>{
 const d=e.slice(5);return {day:e[0],feature:e.slice(1,5),deltas:d,rises:d.map((_,i)=>d.slice(0,i+1).some(x=>x>=10-1e-9)),savings:d.map((_,i)=>d.slice(0,i+1).some(x=>x<=-3+1e-9))};
 });
 const f=estimate(examples,live.tenths/10,m);return f&&f.riseProbability.every(x=>finite(x,1))?{rise:f.riseProbability,model:'historical'}:null;
 }catch{return null}
}
const details=r=>({station:r.station,grade:r.grade,horizon:r.horizon,threshold:r.threshold,checkedAt:r.checked_at,risk:r.risk,lastAccepted:r.last_accepted});
const preference=x=>typeof x.station==='string'&&/^\d{1,15}$/.test(x.station)&&['E10','U91'].includes(x.grade)&&Number.isInteger(x.horizon)&&x.horizon>=1&&x.horizon<=5&&[20,35,50].includes(x.threshold);
export async function pushApi(request,env,now,json,transport=fetch){
 const c=config(env),db=env.DB;if(!c)return json({state:'off'},503);
 if(request.method==='GET')return json({state:'ready',publicKey:c.publicKey});
 if(request.method!=='POST')return json({state:'invalid'},405);
 if(!(request.headers.get('content-type')||'').startsWith('application/json'))return json({state:'invalid'},415);
 let b;try{b=await boundedJSON(request,4096)}catch{return json({state:'invalid'},400)}
 if(!b||!['status','save','remove','test'].includes(b.action))return json({state:'invalid'},400);
 const s=await validateSubscription(b.subscription);if(!s)return json({state:'invalid'},400);
 const id=await hash(JSON.stringify(s)),eid=await hash(s.endpoint);
 const get=()=>db.prepare('SELECT * FROM push_devices WHERE id=?').bind(id).first();
 if(b.action==='status'){const row=await get();return json({state:row?'enabled':'disabled',...(row?{settings:details(row)}:{})})}
 if(b.action==='remove'){await db.prepare('DELETE FROM push_devices WHERE id=?').bind(id).run();return json({state:'disabled'})}
 if(b.action==='save'){
 if(!preference(b))return json({state:'invalid'},400);
 // Confirm a real, currently usable forecast; never accept a client-supplied probability.
 const f=await forecastFor(db,b.grade,b.station,now,transport);if(!f)return json({state:'no_forecast'},409);
 try{const sEncrypted=await seal(c,s);const write=await db.prepare(`INSERT INTO push_devices (id,endpoint_id,subscription,station,grade,horizon,threshold,created_at)
 SELECT ?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM push_devices)<? OR EXISTS(SELECT 1 FROM push_devices WHERE id=?)
 ON CONFLICT(id) DO UPDATE SET subscription=excluded.subscription,
 latched=CASE WHEN station=excluded.station AND grade=excluded.grade AND horizon=excluded.horizon AND threshold=excluded.threshold THEN latched ELSE 0 END,
 checked_at=CASE WHEN station=excluded.station AND grade=excluded.grade AND horizon=excluded.horizon AND threshold=excluded.threshold THEN checked_at ELSE 0 END,
 risk=CASE WHEN station=excluded.station AND grade=excluded.grade AND horizon=excluded.horizon AND threshold=excluded.threshold THEN risk ELSE NULL END,
 station=excluded.station,grade=excluded.grade,horizon=excluded.horizon,threshold=excluded.threshold`).bind(id,eid,sEncrypted,b.station,b.grade,b.horizon,b.threshold,now,CAP,id).run();
 if(!write.meta.changes)return json({state:'capacity'},503);
 }catch{return json({state:'conflict'},409)}
 return json({state:'enabled',settings:details(await get())});
 }
 const row=await get();if(!row)return json({state:'disabled'},409);
 const day=Math.floor(now/DAY);
 const lease=await db.prepare('UPDATE push_devices SET last_test=?,test_day=?,test_count=CASE WHEN test_day=? THEN test_count+1 ELSE 1 END WHERE id=? AND last_test<=? AND (test_day<>? OR test_count<3)').bind(now,day,day,id,now-MIN,day).run();
 if(!lease.meta.changes)return json({state:'test_limit'},429);
 const budget=await db.prepare('INSERT INTO push_test_budget(day,count) VALUES(?,1) ON CONFLICT(day) DO UPDATE SET count=count+1 WHERE count<30').bind(day).run();
 if(!budget.meta.changes)return json({state:'test_limit'},429);
 const result=await sendPush(c,s,{kind:'test',station:row.station,grade:row.grade,expires:now+30*MIN},now,transport);
 if(result==='gone')await db.prepare('DELETE FROM push_devices WHERE id=?').bind(id).run();
 return json({state:result},result==='accepted'?200:result==='gone'?410:503);
}
export function alertDecision(row,prob,now){
 if(!finite(prob,1))return 'unknown';
 if(prob*100<row.threshold-5)return 'rearm';
 return prob*100>=row.threshold&&!row.latched&&(!row.last_alert||now-row.last_alert>=DAY)?'send':'hold';
}
export async function scanAlerts(env,now=Date.now(),transport=fetch){
 const c=config(env);if(!c||env.PUBLIC_LIVE!=='1'||!env.QLD_NOTICES?.trim())return;
 const year=new Date(now+AEST).getUTCFullYear();if(!env.QLD_NOTICES.includes('['+year+']')&&!env.QLD_NOTICES.includes(' '+year+'.'))return;
 const db=env.DB,cache=new Map(),forecasts=new Map();
 const pending=await db.prepare('SELECT * FROM push_devices WHERE checked_at<=? ORDER BY checked_at,id LIMIT ?').bind(now-4*MIN,BATCH).all();
 for(const row of pending.results){
 try{
 const lease=await db.prepare('UPDATE push_devices SET checked_at=?,risk=NULL WHERE id=? AND checked_at=?').bind(now,row.id,row.checked_at).run();if(!lease.meta.changes)continue;
 const key=row.grade+':'+row.station;if(!forecasts.has(key))forecasts.set(key,await forecastFor(db,row.grade,row.station,now,transport,cache));
 const p=forecasts.get(key)?.rise[row.horizon-1];const decision=alertDecision(row,p,now);
 if(decision==='unknown')continue;
 await db.prepare('UPDATE push_devices SET risk=? WHERE id=? AND checked_at=?').bind(Math.round(p*100),row.id,now).run();
 if(decision==='rearm'){await db.prepare('UPDATE push_devices SET latched=0 WHERE id=? AND checked_at=?').bind(row.id,now).run();continue}
 if(decision!=='send')continue;
 // Claim before networking: if delivery is uncertain, never send a duplicate.
 const claim=await db.prepare('UPDATE push_devices SET latched=1,last_alert=? WHERE id=? AND checked_at=? AND latched=0 AND last_alert=?').bind(now,row.id,now,row.last_alert).run();
 if(!claim.meta.changes)continue;
 const s=await open(c,row.subscription);
 const result=await sendPush(c,s,{kind:'rise',station:row.station,grade:row.grade,horizon:row.horizon,risk:Math.round(p*100),expires:now+30*MIN},now,transport);
 if(result==='gone')await db.prepare('DELETE FROM push_devices WHERE id=?').bind(row.id).run();
 else if(result==='accepted')await db.prepare('UPDATE push_devices SET last_accepted=? WHERE id=?').bind(now,row.id).run();
 }catch{/* keep individual device failures isolated; no subscription data logged */}
 }
 await db.prepare('DELETE FROM push_test_budget WHERE day<?').bind(Math.floor(now/DAY)-2).run();
}
