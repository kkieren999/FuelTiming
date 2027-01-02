import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { CATALOGUE_MAX_AGE, CATALOGUE_REFRESH_INTERVAL, CATALOGUE_RETRY_DELAY, feedValidity } from './feed-policy.mjs';
import { readFileSync } from 'node:fs';
import { catalogueIndex, timestamp, inspectPrices, splitPayload, sync } from './worker.mjs';
import seed from './learning-seed.mjs';
import { panelFor, originalForecast, originForecasts, scoreOrigin, trackPerformance, readPerformance } from './performance.mjs';
import { marketStats, prepareArchive, predictLive } from './performance-original.mjs';
import { gunzipSync } from 'node:zlib';
import { learnDay, statusOf, trainGrade, readLearning } from './learning.mjs';
import { gradeFor, displayCatalogue, displayQuotes, displayWrites, projectBoard, parseFilters, servePublic, brisbaneDay } from './public-board.mjs';

const now = Date.now();
const when = new Date(now - 5000).toISOString();
const site = { S: 123, N: 'Test station', Lat: -27.5, Lng: 153, G3: 1 };
const fuel = { FuelId: 7, Name: 'Unleaded 91' };
const quote = { SiteId: 123, FuelId: 7, Price: 1699, TransactionDateUtc: when };
const TOKEN = '00000000-0000-4000-8000-000000000000'; // fictional test value

function makeDB() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('./public-schema.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('./learning-schema.sql', import.meta.url), 'utf8'));
  db.exec(readFileSync(new URL('./performance-schema.sql', import.meta.url), 'utf8'));
  function prepare(sql, params = []) {
    return {
      bind: (...args) => prepare(sql, args),
      run: async () => run(),
      first: async () => db.prepare(sql).get(...params),
      all: async () => ({ results: db.prepare(sql).all(...params) }),
      runSync: run,
    };
    function run() { const r = db.prepare(sql).run(...params); return { meta: { changes: Number(r.changes) } }; }
  }
  return { prepare, async batch(statements) {
    db.exec('BEGIN');
    try { const result = statements.map(s => s.runSync()); db.exec('COMMIT'); return result; }
    catch (e) { db.exec('ROLLBACK'); throw e; }
  }};
}

test('catalogue and quotes are validated; stockouts are not normal prices', () => {
  const c = catalogueIndex([site, { ...site, S: 999, G3: 2 }], [fuel]);
  assert.deepEqual(c, { sites: [123], fuels: [7] });
  const s = inspectPrices([quote, { ...quote, SiteId: 999 }, quote], c, now);
  assert.equal(s.count, 1); assert.equal(s.invalid, 1); assert.equal(s.stockouts, 0);
  assert.equal(inspectPrices([{ ...quote, Price: 9999 }], c, now).stockouts, 1);
  assert.throws(() => inspectPrices([quote, { ...quote, Price: 1800 }], c, now));
  assert.throws(() => inspectPrices([quote], c, now, 5));
  assert.throws(() => inspectPrices([{ ...quote, Price: 1 }], c, now));
});

test('timestamps without timezone are UTC, impossible dates rejected', () => {
  assert.equal(timestamp('2026-12-31 12:00:00'), Date.parse('2026-12-31T12:00:00Z'));
  assert.equal(timestamp('2026-02-30 12:00:00'), NaN);
});

test('split UTF-16 without splitting surrogate pairs', () => {
  const value = 'a'.repeat(249999) + '??' + 'z';
  const chunks = splitPayload(value);
  assert.equal(chunks.join(''), value);
  assert.doesNotMatch(chunks[0], /[\uD800-\uDBFF]$/);
});

