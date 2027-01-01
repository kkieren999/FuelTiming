// Phase 6 frozen-model adapter for the synthetic replay; no proxy forecasts.
import type { Board } from "./board";
import { realVehicleId } from "./vehicle-garage";
import { validOdometer } from "./vehicle-intelligence";
import { PHASE6_MODEL } from "./phase6";
import { LIVE_MODEL, ADAPTIVE_MODEL } from "./live-forecast";
import { isFuel } from "./fuels";
import { recordFill, type Fill, type TimingBenchmark } from "./fuel-card";
import { demoWindow, loadEvidence, type DemoEvidence } from "./fuel-intelligence";
import type { QuoteForecast } from "./personal-timing";

export const FUEL_CARD_KEY = "fueltiming.fuel-card.v1";
export const VEHICLE = "my-car";
export const SAMPLE_VEHICLE = "sample-car";
const DAY = 86_400_000;
function finite(x: unknown): x is number { return typeof x === "number" && Number.isFinite(x); }
function cents(x: number|null|undefined): number|null { return finite(x) && x > 0 ? x/10 : null; }
// Accept only the server's frozen forecast for this exact station, grade,
// synthetic close and current pump quote. A missing prediction means watch.
export function frozenForecast(board:Board|null,now:number):QuoteForecast|null {
  const s=board?.selected,h=board?.history,t=board?.timing,f=board?.phase6;
  if(!board||board.source!=="demo"||!s||!h||!t||!f||f.model!==PHASE6_MODEL||
      !finite(s.tenths)||s.tenths<=0||!finite(now)||!finite(board.checkedAt)||
      board.checkedAt>now||now-board.checkedAt>=30*60_000||
      !finite(board.validForMs)||board.validForMs<=0||
      !Number.isInteger(h.day)||t.day!==h.day||f.day!==h.day||h.station.at(-1)!==s.tenths||
      h.station.length!==h.market.length||(board.grade!=="E10"&&board.grade!=="U91")||
      f.grade!==board.grade||f.stationId!==s.id||f.tenths!==s.tenths||
      typeof f.consistentlyCheap!=="boolean"||f.waitCostCpl.length!==5||!f.waitCostCpl.every(finite)||
      f.phase4BuyNow.length!==5||!f.phase4BuyNow.every(x=>typeof x==="boolean"))return null;
  if(t.current&&(t.current.siteId!==s.id||t.current.grade!==board.grade||t.current.tenths!==s.tenths||t.current.day!==h.day))return null;
  const step=finite(t.stepSeconds)&&Number.isInteger(t.stepSeconds)&&t.stepSeconds>0?t.stepSeconds*1000:undefined;
  if(step!==undefined&&now>=board.checkedAt+step)return null;
  return {stationId:s.id,grade:board.grade,observationAt:new Date(board.checkedAt).toISOString(),
    pumpCpl:s.tenths/10,modelSupported:true,consistentlyCheap:f.consistentlyCheap,
    waitCostCpl:f.waitCostCpl,phase4BuyNow:f.phase4BuyNow,simulationDay:f.day,simulationStepMs:step};
}

/** Never reuse a model result for another station, fuel, or price. The live
 * calculation has its own policy, and no simulated clock or Phase 4 teacher. */
