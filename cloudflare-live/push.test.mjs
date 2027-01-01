import test from 'node:test';
import assert from 'node:assert/strict';
import {createDecipheriv,createECDH,hkdfSync,createPublicKey,verify} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {b64,un64,encryptPush,vapid,validateSubscription,trustedEndpoint,alertDecision,pushApi,scanAlerts,forecastFor} from './live-push.mjs';
import {prepareArchive,examplesFor,predictLive} from './performance-original.mjs';
const DAY=86400000,now=Date.parse('2026-12-01T04:00:00Z');
async function fixture(){
 const vap=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
 const c={privateJwk:await crypto.subtle.exportKey('jwk',vap.privateKey),publicKey:b64(await crypto.subtle.exportKey('raw',vap.publicKey)),storageKey:b64(crypto.getRandomValues(new Uint8Array(32)))};
 const user=createECDH('prime256v1');user.generateKeys();
 const s={endpoint:'https://fcm.googleapis.com/wp/fictional-test-token',keys:{p256dh:b64(user.getPublicKey()),auth:b64(crypto.getRandomValues(new Uint8Array(16)))}};
 return {c,user,s};
}
test('Web Push record decrypts independently and VAPID signature verifies',async()=>{
 const {c,user,s}=await fixture(),payload={kind:'test',expires:now+1000};
 const result=Buffer.from(await encryptPush(s,payload)),salt=result.subarray(0,16),size=result.readUInt32BE(16),keyLength=result[20],sender=result.subarray(21,21+keyLength);
 assert.equal(size,4096);assert.equal(keyLength,65);
 const ikm=hkdfSync('sha256',user.computeSecret(sender),un64(s.keys.auth),Buffer.concat([Buffer.from('WebPush: info\0'),user.getPublicKey(),sender]),32);
 const cek=hkdfSync('sha256',ikm,salt,Buffer.from('Content-Encoding: aes128gcm\0'),16),nonce=hkdfSync('sha256',ikm,salt,Buffer.from('Content-Encoding: nonce\0'),12);
 const cipher=result.subarray(21+keyLength),d=createDecipheriv('aes-128-gcm',Buffer.from(cek),Buffer.from(nonce));d.setAuthTag(cipher.subarray(-16));
 const plain=Buffer.concat([d.update(cipher.subarray(0,-16)),d.final()]);
 assert.equal(plain.at(-1),2);assert.deepEqual(JSON.parse(plain.subarray(0,-1)),payload);
 const auth=await vapid(c,s.endpoint,now),[token,key]=auth.slice(8).split(',k=');
 assert.equal(key,c.publicKey);const [head,body,sig]=token.split('.');
 assert.equal(JSON.parse(Buffer.from(body,'base64url')).aud,'https://fcm.googleapis.com');
 assert(verify('sha256',Buffer.from(head+'.'+body),{key:createPublicKey({key:c.privateJwk,format:'jwk'}),dsaEncoding:'ieee-p1363'},Buffer.from(sig,'base64url')));
 assert.deepEqual(await validateSubscription(s),s);
 for(const endpoint of ['http://fcm.googleapis.com/wp/abc','https://fcm.googleapis.com.evil.test/wp/abc','https://fcm.googleapis.com:123/wp/abc','https://127.0.0.1/test','https://user@fcm.googleapis.com/wp/abc','https://fcm.googleapis.com/wp/abc#x'])assert.equal(trustedEndpoint(endpoint),false);
 assert.equal(await validateSubscription({...s,keys:{...s.keys,p256dh:b64(new Uint8Array(65))}}),null);
});
test('alert hysteresis, invalid forecasts and 24-hour suppression',()=>{
 const row={threshold:35,latched:0,last_alert:0};
 assert.equal(alertDecision(row,.35,now),'send');assert.equal(alertDecision(row,.34,now),'hold');assert.equal(alertDecision({...row,latched:1},.31,now),'hold');assert.equal(alertDecision({...row,latched:1},.29,now),'rearm');assert.equal(alertDecision(row,null,now),'unknown');assert.equal(alertDecision({...row,last_alert:now-DAY+1},.8,now),'hold');assert.equal(alertDecision({...row,last_alert:now-DAY},.8,now),'send');
});
const archive=JSON.parse(gunzipSync(readFileSync(new URL('../data/brisbane.json.gz',import.meta.url))));
function buildFixture(){
 const a=prepareArchive(archive,'E10');
 // Try actual historical snapshot prices, selecting a genuine model result.
 for(let offset=0;offset<60;offset++){
  const sites=[...a.stations.values()].map(s=>({id:s.id,lat:s.lat,lng:s.lng,tenths:s.prices.E10[a.length-1-offset]==null?null:Math.round(s.prices.E10[a.length-1-offset]*10),reportedAt:now-1000}));
  for(const s of sites){const f=predictLive(a,sites,s.id,now);if(f&&f.riseProbability[4]>=.20){const h=a.stations.get(s.id),reference={grade:'E10',id:s.id,lat:h.lat,lng:h.lng,start:a.start,end:a.end,minCoverage:a.minCoverage,cohort:[...a.stations.keys()],examples:examplesFor(a,s.id).filter(e=>e.day>=a.length-365).map(e=>[e.day,...e.feature,...e.deltas])};return {sites,id:s.id,reference,f}}}
 }
 throw Error('no historical high-risk fixture');
}
test('same historical prediction, opt-in, encrypted storage, test, send, deduplicate, remove',async()=>{
 const {c,s}=await fixture(),{sites,id,reference,f}=buildFixture();
 const sql=new DatabaseSync(':memory:');for(const schema of ['public-schema.sql','learning-schema.sql','push-schema.sql'])sql.exec(readFileSync(new URL('./'+schema,import.meta.url),'utf8'));
 sql.prepare('INSERT INTO live_display(grade,checked_at,catalogue_at,items,close_json,median,price_count) VALUES(?,?,?,?,?,?,?)').run('E10',now-1000,now-1000,JSON.stringify(sites),'{}',1800,sites.length);
 const db={prepare:q=>({bind:(...args)=>({first:async()=>sql.prepare(q).get(...args),all:async()=>({results:sql.prepare(q).all(...args)}),run:async()=>({meta:{changes:Number(sql.prepare(q).run(...args).changes)}})})})};
 const env={DB:db,PUSH_CONFIG:JSON.stringify(c),PUBLIC_LIVE:'1',QLD_NOTICES:'Test notice [2026]'};
 let sent=0;const transport=async(url,options)=>{if(String(url).startsWith('https://kkieren999.github.io/')){assert(String(url).endsWith('/'+id+'.json'));return Response.json(reference)}assert.equal(url,s.endpoint);assert.equal(options.redirect,'error');assert.equal(options.headers['Content-Encoding'],'aes128gcm');assert(options.body.length>100);sent++;return new Response(null,{status:201})};
 const forecast=await forecastFor(db,'E10',id,now,transport);assert.ok(forecast);for(let i=0;i<5;i++)assert(Math.abs(forecast.rise[i]-f.riseProbability[i])<1e-10);
 const post=async(action,more={})=>{const response=await pushApi(new Request('https://example.test/api/push',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action,subscription:s,...more})}),env,now,(body,status=200)=>Response.json(body,{status}),transport);return response.json()};
 assert.equal((await post('status')).state,'disabled');
 assert.equal((await post('save',{station:id,grade:'E10',horizon:5,threshold:20})).state,'enabled');
 assert.equal((await post('status')).settings.station,id);
 const encrypted=sql.prepare('SELECT subscription FROM push_devices').get().subscription;assert(!encrypted.includes('https://'));assert(!encrypted.includes(s.keys.auth));
 assert.equal((await post('test')).state,'accepted');assert.equal((await post('test')).state,'test_limit');assert.equal(sent,1);
 await scanAlerts(env,now,transport);assert.equal(sent,2);
 await scanAlerts(env,now+5*60000,transport);assert.equal(sent,2);
 assert(sql.prepare('SELECT last_accepted FROM push_devices').get().last_accepted===now);
 assert.equal((await post('save',{station:id,grade:'E10',horizon:5,threshold:20})).state,'enabled');
 await scanAlerts(env,now+10*60000,transport);assert.equal(sent,2);
 assert.equal((await post('remove')).state,'disabled');assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM push_devices').get().n,0);
 assert.equal(await forecastFor(db,'E10',id,now+30*60000,transport),null);
});