test('successful first sync, poll lease and latest snapshot', async () => {
  const db = makeDB(), paths = [];
  const request = async (url, options) => {
    assert.equal(new URL(url).hostname, 'fppdirectapi-prod.fuelpricesqld.com.au');
    assert.equal(options.headers.Authorization, 'FPDAPI SubscriberToken=' + TOKEN);
    const p = new URL(url).pathname; paths.push(p);
    const payloads = {
      '/Subscriber/GetCountryBrands': { Brands: [{ BrandId: 1, Name: 'Test' }] },
      '/Subscriber/GetCountryGeographicRegions': { GeographicRegions: [{ GeoRegionLevel: 1, GeoRegionId: 2, Name: 'Test' }] },
      '/Subscriber/GetCountryFuelTypes': { Fuels: [fuel] },
      '/Subscriber/GetFullSiteDetails': { S: [site] },
      '/Price/GetSitesPrices': { SitePrices: [quote] },
    };
    return Response.json(payloads[p]);
  };
  assert.equal(await sync({ DB: db, QLD_FUEL_TOKEN: TOKEN }, now, request), 'ready');
  assert.equal(paths.length, 5);
  const status = await db.prepare('SELECT * FROM sync_status').first();
  assert.equal(status.state, 'ready'); assert.equal(status.price_count, 1); assert.equal(status.station_count, 1);
  assert.equal(await sync({ DB: db, QLD_FUEL_TOKEN: TOKEN }, now + 100, request), 'skipped');
  assert.equal(await sync({ DB: db, QLD_FUEL_TOKEN: TOKEN }, now + 300000, request, true), 'skipped');
  assert.equal(await sync({ DB: db, QLD_FUEL_TOKEN: TOKEN }, now + 300000, request), 'ready');
  assert.equal(paths.length, 6);
});

test('authentication failure stops automatic upstream calls', async () => {
  const db = makeDB(); let calls = 0;
  const request = async () => { calls++; return new Response('', { status: 401 }); };
  assert.equal(await sync({ DB: db, QLD_FUEL_TOKEN: TOKEN }, now, request), 'auth_error');
  assert.equal(calls, 4);
  assert.equal(await sync({ DB: db, QLD_FUEL_TOKEN: TOKEN }, now + 300000, request), 'skipped');
  assert.equal((await db.prepare('SELECT error_code FROM sync_status').first()).error_code, 'http_401');
});

