// FuelTiming: private Cloudflare staging collector. No licensed data leaves D1.
// Reference: Queensland Fuel Prices Direct API (OUT) v1.7.
import { CATALOGUE_REFRESH_INTERVAL, CATALOGUE_RETRY_DELAY, catalogueUsable } from './feed-policy.mjs';
import { scanAlerts } from './live-push.mjs';
import { trackPerformance } from './performance.mjs';
import { trainGrade } from './learning.mjs';
import {displayCatalogue,displayQuotes,displayWrites,servePublic} from './public-board.mjs';
const HOST = 'https://fppdirectapi-prod.fuelpricesqld.com.au';
const C = '?countryId=21';
const Q = C + '&geoRegionLevel=3&geoRegionId=1';
const MAX_BYTES = 4_194_304;
const CATALOG = [
  ['brands', '/Subscriber/GetCountryBrands' + C, 'Brands'],
  ['regions', '/Subscriber/GetCountryGeographicRegions' + C, 'GeographicRegions'],
  ['fuels', '/Subscriber/GetCountryFuelTypes' + C, 'Fuels'],
  ['sites', '/Subscriber/GetFullSiteDetails' + Q, 'S'],
];

class FeedError extends Error {
  constructor(code, retryNotBefore=0) { super(code); this.code = code; this.retryNotBefore=retryNotBefore; }
}
const fail = code => { throw new FeedError(code); };

export function extractRows(payload, key) {
  const list = Array.isArray(payload) ? payload : payload?.[key];
  if (!Array.isArray(list) || !list.length) fail('invalid_' + key);
  return list;
}

function number(value) {
  return typeof value === 'number' ? value : typeof value === 'string' && /^-?\d+(?:\.\d+)?$/.test(value.trim()) ? Number(value) : NaN;
}
function id(value) { const n = number(value); return Number.isSafeInteger(n) && n > 0 ? n : 0; }

export function timestamp(value) {
  if (typeof value !== 'string') return NaN;
  const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})(\.\d{1,7})?(Z|[+-]\d{2}:\d{2})?$/.exec(value.trim());
  if (!m) return NaN;
  const base = m[1] + 'T' + m[2];
  const utc = new Date(base + 'Z');
  if (!Number.isFinite(utc.getTime()) || utc.toISOString().slice(0, 19) !== base) return NaN;
  return Date.parse(base + (m[3] || '') + (m[4] || 'Z'));
}

export function catalogueIndex(sites, fuels) {
  const siteIds = new Set();
  const fuelIds = new Set();
  for (const row of sites) {
    if (!row) continue;
    const k = id(row.S), lat = number(row.Lat), lng = number(row.Lng);
    if (k && typeof row.N === 'string' && row.N.trim() && lat >= -90 && lat < 0 && lng > 0 && lng <= 180 && (row.G3 == null || number(row.G3) === 1)) siteIds.add(k);
  }
  for (const row of fuels) if (row && id(row.FuelId) && typeof row.Name === 'string' && row.Name.trim()) fuelIds.add(id(row.FuelId));
  if (!siteIds.size || !fuelIds.size) fail('invalid_catalogue');
  return { sites: [...siteIds], fuels: [...fuelIds] };
}

export function inspectPrices(rows, catalogue, now, previousCount = 0) {
  const sites = new Set(catalogue.sites), fuels = new Set(catalogue.fuels);
  const reportingSites = new Set(), seenFuels = new Set(), seen = new Map();
  let stockouts = 0, invalid = 0, newest = 0;
  for (const row of rows) {
    if (!row) { invalid++; continue; }
    const site = id(row.SiteId), fuel = id(row.FuelId), price = number(row.Price), at = timestamp(row.TransactionDateUtc);
    if (!sites.has(site) || !fuels.has(fuel) || !Number.isInteger(price) || (price !== 9999 && (price < 500 || price > 5000)) || !(at > 0 && at <= now + 300_000)) { invalid++; continue; }
    const key = site + ':' + fuel;
    const existing = seen.get(key);
    if (existing) {
      if (existing.price !== price || existing.at !== at) fail('conflicting_quotes');
      continue;
    }
    seen.set(key, { price, at }); reportingSites.add(site); seenFuels.add(fuel);
    if (price === 9999) stockouts++;
    newest = Math.max(newest, at);
  }
  if (!seen.size || seen.size < Math.ceil(previousCount * 0.9)) fail('insufficient_coverage');
  return { count: seen.size, reportingSites: reportingSites.size, fuels: seenFuels.size, stockouts, invalid, newest };
}