export function liveForecast(board:Board|null,now:number):QuoteForecast|null {
  const s=board?.selected,f=board?.livePrediction;
  if(!board||board.source!=="qld"||!s||!f||(f.model!==LIVE_MODEL&&f.model!==ADAPTIVE_MODEL)||!finite(now)||!finite(board.checkedAt)||
    board.checkedAt>now||now-board.checkedAt>=30*60_000||!finite(board.validForMs)||board.validForMs<=0||
    (board.grade!=="E10"&&board.grade!=="U91")||f.stationId!==s.id||f.grade!==board.grade||
    f.checkedAt!==board.checkedAt||!finite(s.tenths)||s.tenths<=0||f.tenths!==s.tenths||
    f.day!==Math.floor((board.checkedAt+10*3600000)/DAY)||
    (f.model===LIVE_MODEL?(f.samples<30||f.weeks<10):(!f.learning||f.learning.mode!=="validated"||f.learning.validationDays<21||!f.learning.trainingThrough||!finite(Date.parse(f.learning.trainingThrough))||Date.parse(f.learning.trainingThrough)>board.checkedAt||f.samples<20||board.checkedAt-Date.parse(f.learning.trainingThrough)>4*DAY))||
    !Array.isArray(f.meanDeltaCpl)||f.meanDeltaCpl.length!==5||!f.meanDeltaCpl.every(finite)||
    !Array.isArray(f.decisions)||f.decisions.length!==5||!f.decisions.every(v=>v==="FILL UP"||v==="WAIT"||v==="WATCH"))return null;
  const probability=(v:readonly number[])=>Array.isArray(v)&&v.length===5&&v.every((x,i)=>finite(x)&&x>=0&&x<=1&&(i===0||x>=v[i-1]));
  if(!probability(f.riseProbability)||!probability(f.savingProbability))return null;
  return {stationId:s.id,grade:board.grade,observationAt:new Date(board.checkedAt).toISOString(),pumpCpl:s.tenths/10,
    modelSupported:true,consistentlyCheap:false,waitCostCpl:f.meanDeltaCpl,phase4BuyNow:[null,null,null,null,null],
    liveDecisions:f.decisions,validUntilAt:board.checkedAt+30*60_000};
}
export function currentForecast(board:Board|null,now:number):QuoteForecast|null {
  return board?.source==="qld"?liveForecast(board,now):frozenForecast(board,now);
}

// Treat local storage as untrusted; no fabricated records, future visits,
// malformed dates or unknown optional fields. Never use generated samples here.
function readFuelCard(raw:string|null,now:string,accept:(id:unknown)=>boolean):Fill[] {
  if(!raw)return [];
  try {
    const source:unknown=JSON.parse(raw);
    if(!Array.isArray(source))return [];
    const rows:Fill[]=[];
    const ids=new Set<string>(), visits=new Set<string>();
    // Retain every valid stored visit, not just the most recent 1000.
    for(const x of source){
      if(!x||typeof x!=="object"||typeof x.vehicleId!=="string"||!accept(x.vehicleId)||typeof x.id!=="string"||typeof x.at!=="string")continue;
      const row:Fill={id:x.id.slice(0,100),vehicleId:x.vehicleId,at:x.at};
      if(typeof x.stationId==="string"&&/^\d{1,15}$/.test(x.stationId))row.stationId=x.stationId;
      if(isFuel(x.grade))row.grade=x.grade;
      if(finite(x.litres)&&x.litres>0&&x.litres<=1000)row.litres=x.litres;
      if(finite(x.paidCpl)&&x.paidCpl>0&&x.paidCpl<=1000)row.paidCpl=x.paidCpl;
      if(typeof x.fullTank==="boolean")row.fullTank=x.fullTank;
      if(finite(x.pumpCpl)&&x.pumpCpl>0&&x.pumpCpl<=1000)row.pumpCpl=x.pumpCpl;
      if(validOdometer(x.odometerKm))row.odometerKm=x.odometerKm;
      try{
        const validated=recordFill([],row,now)[0], stamp=validated.vehicleId+":"+Date.parse(validated.at);
        if(ids.has(validated.id)||visits.has(stamp))continue;
        ids.add(validated.id);visits.add(stamp);rows.push(validated);
      }catch{/* skip invalid/duplicate stored row */}
    }
    return rows.sort((a,b)=>Date.parse(a.at)-Date.parse(b.at));
  }catch{return []}
}
export function loadFuelCard(raw:string|null,now:string,vehicleId:string=VEHICLE):Fill[] {return readFuelCard(raw,now,id=>id===vehicleId)}
export function loadGarageFuelCard(raw:string|null,now:string):Fill[] {return readFuelCard(raw,now,realVehicleId)}
export function brisbaneDate(ms:number) {return new Date(ms+10*3600000).toISOString().slice(0,10)}
const monthFormat=new Intl.DateTimeFormat("en-AU",{month:"long",year:"numeric",timeZone:"Australia/Brisbane"});
export type FuelCardMonth={key:string;label:string;fills:Fill[]};
/** Presentation only: group valid visits by Brisbane calendar month.
 * The original list is untouched and remains the input to personal timing. */