function testFeed(failCatalogue=null){
 const paths=[];
 const request=async(url)=>{
  const path=new URL(url).pathname;paths.push(path);
  if(path!=='/Price/GetSitesPrices'&&failCatalogue){const failure=failCatalogue(path);if(failure)throw failure}
  const payloads={
    '/Subscriber/GetCountryBrands':{Brands:[{BrandId:1,Name:'Test'}]},
    '/Subscriber/GetCountryGeographicRegions':{GeographicRegions:[{GeoRegionLevel:1,GeoRegionId:2,Name:'Test'}]},
    '/Subscriber/GetCountryFuelTypes':{Fuels:[fuel]},
    '/Subscriber/GetFullSiteDetails':{S:[site]},
    '/Price/GetSitesPrices':{SitePrices:[quote]},
  };
  return Response.json(payloads[path]);
 };
 return {paths,request};
}
const PRICE_PATH='/Price/GetSitesPrices';
const TIMEOUT=()=>new DOMException('The operation timed out','TimeoutError');
async function agedDB(age,attemptAge=age){
 const db=makeDB(),env={DB:db,QLD_FUEL_TOKEN:TOKEN};
 assert.equal(await sync(env,now,testFeed().request),'ready');
 const ageAt=now-age;
 await db.prepare('UPDATE sync_status SET catalogue_at=?,catalogue_attempt=?,last_attempt=? WHERE id=1').bind(ageAt,now-attemptAge,now-300000).run();
 // Age the existing metadata without inventing new prices or changing identities.
 await db.prepare("UPDATE snapshots SET checked_at=? WHERE kind<>'prices'").bind(ageAt).run();
 return {db,env,ageAt};
}
test('catalogue timeout does not interrupt validated live price polls or stamp stale metadata as fresh',async()=>{
 const {db,env,ageAt}=await agedDB(CATALOGUE_REFRESH_INTERVAL+300000);
 const {paths,request}=testFeed(TIMEOUT);
 assert.equal(await sync(env,now,request),'ready');
 assert.equal(paths.length,5);assert.equal(paths.at(-1),PRICE_PATH);
 const status=await db.prepare('SELECT * FROM sync_status').first();
 assert.equal(status.catalogue_at,ageAt);assert.equal(status.catalogue_error_code,'upstream_timeout');assert(status.catalogue_failure_at>0);
 assert.equal(status.error_code,null);assert(status.last_success>=now);assert.equal(status.price_count,1);
 const row=await db.prepare("SELECT checked_at,catalogue_at,items FROM live_display WHERE grade='U91'").first();
 assert.equal(row.catalogue_at,ageAt);assert.equal(JSON.parse(row.items)[0].tenths,quote.Price);
 const board=projectBoard(JSON.parse(row.items),parseFilters(new URLSearchParams({station:'123',grade:'U91'})),row.checked_at,row.catalogue_at,row.checked_at,'Test notice',null);
 assert.equal(board.state,'ready');assert.equal(board.catalogueDelayed,true);
 const next=testFeed(TIMEOUT);
 assert.equal(await sync(env,now+300000,next.request),'ready');
 assert.deepEqual(next.paths,[PRICE_PATH]);assert.equal((await db.prepare('SELECT catalogue_error_code FROM sync_status').first()).catalogue_error_code,'upstream_timeout');
});
test('prior failed catalogue retry does not prevent price polling, but truly expired metadata fails closed',async()=>{
 const {db,env,ageAt}=await agedDB(CATALOGUE_REFRESH_INTERVAL+300000,300000);
 const request=testFeed();
 assert.equal(await sync(env,now,request.request),'ready');
 assert.deepEqual(request.paths,[PRICE_PATH]);assert.equal((await db.prepare('SELECT catalogue_at FROM sync_status').first()).catalogue_at,ageAt);
 await db.prepare('UPDATE sync_status SET catalogue_at=?,last_attempt=? WHERE id=1').bind(now-CATALOGUE_MAX_AGE,now-300000).run();
 const expired=testFeed();assert.equal(await sync(env,now+300000,expired.request),'feed_error');assert.equal(expired.paths.length,0);
 assert.equal((await db.prepare('SELECT error_code FROM sync_status').first()).error_code,'catalogue_expired');
 assert.equal(feedValidity(now,now-CATALOGUE_MAX_AGE,now),0);
 assert.equal(feedValidity(now-30*60000,now-CATALOGUE_REFRESH_INTERVAL,now),0);
 assert(feedValidity(now,now-CATALOGUE_REFRESH_INTERVAL-1000,now)>0);
});
test('catalogue recovery clears only catalogue error and restores the true timestamp',async()=>{
 const {db,env,ageAt}=await agedDB(CATALOGUE_REFRESH_INTERVAL+300000);
 await db.prepare("UPDATE sync_status SET catalogue_error_code='upstream_timeout',catalogue_failure_at=? WHERE id=1").bind(ageAt+5000).run();
 const good=testFeed();assert.equal(await sync(env,now,good.request),'ready');assert.equal(good.paths.length,5);
 const status=await db.prepare('SELECT * FROM sync_status').first();
 assert(status.catalogue_at>ageAt);assert.equal(status.catalogue_error_code,null);assert.equal(status.catalogue_failure_at,0);
});
test('auth denial takes precedence over simultaneous catalogue timeout; do not call prices',async()=>{
 const {db,env}=await agedDB(CATALOGUE_REFRESH_INTERVAL+300000);
 const f=testFeed(TIMEOUT);
 const request=async(url,options)=>new URL(url).pathname==='/Subscriber/GetCountryFuelTypes'?new Response('',{status:401}):f.request(url,options);
 assert.equal(await sync(env,now,request),'auth_error');
 assert(!f.paths.includes(PRICE_PATH));
 const status=await db.prepare('SELECT * FROM sync_status').first();assert.equal(status.error_code,'http_401');assert.equal(status.catalogue_error_code,'http_401');
 assert.equal(await sync(env,now+300000,request),'skipped');
});

