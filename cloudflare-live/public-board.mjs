import { feedValidity, catalogueUsable, CATALOGUE_REFRESH_INTERVAL } from './feed-policy.mjs';
import { pushApi } from './live-push.mjs';
import { readPerformance } from './performance.mjs';
import { learningCapture, readLearning } from './learning.mjs';
// Only the projected fields needed for FuelTiming's map/comparison UI are public.
// No raw feed, subscriber token, database access or bulk export is provided.
const MINUTE = 60_000, DAY = 86_400_000, AEST = 36_000_000;
export const GRADES = ['E10','U91','P95','P98','Diesel','PremiumDiesel','LPG','E85','Opal'];
export const brisbaneDay = ms => Math.floor((ms + AEST) / DAY);
const positiveId = value => /^\d{1,15}$/.test(String(value)) && Number(value)>0 ? String(value) : '';
const label = value => typeof value === 'string' ? value.trim() : '';
const norm = s => label(s).toUpperCase().replace(/[\s()-]/g,'');

export function gradeFor(value) {
  const name = norm(value);
  if (['E10','UNLEADEDE10','E10UNLEADED'].includes(name)) return 'E10';
  if (['UNLEADED','UNLEADED91','UNLEADED91RON','U91','ULP','ULP91'].includes(name)) return 'U91';
  if (/^(?:P?ULP|(?:PREMIUM)?UNLEADED|PREMIUM|P|U)(?:95(?:\/96)?|96)(?:RON)?$/.test(name)) return 'P95';
  if (/^(?:P?ULP|(?:PREMIUM)?UNLEADED|PREMIUM|P|U)98(?:RON)?$/.test(name)) return 'P98';
  if (name === 'DIESEL') return 'Diesel';
  if (name === 'PREMIUMDIESEL' || name === 'DIESELPREMIUM') return 'PremiumDiesel';
  if (['LPG','LPGAS','AUTOGAS'].includes(name)) return 'LPG';
  if (name === 'E85') return 'E85';
  if (name === 'OPAL' || name === 'OPAL91') return 'Opal';
  return null; // Do not guess ULSD, mixed or unrecognised grades.
}

export function displayCatalogue(brands, regions, fuels, sites) {
  const brand = new Map(brands.filter(Boolean).map(r=>[positiveId(r.BrandId),label(r.Name)]));
  const suburb = new Map(regions.filter(r=>r&&Number(r.GeoRegionLevel)===1).map(r=>[positiveId(r.GeoRegionId),label(r.Name)]));
  const grades = {};
  for (const row of fuels) { const grade = row&&gradeFor(row.Name); if(grade&&positiveId(row.FuelId)) grades[positiveId(row.FuelId)]=grade; }
  const locations = new Map();
  for (const row of sites) {
    if(!row)continue;
    const id=positiveId(row.S),name=label(row.N),lat=Number(row.Lat),lng=Number(row.Lng);
    if(!id||!name||!(lat>=-90&&lat<0&&lng>0&&lng<=180)||(row.G3!=null&&Number(row.G3)!==1))continue;
    locations.set(id,{id,name,lat,lng,brand:brand.get(positiveId(row.B))||'',address:label(row.A),suburb:suburb.get(positiveId(row.G1))||label(row.Suburb),postcode:label(row.P)||positiveId(row.P)});
  }
  if(!locations.size||!Object.keys(grades).length)throw Error('Display catalogue is empty');
  return {sites:[...locations.values()],grades};
}

function reportedTime(value) {
  if(typeof value!=='string')return NaN;
  const m=/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})(\.\d{1,7})?(Z|[+-]\d{2}:\d{2})?$/.exec(value.trim());
  if(!m)return NaN;
  const base=m[1]+'T'+m[2],d=new Date(base+'Z');
  if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,19)!==base)return NaN;
  return Date.parse(base+(m[3]||'')+(m[4]||'Z'));
}

const median = values => {const n=values.length;return n?(values[Math.floor((n-1)/2)]+values[Math.floor(n/2)])/2:null;};