export function fuelCardMonths(fills:readonly Fill[],vehicleId:string,now:number):{current:FuelCardMonth;history:FuelCardMonth[]} {
  const keyAt=(ms:number)=>brisbaneDate(ms).slice(0,7);
  const key=keyAt(now);
  const groups=new Map<string,FuelCardMonth>();
  const ordered=fills.map(fill=>({fill,ms:Date.parse(fill.at)}))
    .filter(({fill,ms})=>fill.vehicleId===vehicleId&&Number.isFinite(ms)&&ms<=now)
    .sort((a,b)=>b.ms-a.ms);
  for(const {fill,ms} of ordered){
    const month=keyAt(ms);
    let group=groups.get(month);
    if(!group){group={key:month,label:monthFormat.format(ms),fills:[]};groups.set(month,group)}
    group.fills.push(fill);
  }
  return {current:groups.get(key)??{key,label:monthFormat.format(now),fills:[]},history:[...groups.values()]};
}
export function visitTimestamp(date:string,now:number) {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||date>brisbaneDate(now))throw Error("Choose today or a past date.");
  if(date===brisbaneDate(now))return new Date(now).toISOString();
  const s=date+"T12:00:00+10:00",t=Date.parse(s);
  if(!Number.isFinite(t)||brisbaneDate(t)!==date)throw Error("Choose a valid visit date.");
  return s;
}
// Six fictional visits, isolated from real receipts. Scores are calculated only on
// fully observed historical simulated closes, not real fuel purchases.
// Anchored to the demo history's clock, then mapped to illustrative visit dates.
export function exampleCard(board:Board|null,now:number) {
  const fills:Fill[]=[],benchmarks:Record<string,TimingBenchmark>={},evidence:DemoEvidence=Object.create(null);
  const site=board?.selected,h=board?.history;
  const iso=(ago:number)=>new Date(now-ago*DAY).toISOString();
  for(const [index,ago] of [41,34,27,20,13,6].entries()){
    const f:Fill={id:"sample-"+ago,vehicleId:SAMPLE_VEHICLE,at:iso(ago),stationId:site?.id,grade:board?.grade};
    const window=demoWindow(board,ago);
    if(window){f.litres=[37.2,42.1,45.4,40.8,43.5,39.7][index];f.fullTank=true;f.odometerKm=[50000,50575,51185,51735,52335,52905][index];f.pumpCpl=window.tenths[6]/10;f.paidCpl=f.pumpCpl;evidence[f.id]=window;}
    fills.push(f);
    if(board?.source!=="demo"||!site||!h)continue;
    const i=h.station.length-1-ago;
    if(i<2||i+2>=h.station.length)continue;
    const path=h.station.slice(i-2,i+3).map(cents);
    if(!path.every(finite))continue;
    const actual=path[2]!;
    benchmarks[f.id]={stationId:site.id,grade:board.grade,decisionAt:iso(ago+2),deadlineAt:iso(ago-2),
      minObservedPumpCpl:Math.min(...path as number[]),actualComparablePumpCpl:actual,fullCoverage:true,clockMatched:true};
  }
  return {fills,benchmarks,evidence};
}

// Sample persistence has a different key and a strictly separate vehicle ID.
export function loadSampleCard(raw:string|null,now:string):ReturnType<typeof exampleCard>|null {
  if(!raw)return null;
  try{
    const x=JSON.parse(raw);
    if(!x||!Array.isArray(x.fills))return null;
    const fills=loadFuelCard(JSON.stringify(x.fills),now,SAMPLE_VEHICLE);
    return {fills,benchmarks:{},evidence:loadEvidence(fills,x.evidence)};
  }catch{return null}
}