test('a partial catalogue failure gets one delayed retry of only the failed endpoint',async()=>{
 const {db,env}=await agedDB(CATALOGUE_REFRESH_INTERVAL+300000);
 const missing='/Subscriber/GetFullSiteDetails',partial=testFeed(p=>p===missing?TIMEOUT():null);
 assert.equal(await sync(env,now,partial.request),'ready');
 assert.equal(partial.paths.length,5);
 const failed=await db.prepare('SELECT * FROM sync_status').first();
 assert(failed.catalogue_retry_at>=now+CATALOGUE_RETRY_DELAY);
 assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM snapshots WHERE kind LIKE 'catalogue-pending-%'").first()).n,3);
 const before=testFeed();assert.equal(await sync(env,now+5*60000,before.request),'ready');assert.deepEqual(before.paths,[PRICE_PATH]);
 const recovery=testFeed();assert.equal(await sync(env,failed.catalogue_retry_at,recovery.request),'ready');assert.deepEqual(recovery.paths,[missing,PRICE_PATH]);
 const recovered=await db.prepare('SELECT * FROM sync_status').first();
 assert.equal(recovered.catalogue_error_code,null);assert.equal(recovered.catalogue_retry_at,0);
 assert.equal(recovered.catalogue_at,Math.min(Date.now(),failed.catalogue_attempt));
 assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM snapshots WHERE kind LIKE 'catalogue-pending-%'").first()).n,0);
 assert.equal((await db.prepare("SELECT checked_at FROM snapshots WHERE kind='brands'").first()).checked_at,recovered.catalogue_at);
 const routine=testFeed();assert.equal(await sync(env,failed.catalogue_retry_at+300000,routine.request),'ready');assert.deepEqual(routine.paths,[PRICE_PATH]);
});
test('a failed recovery is consumed, with no extra early retry',async()=>{
 const {db,env}=await agedDB(CATALOGUE_REFRESH_INTERVAL+300000);
 const first=testFeed(TIMEOUT);assert.equal(await sync(env,now,first.request),'ready');
 const failed=await db.prepare('SELECT * FROM sync_status').first();
 assert(failed.catalogue_retry_at>=now+CATALOGUE_RETRY_DELAY);
 const again=testFeed(TIMEOUT);assert.equal(await sync(env,failed.catalogue_retry_at,again.request),'ready');assert.equal(again.paths.length,5);
 const exhausted=await db.prepare('SELECT * FROM sync_status').first();assert.equal(exhausted.catalogue_retry_at,0);
 const later=testFeed();assert.equal(await sync(env,failed.catalogue_retry_at+3600000,later.request),'ready');assert.deepEqual(later.paths,[PRICE_PATH]);
 assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM snapshots WHERE kind LIKE 'catalogue-pending-%'").first()).n,0);
});
test('provider Retry-After delays recovery and rate limiting does not trigger recovery',async()=>{
 const {db,env}=await agedDB(CATALOGUE_REFRESH_INTERVAL+300000);
 const all=testFeed(),blocked=async(url,options)=>new URL(url).pathname==='/Subscriber/GetCountryBrands'?new Response('',{status:503,headers:{'Retry-After':'7200'}}):all.request(url,options);
 assert.equal(await sync(env,now,blocked),'ready');
 const failed=await db.prepare('SELECT * FROM sync_status').first();
 assert(failed.catalogue_retry_at>=now+7200000);
 const early=testFeed();assert.equal(await sync(env,now+CATALOGUE_RETRY_DELAY,early.request),'ready');assert.deepEqual(early.paths,[PRICE_PATH]);
 const other=await agedDB(CATALOGUE_REFRESH_INTERVAL+300000),normal=testFeed();
 const limited=async(url,options)=>new URL(url).pathname==='/Subscriber/GetCountryBrands'?new Response('',{status:429}):normal.request(url,options);
 assert.equal(await sync(other.env,now,limited),'feed_error');
 const status=await other.db.prepare('SELECT * FROM sync_status').first();
 assert.equal(status.catalogue_retry_at,0);assert.equal(status.catalogue_error_code,'http_429');assert(!normal.paths.includes(PRICE_PATH));
});
test('initial outage schedules recovery without serving an unvalidated directory',async()=>{
 const db=makeDB(),env={DB:db,QLD_FUEL_TOKEN:TOKEN},first=testFeed(TIMEOUT);
 assert.equal(await sync(env,now,first.request),'feed_error');assert.equal(first.paths.length,4);
 const failed=await db.prepare('SELECT * FROM sync_status').first();
 assert.equal(failed.catalogue_at,0);assert(failed.catalogue_retry_at>=now+CATALOGUE_RETRY_DELAY);
 const recovery=testFeed();assert.equal(await sync(env,failed.catalogue_retry_at,recovery.request),'ready');
 assert.equal(recovery.paths.length,5);
 assert.equal((await db.prepare('SELECT catalogue_retry_at FROM sync_status').first()).catalogue_retry_at,0);
});