export function displayQuotes(rows, catalogue, checkedAt) {
  const valid = new Set(catalogue.sites.map(s=>s.id));
  const byGrade = new Map(GRADES.map(g=>[g,new Map()]));
  for (const row of rows) {
    if(!row)continue;
    const id=positiveId(row.SiteId),grade=catalogue.grades[positiveId(row.FuelId)],price=Number(row.Price),reportedAt=reportedTime(row.TransactionDateUtc);
    if(!valid.has(id)||!byGrade.has(grade)||!Number.isInteger(price)||(price!==9999&&(price<500||price>5000))||!(reportedAt>0&&reportedAt<=checkedAt))continue;
    const quotes=byGrade.get(grade),prev=quotes.get(id);
    const next={tenths:price===9999?null:price,reportedAt,collectionMethod:label(row.CollectionMethod)||'Q'};
    if(prev&&prev.reportedAt===reportedAt&&prev.tenths!==next.tenths)throw Error('Conflicting display prices');
    if(!prev||reportedAt>prev.reportedAt)quotes.set(id,next);
  }
  return GRADES.map(grade=>{
    const quotes=byGrade.get(grade),close={},values=[];
    const items=catalogue.sites.map(s=>{
      const quote=quotes.get(s.id);
      if(quote?.tenths!=null){values.push(quote.tenths);close[s.id]=quote.tenths;}
      return {...s,...(quote||{tenths:null,reportedAt:null}), address:[s.address,s.suburb,s.postcode].filter(Boolean).join(', ')};
    });
    values.sort((a,b)=>a-b);
    return {grade,items,close,median:median(values),priceCount:quotes.size};
  });
}

export function validUntil(checkedAt,catalogueAt,now){
  return feedValidity(checkedAt,catalogueAt,now);
}

function distance(a,b){const rad=Math.PI/180,dy=(b.lat-a.lat)*rad,dx=(b.lng-a.lng)*rad;const h=Math.sin(dy/2)**2+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin(dx/2)**2;return 12742*Math.asin(Math.sqrt(Math.min(1,h)));}
export function parseFilters(params){
  const station=params.get('station')||'61401545',grade=params.get('grade')||'E10',radius=Number(params.get('radius')||5),sort=params.get('sort')||'price',q=(params.get('q')||'').trim();
  if(!/^\d{1,15}$/.test(station)||!GRADES.includes(grade)||![2,5,10,25].includes(radius)||!['price','distance'].includes(sort)||q.length>80)return null;
  return {station,grade,radius,sort,q,dashboard:params.get('dashboard')==='1'};
}

export function projectBoard(items,filters,checkedAt,catalogueAt,now,notice,history){
  const remaining=validUntil(checkedAt,catalogueAt,now);
  if(!remaining)return {state:'stale',checkedAt};
  if(!notice?.trim())return {state:'unavailable'};
  const origin=items.find(s=>s.id===filters.station);
  const selected=origin?{...origin,km:0}:null;
  const rows=[],sites=[],prices=[];
  const needles=filters.q.toLowerCase().split(/\s+/).filter(Boolean);
  for(const item of items){
    const km=origin?distance(origin,item):null,local=km!==null&&km<=filters.radius;
    const report=item.reportedAt!==null;
    if(local&&item.tenths!=null)prices.push(item.tenths);
    const row={...item,km:km===null?null:Math.round(km*100)/100};
    if(report&&filters.dashboard)sites.push(row);
    if(report&&(needles.length?needles.every(n=>[item.name,item.address,item.brand,item.suburb,item.postcode].join(' ').toLowerCase().includes(n)):(item.id!==origin?.id&&local)))rows.push(row);
  }
  rows.sort((a,b)=>(filters.sort==='price'?(a.tenths??Infinity)-(b.tenths??Infinity):0)||(a.km??0)-(b.km??0)||a.name.localeCompare(b.name));
  prices.sort((a,b)=>a-b);
  const area=prices.length?{count:prices.length,low:prices[0],median:median(prices),high:prices.at(-1)}:null;
  return {state:'ready',source:'qld',grade:filters.grade,checkedAt,validForMs:remaining,catalogueDelayed:now-catalogueAt>=CATALOGUE_REFRESH_INTERVAL,selected,area,matches:rows.length,rows:rows.slice(0,15),...(filters.dashboard?{sites}:{}),...(history?{history}:{}),notice,metadata:{priceUnit:'tenths of a cent per litre',reportZone:'UTC',displayZone:'Australia/Brisbane',catalogueAt,collectionMethod:'Q = Queensland prices collected by the aggregator'}};
}

async function readHistory(db,filters,now){
  const last=brisbaneDay(now)-1,first=last-89;
  const q=await db.prepare('SELECT day,market,json_extract(stations_json,?) AS station FROM live_daily WHERE grade=? AND day BETWEEN ? AND ? ORDER BY day').bind(`$."${filters.station}"`,filters.grade,first,last).all();
  if(!q.results.length)return null;
  const byDay=new Map(q.results.map(x=>[x.day,x]));const start=q.results[0].day;
  const market=[],station=[];
  for(let day=start;day<=last;day++){const x=byDay.get(day);market.push(x?.market??null);station.push(x?.station??null);}
  return {day:last,market,station};
}

