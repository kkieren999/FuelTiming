// Isolated owner-only validation pipeline. No real API token or network calls,
// no writes to the customer market, no access to subscription or receipt data.
import type { Tape } from "./board";
import type { Environment } from "./push";
import { cyclePrice, DEMO_DAY } from "../server/cycle";
import { qldFeed } from "../server/qld";
import type { Catalogue, Quote } from "../server/feed";
import { fuels, isModelGrade, type Fuel } from "../lib/fuels";
import { phase6At, PHASE6_MODEL } from "../lib/phase6";
import { forecastVerdict } from "../lib/personal-timing";
import type { AuditPrediction, ReadinessCheck, ShadowStatus } from "../lib/validation-types";
import { CYCLE_DAYS } from "./board";

const LAST=DEMO_DAY+CYCLE_DAYS-1, VIRTUAL=Date.UTC(2025,0,1),DAY=86_400_000;
const stamp=(day:number)=>VIRTUAL+day*DAY;
const key=(q:Pick<Quote,"siteId"|"grade">)=>q.siteId+":"+q.grade;
const products:Record<Fuel,[number,string]>={E10:[12,"e10"],U91:[2,"Unleaded"],P95:[101,"PULP 95/96 RON"],P98:[102,"PULP 98 RON"],Diesel:[103,"Diesel"],PremiumDiesel:[104,"Premium Diesel"],LPG:[105,"LPG"],E85:[106,"e85"],Opal:[107,"OPAL"]};
type Fault="none"|"duplicate"|"truncated"|"conflict"|"stale"|"future"|"bad-price"|"unknown"|"stockout"|"http-error"|"catalogue-gap";
type Panel={sites:Tape["sites"];pairs:{siteId:string;grade:Fuel}[]};
export function shadowPanel(tape:Tape):Panel{
  // Fixed, bounded geographic panel. Include favourite Brisbane examples and
  // sellers of all nine grades across north, central, southeast Queensland.
  const indices=new Set<number>();
  for(const id of ["61401545","61477691","61401150"]){
    const i=tape.sites.findIndex(s=>s.id===id);if(i>=0)indices.add(i);
  }
  for(const grade of fuels){
    const available=tape[grade].offered;
    for(const [lo,hi] of [[-90,-25],[-25,-22],[-22,0]]){
      const i=available.find(i=>tape.sites[i].lat>=lo&&tape.sites[i].lat<hi);
      if(i!==undefined)indices.add(i);
    }
    const model=available.find(i=>isModelGrade(grade)&&Object.hasOwn(tape.phase6[grade].rows,tape.sites[i].id));
    if(model!==undefined)indices.add(model);
    if(available.length)indices.add(available[0]);
  }
  // Stable ordering and known expected set are independent of each response.
  const sites=[...indices].sort((a,b)=>a-b).map(i=>tape.sites[i]);
  const pairs=fuels.flatMap(grade=>tape[grade].offered.filter(i=>indices.has(i)).map(i=>({siteId:tape.sites[i].id,grade})));
  return {sites,pairs};
}
function assertPanelCatalogue(cat:Catalogue,p:Panel){
  const expected=new Set(p.sites.map(s=>s.id)),ids=new Set(cat.sites.map(s=>s.id)),grades=new Set(Object.values(cat.fuels));
  if(ids.size!==expected.size||cat.sites.length!==ids.size||[...expected].some(id=>!ids.has(id))||
    fuels.some(g=>!grades.has(g)))throw Error("catalogue coverage");
}
export function validateShadowBatch(panel:Panel,quotes:Quote[],day:number):Quote[]{
  const expected=new Set(panel.pairs.map(key)),seen=new Map<string,Quote>();
  for(const q of quotes){
    const k=key(q),prior=seen.get(k);
    if(!expected.has(k))throw Error("unknown station/fuel pair");
    // This synthetic close contract is intentionally strict. A live unchanged
    // transaction date is not necessarily stale; production poll freshness
    // and report chronology must be treated separately after approval.
    if(q.reportedAt!==stamp(day))throw Error("stale or future close");
    if(q.tenths!==null&&(!Number.isSafeInteger(q.tenths)||q.tenths<500||q.tenths>5000))throw Error("price bounds");
    if(prior&&prior.tenths!==q.tenths)throw Error("conflicting quote");
    if(!prior)seen.set(k,q);
  }
  if(seen.size!==expected.size||[...expected].some(k=>!seen.has(k)))throw Error("incomplete coverage");
  return [...seen.values()].sort((a,b)=>key(a).localeCompare(key(b)));
}