test('only exact supported fuel grades are mapped and live board labels are factual', () => {
  assert.equal(gradeFor('e10'),'E10');assert.equal(gradeFor('Premium Unleaded 95'),'P95');
  assert.equal(gradeFor('Diesel/Premium Diesel'),null);assert.equal(gradeFor('ULSD'),null);
  const cat=displayCatalogue([{BrandId:1,Name:'Test'}],[],[fuel],[site]);
  const grade=displayQuotes([quote],cat,now).find(x=>x.grade==='U91');
  const filters=parseFilters(new URLSearchParams({station:'123',grade:'U91',dashboard:'1'}));
  const board=projectBoard(grade.items,filters,now,now,now+1000,'test notice',null);
  assert.equal(board.source,'qld');assert.equal(board.selected.tenths,1699);assert.equal(board.sites.length,1);assert.equal(board.validForMs,1799000);
  assert.equal(projectBoard(grade.items,filters,now,now,now+1_800_000,'notice').state,'stale');
  assert.equal(projectBoard(grade.items,filters,now,now,now+1000,'').state,'unavailable');
});

test('public board is gated by publisher toggle, notice, origin, and rate limiter', async()=>{
  const db=makeDB(),cat=displayCatalogue([],[],[fuel],[site]),display=displayQuotes([quote],cat,now);
  await db.batch(displayWrites(db,display,now,now,null));
  const url='https://fuel.example/api/prices?station=123&grade=U91&dashboard=1',origin='https://kkieren999.github.io';
  const env={DB:db,PUBLIC_ORIGIN:origin,PUBLIC_LIVE:'1',QLD_NOTICES:`Test notice [${new Date(now+36_000_000).getUTCFullYear()}]`,PRICE_RATE_LIMIT:{limit:async()=>({success:true})}};
  const req=()=>new Request(url,{headers:{Origin:origin,'CF-Connecting-IP':'192.0.2.1'}});
  assert.equal((await servePublic(new Request(url),env,now)).status,403);
  assert.equal((await servePublic(req(),{...env,PUBLIC_LIVE:'0'},now)).status,503);
  assert.equal((await servePublic(req(),{...env,QLD_NOTICES:''},now)).status,503);
  assert.equal((await servePublic(req(),{...env,PRICE_RATE_LIMIT:{limit:async()=>({success:false})}},now)).status,429);
  const res=await servePublic(req(),env,now+1000);
  assert.equal(res.status,200);assert.equal(res.headers.get('Access-Control-Allow-Origin'),origin);assert.equal((await res.json()).selected.tenths,1699);
  assert.equal((await servePublic(req(),env,now+1_800_000)).status,503);
});

test('daily history preserves only validated prior-day close near midnight',async()=>{
  const db=makeDB(),day=brisbaneDay(now),midnight=day*86_400_000-36_000_000,prev=midnight-300_000;
  const cat=displayCatalogue([],[],[fuel],[site]);
  const previousQuote={...quote,TransactionDateUtc:new Date(prev-1000).toISOString()};
  await db.batch(displayWrites(db,displayQuotes([previousQuote],cat,prev),prev,prev,null));
  await db.batch(displayWrites(db,displayQuotes([quote],cat,now),now,now,{last_success:prev,catalogue_at:prev}));
  const r=await db.prepare('SELECT market,json_extract(stations_json,?) AS price FROM live_daily WHERE day=? AND grade=?').bind('$."123"',day-1,'U91').first();
  assert.equal(r.market,1699);assert.equal(r.price,1699);
});