export async function servePublic(request,env,now=Date.now()){
  const origin=request.headers.get('Origin'),allowed=env.PUBLIC_ORIGIN;
  const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Vary':'Origin'};
  if(origin&&origin===allowed){headers['Access-Control-Allow-Origin']=allowed;headers['Access-Control-Allow-Methods']='GET, POST, OPTIONS';headers['Access-Control-Allow-Headers']='Content-Type';}
  const json=(body,status=200)=>Response.json(body,{status,headers});
  const url=new URL(request.url);
  if(url.pathname!=='/api/prices'&&url.pathname!=='/api/performance'&&url.pathname!=='/api/push')return json({service:'FuelTiming',mode:env.PUBLIC_LIVE==='1'?'live':'staging'},200);
  if(!allowed||origin!==allowed)return json({state:'unavailable'},403);
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
  if(request.method!=='GET'&&(url.pathname!=='/api/push'||request.method!=='POST'))return json({state:'invalid'},405);
  if(env.PUBLIC_LIVE!=='1'||!env.QLD_NOTICES?.trim()||!env.PRICE_RATE_LIMIT)return json({state:'off'},503);
  const year=new Date(now+AEST).getUTCFullYear();
  if(!env.QLD_NOTICES.includes('['+year+']')&&!env.QLD_NOTICES.includes(' '+year+'.'))return json({state:'unavailable'},503);
  // Per-location rate limit supplied by Cloudflare, independent of the poller.
  const limit=await env.PRICE_RATE_LIMIT.limit({key:request.headers.get('CF-Connecting-IP')||'unknown'});
  if(!limit.success)return json({state:'unavailable'},429);
  if(url.pathname==='/api/push'){
    try{return await pushApi(request,env,now,json)}catch{return json({state:'unavailable'},503)}
  }
  if(url.pathname==='/api/performance'){
    try{return json(await readPerformance(env.DB,now));}catch{return json({state:'unavailable'},503)}
  }
  const filters=parseFilters(url.searchParams);if(!filters)return json({state:'invalid'},400);
  // These are curated app display rows, not the raw licensed snapshot.
  const record=await env.DB.prepare('SELECT checked_at,catalogue_at,items FROM live_display WHERE grade=?').bind(filters.grade).first();
  if(!record)return json({state:'waiting'},503);
  if(!validUntil(record.checked_at,record.catalogue_at,now))return json({state:'stale',checkedAt:record.checked_at},503);
  let items;try{items=JSON.parse(record.items);}catch{return json({state:'unavailable'},503);}
  const history=filters.dashboard?await readHistory(env.DB,filters,now):null;
  const board=projectBoard(items,filters,record.checked_at,record.catalogue_at,now,env.QLD_NOTICES,history);
  if(filters.dashboard&&board.state==='ready'){
    try{Object.assign(board,await readLearning(env.DB,filters.grade,filters.station,items,record.checked_at,now));}catch{/* training never blocks prices */}
  }
  return json(board,board.state==='ready'?200:503);
}

export function displayWrites(db,display,checkedAt,catalogueAt,previous){
  const day=brisbaneDay(checkedAt);
  const writes=[];
  if(previous?.last_success>0){
    const prior=brisbaneDay(previous.last_success),midnight=day*DAY-AEST;
    if(prior===day-1&&midnight-previous.last_success<30*MINUTE&&catalogueUsable(previous.catalogue_at,midnight)){
      writes.push(db.prepare('INSERT OR IGNORE INTO live_daily(day,grade,market,stations_json) SELECT ?,grade,median,close_json FROM live_display WHERE checked_at=?').bind(prior,previous.last_success));
      writes.push(learningCapture(db,prior,previous.last_success));
    }
  }
  for(const row of display){
    const items=JSON.stringify(row.items),close=JSON.stringify(row.close);
    if(items.length>480000||close.length>480000)throw Error('Display snapshot too large');
    writes.push(db.prepare('INSERT INTO live_display(grade,checked_at,catalogue_at,items,close_json,median,price_count) VALUES(?,?,?,?,?,?,?) ON CONFLICT(grade) DO UPDATE SET checked_at=excluded.checked_at,catalogue_at=excluded.catalogue_at,items=excluded.items,close_json=excluded.close_json,median=excluded.median,price_count=excluded.price_count').bind(row.grade,checkedAt,catalogueAt,items,close,row.median,row.priceCount));
  }
  // Retain 100 days of app-facing history; raw snapshots remain latest-only.
  writes.push(db.prepare('DELETE FROM live_daily WHERE day<?').bind(day-100));
  return writes;
}