export async function decodeShadow(tape:Tape,p:Panel,day:number,fault:Fault="none"):Promise<Quote[]>{
  if(!Number.isInteger(day)||day<DEMO_DAY||day>LAST)throw Error("invalid shadow day");
  const brands=[...new Set(p.sites.map(s=>s.brand||"Independent"))],suburbs=[...new Set(p.sites.map(s=>s.suburb||"Queensland"))];
  const rows=p.pairs.map(q=>({SiteId:+q.siteId,FuelId:products[q.grade][0],Price:cyclePrice(q.siteId,q.grade,day)??9999,TransactionDateUtc:new Date(stamp(day)).toISOString().slice(0,19)}));
  if(!rows.length)throw Error("empty shadow panel");
  const first={...rows[0]};
  const price=first.Price===9999?1700:first.Price===1700?1800:1700;
  if(fault==="duplicate")rows.push(first);
  if(fault==="truncated")rows.splice(0,Math.max(1,Math.floor(rows.length/3)));
  if(fault==="conflict")rows.push({...first,Price:price});
  if(fault==="stale")rows[0].TransactionDateUtc=new Date(stamp(day)-DAY).toISOString().slice(0,19);
  if(fault==="future")rows[0].TransactionDateUtc=new Date(stamp(day)+DAY).toISOString().slice(0,19);
  if(fault==="bad-price")rows[0].Price=123456;
  if(fault==="unknown")rows[0].SiteId=987654321;
  if(fault==="stockout")rows[0].Price=9999;
  // Use the actual existing QLD parser and request contract with a guaranteed
  // in-memory transport. No subscriber secrets, endpoint calls or raw uploads.
  const feed=qldFeed("offline-shadow",async input=>{
    const endpoint=new URL(String(input)).pathname.split("/").pop();
    switch(endpoint){
      case "GetCountryBrands":return Response.json({Brands:brands.map((Name,i)=>({BrandId:i+1,Name}))});
      case "GetCountryGeographicRegions":return Response.json({GeographicRegions:suburbs.map((Name,i)=>({GeoRegionId:i+1,Name,GeoRegionLevel:1}))});
      case "GetCountryFuelTypes":return Response.json({Fuels:fuels.map(g=>({FuelId:products[g][0],Name:products[g][1]}))});
      case "GetFullSiteDetails":return Response.json({S:(fault==="catalogue-gap"?p.sites.slice(1):p.sites).map(s=>({S:+s.id,N:s.name,B:brands.indexOf(s.brand||"Independent")+1,A:s.address,P:s.postcode,G1:suburbs.indexOf(s.suburb||"Queensland")+1,G3:1,Lat:s.lat,Lng:s.lng}))});
      case "GetSitesPrices":return fault==="http-error"?new Response(null,{status:503}):Response.json({SitePrices:rows});
      default:return new Response(null,{status:404});
    }
  });
  const catalogue=await feed.catalogue();assertPanelCatalogue(catalogue,p);
  return validateShadowBatch(p,await feed.prices(catalogue),day);
}
export async function readinessChecks(tape:Tape,p:Panel,day:number):Promise<ReadinessCheck[]>{
  const cases: [Fault,string,boolean,string][]=[
    ["none","QLD-shaped feed",true,"Catalogue + all expected prices decoded"],
    ["duplicate","Repeated report",true,"Identical quote stored only once"],
    ["stockout","Fuel unavailable",true,"9999 becomes null, never an expensive price"],
    ["truncated","Missing reports",false,"Partial snapshot blocked"],
    ["conflict","Conflicting duplicate",false,"Same close with different prices blocked"],
    ["stale","Stale close",false,"Older simulated transaction blocked"],
    ["future","Future close",false,"Not-yet-observed close blocked"],
    ["bad-price","Invalid price",false,"Out-of-range quote cannot publish"],
    ["unknown","Unknown station",false,"Expected station/fuel coverage fails"],
    ["catalogue-gap","Catalogue mismatch",false,"Missing station prevents accepting batch"],
    ["http-error","Provider outage",false,"No update on failed fetch"],
  ];
  return Promise.all(cases.map(async([fault,name,accept,detail])=>{
    try{
      const rows=await decodeShadow(tape,p,day,fault);
      const valid=rows.length===p.pairs.length&&(fault!=="stockout"||rows.find(q=>key(q)===key(p.pairs[0]))?.tenths===null);
      return {name,passed:accept&&valid,detail:accept&&valid?detail:"Unexpected acceptance or coverage"};
    }catch{return {name,passed:!accept,detail:accept?"Unexpected rejection":detail}}
  }));
}
type Issued=Omit<AuditPrediction,"outcome"|"bestLaterCpl">;
export type StoredClose={day:number;capturedAt:number;quotes:Quote[];issued:Issued[];checks:ReadinessCheck[]};
export function issuePredictions(tape:Tape,day:number,quotes:Quote[]):Issued[]{
  const names=new Map(tape.sites.map(s=>[s.id,s.name]));
  return quotes.flatMap(q=>{
    if(!isModelGrade(q.grade)||!Object.hasOwn(tape.phase6[q.grade].rows,q.siteId))return [];
    const f=phase6At(tape.phase6[q.grade],q.siteId,day,q.tenths);
    if(!f)return []; // no model, no invented forecast or wait advice
    const quote={stationId:q.siteId,grade:q.grade,observationAt:new Date(q.reportedAt).toISOString(),pumpCpl:f.tenths/10,
      modelSupported:true,consistentlyCheap:f.consistentlyCheap,waitCostCpl:f.waitCostCpl,phase4BuyNow:f.phase4BuyNow};
    return [1,3,5].map(horizon=>({day,stationId:q.siteId,stationName:names.get(q.siteId)??q.siteId,grade:q.grade,horizon,price:f.tenths/10,
      action:forecastVerdict(quote,horizon,1,!f.consistentlyCheap),model:PHASE6_MODEL}));
  });
}
export function settleShadow(closes:readonly StoredClose[]):AuditPrediction[]{
  const through=Math.max(-1,...closes.map(c=>c.day)),byDay=new Map(closes.map(c=>[c.day,new Map(c.quotes.map(q=>[key(q),q]))]));
  return closes.flatMap(c=>c.issued.map(a=>{
    const base={...a,bestLaterCpl:null};
    if(a.action==="WATCH")return {...base,outcome:"abstained" as const};
    if(through<a.day+a.horizon)return {...base,outcome:"pending" as const};
    const prices=Array.from({length:a.horizon},(_,i)=>byDay.get(a.day+i+1)?.get(key({siteId:a.stationId,grade:a.grade as Fuel}))?.tenths);
    if(prices.some(p=>p===undefined||p===null))return {...base,outcome:"incomplete" as const};
    const min=Math.min(...prices as number[])/10,canSave=a.price-min>2.001;
    return {...a,bestLaterCpl:min,outcome:((a.action==="WAIT")===canSave?"correct":"incorrect") as "correct"|"incorrect"};
  }));
}
async function readCloses(env:Environment):Promise<StoredClose[]>{
  const rows=await env.DB.prepare("SELECT payload FROM validation_closes ORDER BY day").bind().all<{payload:string}>();
  return rows.results.map(r=>JSON.parse(r.payload) as StoredClose);
}
async function advance(env:Environment,tape:Tape,slot:number|null,now=Date.now()){
  const previous=await env.DB.prepare("SELECT day FROM validation_closes ORDER BY day DESC LIMIT 1").bind().first<{day:number}>();
  const day=(previous?.day??DEMO_DAY-1)+1;if(day>LAST)return false;
  if(slot!==null&&await env.DB.prepare("SELECT day FROM validation_closes WHERE schedule_slot=?").bind(slot).first())return false;
  const panel=shadowPanel(tape);
  const checks=await readinessChecks(tape,panel,day);
  if(checks.some(c=>!c.passed))throw Error("shadow readiness check failed");
  const quotes=await decodeShadow(tape,panel,day);
  const payload:StoredClose={day,capturedAt:now,quotes,issued:issuePredictions(tape,day,quotes),checks};
  // A close is an immutable, atomic record of normalized quotes + issued
  // predictions. Duplicate and racing requests cannot replace it. No backfill.
  await env.DB.prepare("INSERT OR IGNORE INTO validation_closes(day,captured_at,schedule_slot,payload) VALUES(?,?,?,?)")
    .bind(day,now,slot,JSON.stringify(payload)).run();
  return true;
}
export async function scheduledShadow(env:Environment,tape:Tape,now:number){
  if(!env.DB)return;
  await advance(env,tape,Math.floor(now/3600000),now);
}
async function status(env:Environment,tape:Tape):Promise<ShadowStatus>{
  const panel=shadowPanel(tape),closes=await readCloses(env),latest=closes.at(-1),predictions=settleShadow(closes);
  const audit={pending:0,correct:0,incorrect:0,incomplete:0,abstained:0};
  for(const p of predictions)audit[p.outcome]++;
  return {mode:"simulation",firstDay:DEMO_DAY,lastDay:LAST,through:latest?.day??null,closes:closes.length,stations:panel.sites.length,pairs:panel.pairs.length,
    grades:new Set(panel.pairs.map(q=>q.grade)).size,latestAt:latest?.capturedAt??null,checks:latest?.checks??[],audit,
    // Latest issued plus latest settled predictions so pending rows cannot
    // hide all recent outcomes. Scope bounded for small mobile response.
    predictions:[...predictions.filter(p=>p.outcome==="pending").slice(-18),...predictions.filter(p=>p.outcome!=="pending").slice(-42)].sort((a,b)=>b.day-a.day),
    nextDay:latest?.day===LAST?null:(latest?.day??DEMO_DAY-1)+1};
}
export async function handleShadow(request:Request,env:Environment,tape:Tape):Promise<Response>{
  const json=(data:object,code=200)=>Response.json(data,{status:code,headers:{"Cache-Control":"private, no-store"}});
  if(!env.DB)return json({error:"Shadow database unavailable"},503);
  if(request.method==="GET")return json(await status(env,tape));
  if(request.method!=="POST")return json({error:"Method not allowed"},405);
  if(request.headers.get("origin")!==new URL(request.url).origin||(request.headers.get("sec-fetch-site")??"same-origin")!=="same-origin"||
     request.headers.get("x-fueltiming-validation")!=="shadow")return json({error:"Forbidden"},403);
  // No user-supplied feed, token, host, data or day. Replay at most seven next
  // closes; no rewinding or changing the original price/prediction ledger.
  const n=new URL(request.url).searchParams.get("count")==="7"?7:1;
  try{for(let i=0;i<n;i++)if(!await advance(env,tape,null))break;return json(await status(env,tape))}
  catch{return json({error:"Intake blocked; last accepted closes retained. Retry from the validation page."},503)}
}