test('training capture is private and daily learner uses only completed consecutive windows',async()=>{
 const db=makeDB(), day=brisbaneDay(now), midnight=day*86400000-36000000, prev=midnight-300000;
 const cat=displayCatalogue([],[],[fuel],[site]), previousQuote={...quote,TransactionDateUtc:new Date(prev-1000).toISOString()};
 await db.batch(displayWrites(db,displayQuotes([previousQuote],cat,prev),prev,prev,null));
 await db.batch(displayWrites(db,displayQuotes([quote],cat,now),now,now,{last_success:prev,catalogue_at:prev}));
 const training=await db.prepare("SELECT prices_json FROM training_daily WHERE grade='U91' AND day=?").bind(day-1).first();
 assert.equal(JSON.parse(training.prices_json)['123'],1699);
 assert.equal(await trainGrade(db,'U91',now),'collecting');
 assert.equal(await trainGrade(db,'U91',now),'waiting');
 const result=await db.prepare("SELECT status_json FROM learning_state WHERE grade='U91'").first();
 assert.equal(JSON.parse(result.status_json).trainingDays,0);
});
test('nightly candidate scores stored forecasts, learns from matured windows, and does not learn across gaps',()=>{
 const grade='E10', ids=Object.keys(seed.grades[grade].stations),prices=Object.fromEntries(ids.map(id=>[id,1800]));
 const closes=new Map(), pending=new Map();let state=null;
 for(let d=20820;d<20900;d++){
  closes.set(d,prices);
  const v=learnDay(grade,state,d,closes,pending.get(d-5));
  assert.ok(v);state=v.state;pending.set(d,v.predictions);
  if(d<20825)assert.equal(state.days,0);
 }
 assert.ok(state.days>=70);const result=statusOf(state);
 assert.ok(result.validationDays>=21);assert.equal(result.mode,'validated');
 assert.ok(result.candidateBrier<result.benchmarkBrier);
 assert.equal(learnDay(grade,state,state.day,closes,{}),null);
 const d=20902,before=state.days;closes.set(d,prices);
 const gap=learnDay(grade,state,d,closes,{});assert.equal(gap.state.days,before);
});
test('validation gate cannot promote before 21 scored days or a measurable improvement',()=>{
 const row=[20820,.1,.08,.08,.06,2,1.9];
 assert.equal(statusOf({day:20830,days:40,scores:Array(20).fill(row)}).mode,'collecting');
 assert.equal(statusOf({day:20830,days:40,scores:Array(21).fill([20820,.1,.11,.08,.1,2,2.1])}).mode,'held');
 assert.equal(statusOf({day:20830,days:40,scores:Array(21).fill(row)}).mode,'validated');
});
test('public learning projection returns only model summary and selected-station forecast',async()=>{
 const db=makeDB(),grade='E10', day=brisbaneDay(now)-1, g=seed.grades[grade], ids=Object.keys(g.stations), id=ids[0], prices=Object.fromEntries(ids.map(id=>[id,1800]));
 const closes=new Map(),pending=new Map();let state=null,status;
 for(let d=day-79;d<=day;d++){
  closes.set(d,prices);const v=learnDay(grade,state,d,closes,pending.get(d-5));state=v.state;status=v.status;pending.set(d,v.predictions);
 }
 await db.prepare('INSERT INTO learning_state(grade,day,status_json,model_json) VALUES(?,?,?,?)').bind(grade,day,JSON.stringify(status),JSON.stringify(state)).run();
 const items=ids.map(id=>({id,lat:g.stations[id][0],lng:g.stations[id][1],tenths:1800,reportedAt:now-1000}));
 const out=await readLearning(db,grade,id,items,now,now);
 assert.equal(out.learning.mode,'validated');assert.equal(out.livePrediction.stationId,id);
 assert.equal(out.livePrediction.model,'brisbane-adaptive-v1');
 assert.deepEqual(Object.keys(out).sort(),['learning','livePrediction']);
 assert.ok(!JSON.stringify(out).includes('stations'));assert.ok(!JSON.stringify(out).includes('prices_json'));
 const late=await readLearning(db,grade,id,items,now,now+5*86400000);
 assert.equal(late.livePrediction,undefined);
});