async function getFeed(token, path, key, request = fetch) {
  let response;
  try {
    response = await request(HOST + path, { headers: { Accept: 'application/json', Authorization: 'FPDAPI SubscriberToken=' + token }, redirect: 'error', signal: AbortSignal.timeout(20_000) });
  } catch (e) { fail(e?.name==='TimeoutError'||e?.name==='AbortError'?'upstream_timeout':'upstream_network'); }
  if (response.status !== 200) {
    const header=response.headers.get('Retry-After');
    const retryNotBefore=header&&/^\d+$/.test(header.trim())?Date.now()+Number(header)*1000:header?Date.parse(header):0;
    throw new FeedError('http_'+response.status,Number.isFinite(retryNotBefore)?retryNotBefore:0);
  }
  const reader = response.body?.getReader();
  if (!reader) fail('empty_response');
  let total = 0, raw = '';
  const decoder = new TextDecoder('utf-8', { fatal: true });
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BYTES) { await reader.cancel(); fail('response_too_large'); }
      raw += decoder.decode(value, { stream: true });
    }
    raw += decoder.decode();
  } catch (e) { if (e instanceof FeedError) throw e; fail('response_unreadable'); }
  let parsed;
  try { parsed = JSON.parse(raw); } catch { fail('invalid_json'); }
  const rows = extractRows(parsed, key);
  return { raw, rows };
}

export function splitPayload(raw) {
  const chunks = [];
  for (let i = 0; i < raw.length;) {
    let end = Math.min(i + 250_000, raw.length);
    if (end < raw.length && /[\uD800-\uDBFF]/.test(raw[end - 1])) end--;
    chunks.push(raw.slice(i, end)); i = end;
  }
  return chunks;
}

function snapshotWrites(db, kind, raw, count, checkedAt) {
  const chunks = splitPayload(raw);
  return [
    db.prepare('DELETE FROM snapshot_chunks WHERE kind=?').bind(kind),
    ...chunks.map((chunk, part) => db.prepare('INSERT INTO snapshot_chunks(kind,part,payload) VALUES(?,?,?)').bind(kind, part, chunk)),
    db.prepare('INSERT INTO snapshots(kind,checked_at,item_count,chunk_count) VALUES(?,?,?,?) ON CONFLICT(kind) DO UPDATE SET checked_at=excluded.checked_at,item_count=excluded.item_count,chunk_count=excluded.chunk_count').bind(kind, checkedAt, count, chunks.length),
  ];
}

async function readSnapshotRaw(db, kind, expectedAt=null) {
  const meta = await db.prepare('SELECT chunk_count,checked_at FROM snapshots WHERE kind=?').bind(kind).first();
  const result = await db.prepare('SELECT part,payload FROM snapshot_chunks WHERE kind=? ORDER BY part').bind(kind).all();
  if (!meta || (expectedAt!==null&&meta.checked_at!==expectedAt) || result.results.length !== meta.chunk_count || result.results.some((r, i) => r.part !== i)) fail('snapshot_missing');
  return result.results.map(r => r.payload).join('');
}
function parseSnapshot(raw) {
  try { return JSON.parse(raw); } catch { fail('snapshot_corrupt'); }
}
async function readSnapshot(db,kind){return parseSnapshot(await readSnapshotRaw(db,kind));}
const PENDING_PREFIX='catalogue-pending-';
const cleanupPending=db=>[
  db.prepare("DELETE FROM snapshot_chunks WHERE kind LIKE 'catalogue-pending-%'"),
  db.prepare("DELETE FROM snapshots WHERE kind LIKE 'catalogue-pending-%'"),
];
const transientCatalogueError=e=>e instanceof FeedError&&['upstream_timeout','upstream_network','response_unreadable','http_500','http_502','http_503','http_504'].includes(e.code);
async function stagedCatalogue(db,attempt){
  const pending=await db.prepare("SELECT kind,checked_at FROM snapshots WHERE kind LIKE 'catalogue-pending-%'").all();
  const result=new Map();
  for(const [kind,,key]of CATALOG){
    const saved=pending.results.find(x=>x.kind===PENDING_PREFIX+kind);
    if(!saved)continue;
    if(saved.checked_at!==attempt)fail('staged_catalogue_invalid');
    const raw=await readSnapshotRaw(db,saved.kind,attempt);
    result.set(kind,{raw,rows:extractRows(parseSnapshot(raw),key)});
  }
  return result;
}

export async function sync(env, at = Date.now(), request = fetch, initialOnly = false) {
  const db = env.DB;
  const initial = initialOnly ? ' AND last_attempt=0' : '';
  const lease = await db.prepare("UPDATE sync_status SET state='syncing',last_attempt=?,lease_until=?,error_code=NULL WHERE id=1 AND lease_until<=? AND last_attempt<=? AND state NOT IN ('auth_error','config_error')" + initial).bind(at, at + 240_000, at, at - 60_000).run();
  if (!lease.meta.changes) return 'skipped';
  try {
    const token = env.QLD_FUEL_TOKEN?.trim();
    if (!token || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(token)) fail('invalid_token_format');
    const state = await db.prepare('SELECT catalogue_at,catalogue_attempt,catalogue_error_code,catalogue_retry_at,station_count,grade_count,price_count,last_success FROM sync_status WHERE id=1').first();
    let catalogue, displayCat, catalogueAt=state.catalogue_at;
    const refreshDue=at-state.catalogue_at>=CATALOGUE_REFRESH_INTERVAL;
    const attemptDue=at-state.catalogue_attempt>=CATALOGUE_REFRESH_INTERVAL;
    // A normal catalogue refresh is daily. One delayed, failure-only recovery
    // attempt is consumed before fetching; successful parts are staged privately
    // so a partial failure cannot cause the good endpoints to be called twice.
    const retryDue=state.catalogue_retry_at>0&&at>=state.catalogue_retry_at;
    const recovery=refreshDue&&!attemptDue&&retryDue;
    const primary=refreshDue&&attemptDue&&(!state.catalogue_retry_at||retryDue);
    if(primary||recovery){
      await db.batch([...(primary?cleanupPending(db):[]),db.prepare('UPDATE sync_status SET catalogue_attempt=?,catalogue_retry_at=0 WHERE id=1').bind(at)]);
      let retryAt=0,stageWrites=[];
      try {
        const staged=recovery?await stagedCatalogue(db,state.catalogue_attempt):new Map();
        const outcomes=await Promise.allSettled(CATALOG.map(([kind,path,key])=>staged.has(kind)?staged.get(kind):getFeed(token,path,key,request)));
        const failures=outcomes.filter(x=>x.status==='rejected').map(x=>x.reason);
        if(failures.length){
          const auth=failures.find(x=>x instanceof FeedError&&['http_401','http_403'].includes(x.code));
          const rateLimit=failures.find(x=>x instanceof FeedError&&x.code==='http_429');
          const nonTransient=failures.find(x=>!transientCatalogueError(x));
          if(primary&&failures.every(transientCatalogueError)){
            retryAt=Math.max(Math.max(at,Date.now())+CATALOGUE_RETRY_DELAY,...failures.map(x=>x.retryNotBefore||0));
            // Retry-After may defer the next call further. If it exceeds a day,
            // a clean daily attempt will replace these temporary parts instead.
            stageWrites=CATALOG.flatMap(([kind],i)=>outcomes[i].status==='fulfilled'?snapshotWrites(db,PENDING_PREFIX+kind,outcomes[i].value.raw,outcomes[i].value.rows.length,at):[]);
          }
          throw auth||rateLimit||nonTransient||failures[0];
        }
        const responses=outcomes.map(x=>x.value);
        const nextIndex=catalogueIndex(responses[3].rows,responses[2].rows);
        const nextDisplay=displayCatalogue(responses[0].rows,responses[1].rows,responses[2].rows,responses[3].rows);
        if(nextIndex.sites.length<Math.ceil(state.station_count*.9)||nextIndex.fuels.length<Math.ceil(state.grade_count*.9))fail('insufficient_catalogue_coverage');
        const checked=Date.now();
        // A recovered directory is as old as its earliest component, not the
        // instant at which the last failed request finally succeeded.
        const directoryChecked=staged.size?Math.min(checked,state.catalogue_attempt):checked;
        const statements=CATALOG.flatMap(([kind],i)=>snapshotWrites(db,kind,responses[i].raw,responses[i].rows.length,staged.has(kind)?directoryChecked:checked));
        statements.push(...snapshotWrites(db,'catalogue-index',JSON.stringify(nextIndex),nextIndex.sites.length,directoryChecked));
        statements.push(...snapshotWrites(db,'display-catalogue',JSON.stringify(nextDisplay),nextDisplay.sites.length,directoryChecked));
        statements.push(...cleanupPending(db));
        statements.push(db.prepare('UPDATE sync_status SET catalogue_at=?,station_count=?,grade_count=?,catalogue_error_code=NULL,catalogue_failure_at=0,catalogue_retry_at=0 WHERE id=1').bind(directoryChecked,nextIndex.sites.length,nextIndex.fuels.length));
        await db.batch(statements);
        catalogue=nextIndex;displayCat=nextDisplay;catalogueAt=directoryChecked;
      } catch(e) {
        const code=e instanceof FeedError?e.code:'storage_or_runtime_error';
        await db.batch([...cleanupPending(db),...stageWrites,db.prepare('UPDATE sync_status SET catalogue_error_code=?,catalogue_failure_at=?,catalogue_retry_at=? WHERE id=1').bind(code,Date.now(),retryAt)]);
        // Retry timestamps are stored privately; no raw responses or tokens logged.
        // Respect an explicit auth denial/rate limit. No cached data bypass.
        if(['http_401','http_403','http_429'].includes(code))throw e;
        if(!catalogueUsable(catalogueAt,at))throw e;
        // Do not change catalogue_at. Only successful fresh upstream prices can
        // move last_success; unknown station/fuel IDs stay excluded.
      }
    }
    if(!catalogue){
      if(!catalogueUsable(catalogueAt,at))fail(catalogueAt>0?'catalogue_expired':'catalogue_missing');
      if(refreshDue&&!attemptDue&&!state.catalogue_error_code){
        await db.prepare("UPDATE sync_status SET catalogue_error_code=COALESCE(catalogue_error_code,'previous_refresh_failed'),catalogue_failure_at=CASE WHEN catalogue_failure_at=0 THEN catalogue_attempt ELSE catalogue_failure_at END WHERE id=1").run();
      }
      catalogue=await readSnapshot(db,'catalogue-index');
      try{displayCat=await readSnapshot(db,'display-catalogue');}
      catch{
        const raw=await Promise.all(CATALOG.map(([kind])=>readSnapshot(db,kind)));
        displayCat=displayCatalogue(...raw.map((x,i)=>extractRows(x,CATALOG[i][2])));
        await db.batch(snapshotWrites(db,'display-catalogue',JSON.stringify(displayCat),displayCat.sites.length,catalogueAt));
      }
    }
    const response = await getFeed(token, '/Price/GetSitesPrices' + Q, 'SitePrices', request);
    const checked = Date.now();
    const stats = inspectPrices(response.rows, catalogue, checked, state.price_count);
    const writes = snapshotWrites(db, 'prices', response.raw, stats.count, checked);
    writes.push(...displayWrites(db,displayQuotes(response.rows,displayCat,checked),checked,catalogueAt,state));
    writes.push(db.prepare("UPDATE sync_status SET state='ready',last_success=?,lease_until=0,error_code=NULL,price_count=?,reporting_sites=?,stockouts=?,invalid_count=?,newest_report_at=? WHERE id=1").bind(checked, stats.count, stats.reportingSites, stats.stockouts, stats.invalid, stats.newest));
    await db.batch(writes);
    return 'ready';
  } catch (e) {
    const code = e instanceof FeedError ? e.code : 'storage_or_runtime_error';
    const state = code === 'http_401' || code === 'http_403' ? 'auth_error' : code === 'invalid_token_format' ? 'config_error' : 'feed_error';
    await db.prepare('UPDATE sync_status SET state=?,error_code=?,lease_until=0 WHERE id=1').bind(state, code).run();
    return state;
  }
}

export default {
  async fetch(request, env) {
    try{return await servePublic(request,env);}
    catch{return Response.json({state:'unavailable'},{status:503,headers:{'Cache-Control':'no-store'}});}
  },
  async scheduled(event, env) {
    if(event.cron==='2-59/5 * * * *'){await scanAlerts(env);return;}
    if(event.cron==='25,30,55,59 14 * * *'){const minute=new Date(event.scheduledTime).getUTCMinutes();await trackPerformance(env.DB,minute===25||minute===55?'E10':'U91');return;}
    if(event.cron==='25,55 14 * * *'){await trackPerformance(env.DB,'E10');return;}
    if(event.cron==='30,59 14 * * *'){await trackPerformance(env.DB,'U91');return;}
    if(event.cron==='15,45 14 * * *'){await trainGrade(env.DB,'E10');return;}
    if(event.cron==='20,50 14 * * *'){await trainGrade(env.DB,'U91');return;}
    await sync(env, Date.now());
  },
};