test('performance reference reproduces the original historical analogue at daily close',async()=>{
 const archive=JSON.parse(gunzipSync(readFileSync(new URL('../data/brisbane.json.gz',import.meta.url))).toString());
 for(const grade of ['E10','U91']){
  const ref=await panelFor(grade),a=prepareArchive(archive,grade),day=Math.floor(Date.parse('2027-01-01')/86400000),checkedAt=(day+1)*86400000-36000000-1;
  const prices={},sites=[];
  for(const s of a.stations.values()){
   const p=s.prices[grade].at(-1);if(p==null)continue;
   prices[s.id]=Math.round(p*10);sites.push({id:s.id,lat:s.lat,lng:s.lng,tenths:prices[s.id],reportedAt:checkedAt-1000});
  }
  const m=marketStats(ref.cohort.map(id=>prices[id]==null?null:prices[id]/10));let compared=0;
  assert.equal(Object.keys(ref.panel).length,8);
  for(const id of Object.keys(ref.panel)){
   const old=predictLive(a,sites,id,checkedAt),test=originalForecast(ref,id,day,prices,m);
   assert.equal(!!test,!!old);if(!old)continue;
   compared++;
   for(const k of ['riseProbability','savingProbability','meanDeltaCpl'])for(let i=0;i<5;i++)assert.ok(Math.abs(test[k][i]-old[k][i])<1e-8);
   assert.deepEqual(test.decisions,old.decisions);
  }
  assert.ok(compared>=3);
 }
});
test('performance scores only stored origins after 5 complete future closes; averages include losses',async()=>{
 const ref=await panelFor('E10'),day=20820,prices=Object.fromEntries(ref.cohort.map(id=>[id,1800])),id=Object.keys(ref.panel)[0];
 const forecast=action=>({rise:Array(5).fill(.5),saving:Array(5).fill(.5),delta:Array(5).fill(0),action});
 const saved={[id]:{p:1800,original:forecast('WAIT'),adaptive:forecast('FILL UP')}};
 const closes=new Map(Array.from({length:6},(_,i)=>[day+i,{...prices,[id]:1800+i*20}]));
 const s=scoreOrigin(ref,day,saved,closes);assert.equal(s.pairedOriginal.n,1);assert.equal(s.pairedAdaptive.n,1);
 assert.equal(s.original.waitWins,0);assert.equal(s.original.waitNet,-10);assert.equal(s.adaptive.fillWins,1);assert.equal(s.adaptive.fillNet,10);
 closes.delete(day+3);const bad=scoreOrigin(ref,day,saved,closes);assert.equal(bad.original.n,0);assert.equal(bad.incomplete,1);
});
test('nightly performance job stores prospective cases, exposes aggregates and scores once',async()=>{
 const db=makeDB(),grade='E10',ref=await panelFor(grade),day=Math.floor(Date.parse('2027-01-01')/86400000),prices=Object.fromEntries(ref.cohort.map(id=>[id,1800]));
 const state={day,trainedThrough:null,days:0,examples:0,stations:{},bins:{},scores:[]};
 await db.prepare('INSERT INTO learning_state(grade,day,status_json,model_json) VALUES(?,?,?,?)').bind(grade,day,JSON.stringify(statusOf(state)),JSON.stringify(state)).run();
 await db.prepare('INSERT INTO training_daily(day,grade,prices_json) VALUES(?,?,?)').bind(day,grade,JSON.stringify(prices)).run();
 const clock=(d)=>(d+1)*86400000-36000000+120000;
 assert.equal(await trackPerformance(db,grade,clock(day)),'updated');
 const pending=await readPerformance(db,clock(day));
 assert.ok(pending.grades.E10.pendingCases>0);assert.equal(pending.grades.E10.periods[30].adaptive.cases,0);
 assert.equal(await trackPerformance(db,grade,clock(day)),'waiting');
 for(let d=day+1;d<=day+5;d++)await db.prepare('INSERT INTO training_daily(day,grade,prices_json) VALUES(?,?,?)').bind(d,grade,JSON.stringify(prices)).run();
 assert.equal(await trackPerformance(db,grade,clock(day+5)),'updated');
 const report=await readPerformance(db,clock(day+5));
 assert.ok(report.grades.E10.periods[30].adaptive.cases>0);assert.equal(report.grades.E10.periods[30].adaptive.cases,report.grades.E10.periods[90].adaptive.cases);
 assert.equal(report.grades.E10.pendingCases,0);assert.ok(!JSON.stringify(report).includes('predictions_json'));
 assert.equal(await trackPerformance(db,grade,clock(day+5)),'waiting');
 const origin='https://kkieren999.github.io',url='https://fuel.example/api/performance';
 const env={DB:db,PUBLIC_ORIGIN:origin,PUBLIC_LIVE:'1',QLD_NOTICES:'Test notice [2027]',PRICE_RATE_LIMIT:{limit:async()=>({success:true})}};
 assert.equal((await servePublic(new Request(url),env,clock(day+5))).status,403);
 const req=new Request(url,{headers:{Origin:origin}});
 const res=await servePublic(req,env,clock(day+5));assert.equal(res.status,200);
 assert.equal((await res.json()).grades.E10.periods[30].adaptive.cases,report.grades.E10.periods[30].adaptive.cases);
});


import "./push.test.mjs";
