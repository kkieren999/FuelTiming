// Phase 11: receipt totals, learned routine and a separate simulated price comparison.
// All dollar comparisons are signed against the same station/fuel's seven observed
// daily closes ending on the purchase day. No future prices or receipt discounts.
import { parseOdometer } from "./vehicle-intelligence";
import type { FuelUpContext } from "./fuel-up-entry";
import type { Board } from "./board";
import { recordFill, deleteFill, estimateCadence, type Fill, type RefillInterval } from "./fuel-card";

export type DemoWindow = {stationId:string;grade:string;day:number;tenths:number[]};
export type DemoEvidence = Record<string,DemoWindow>;
export const SAMPLE_CARD_KEY="fueltiming.sample-card.v1";
const SAMPLE="sample-car";
const validPrice=(v:unknown):v is number=>typeof v==="number"&&Number.isInteger(v)&&v>0&&v<=10000;
const validAmount=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v)&&v>0&&v<=1000;

export function demoWindow(board:Board|null,offset=0):DemoWindow|null {
  const h=board?.history,s=board?.selected;
  if(board?.source!=="demo"||!h||!s||!Number.isInteger(h.day)||h.day<0||
     !Number.isInteger(offset)||offset<0||h.day-offset<6||
     h.station.at(-1)!==s.tenths||!validPrice(s.tenths))return null;
  const end=h.station.length-offset,prices=h.station.slice(Math.max(0,end-7),end);
  if(end<7||prices.length!==7||!prices.every(validPrice))return null;
  return {stationId:s.id,grade:board.grade,day:h.day-offset,tenths:prices};
}

export function matchedWindow(fill:Fill,value:unknown):DemoWindow|null {
  if(fill.vehicleId!==SAMPLE||!value||typeof value!=="object")return null;
  const x=value as Partial<DemoWindow>;
  if(!fill.stationId||!fill.grade||!validAmount(fill.pumpCpl)||
     x.stationId!==fill.stationId||x.grade!==fill.grade||!Number.isInteger(x.day)||x.day!<6||
     !Array.isArray(x.tenths)||x.tenths.length!==7||!x.tenths.every(validPrice)||
     x.tenths[6]/10!==fill.pumpCpl)return null;
  return {stationId:x.stationId!,grade:x.grade!,day:x.day!,tenths:[...x.tenths]};
}

// Stamp only a sample observation that still matches the exact close seen
// when the log dialog opened. A stale or changed replay is not comparable.
export function captureDemoEvidence(board:Board|null,context:FuelUpContext,fill:Fill,now:number):DemoWindow|null {
  const window=demoWindow(board);
  const step=(board?.timing?.stepSeconds??300)*1000;
  const age=board?now-board.checkedAt:Infinity;
  if(context.source!=="demo"||!window||window.day!==context.simulationDay||
    !Number.isFinite(age)||age<0||age>=step||age>=30*60_000||!board||!(board.validForMs>0)||
    context.stationId!==fill.stationId||context.grade!==fill.grade||context.quotedCpl!==fill.pumpCpl)return null;
  return matchedWindow(fill,window);
}

export function loadEvidence(fills:readonly Fill[],raw:unknown):DemoEvidence {
  const clean:DemoEvidence=Object.create(null);
  if(!raw||typeof raw!=="object")return clean;
  for(const f of fills){
    if(!Object.hasOwn(raw,f.id))continue;
    const match=matchedWindow(f,(raw as Record<string,unknown>)[f.id]);
    if(match)clean[f.id]=match;
  }
  return clean;
}

export function fillPerformance(fill:Fill,evidence?:DemoWindow|null) {
  const litres=validAmount(fill.litres)?fill.litres:null;
  const spendCents=litres!==null&&validAmount(fill.paidCpl)?Math.round(litres*fill.paidCpl):null;
  const window=matchedWindow(fill,evidence);
  if(!window)return {litres,spendCents,gapCpl:null,nearBest:null,comparisonCents:null};
  const pump=window.tenths[6],gap=(pump-Math.min(...window.tenths))/10;
  const average=window.tenths.reduce((a,b)=>a+b,0)/7;
  // Round each signed pump comparison to a cent; preserve losses.
  // Normalize negative zero for values below half a cent.
  const raw=litres===null?null:(average-pump)*litres/10;
  const diff=raw===null?null:Math.sign(raw)*Math.round(Math.abs(raw))||0;
  return {litres,spendCents,gapCpl:gap,nearBest:gap<=2,comparisonCents:diff};
}

export function fuelPerformance(fills:readonly Fill[],vehicleId:string,now:string,evidence:DemoEvidence={}) {
  const records=fills.filter(f=>f.vehicleId===vehicleId&&Number.isFinite(Date.parse(f.at))&&Date.parse(f.at)<=Date.parse(now));
  let scored=0,nearBest=0,compared=0,comparisonCents=0,spendRecords=0,spendCents=0,litreRecords=0,litres=0;
  for(const f of records){
    const row=fillPerformance(f,Object.hasOwn(evidence,f.id)?evidence[f.id]:null);
    if(row.nearBest!==null){scored++;if(row.nearBest)nearBest++}
    if(row.comparisonCents!==null){compared++;comparisonCents+=row.comparisonCents}
    if(row.spendCents!==null){spendRecords++;spendCents+=row.spendCents}
    if(row.litres!==null){litreRecords++;litres+=row.litres}
  }
  return {stamps:records.length,scored,nearBest,timingScore:scored?Math.round(100*nearBest/scored):null,
    compared,comparisonCents:compared?comparisonCents:null,spendRecords,spendCents:spendRecords?spendCents:null,
    litreRecords,litres:litreRecords?Math.round(litres*100)/100:null};
}

export function learnedRoutine(fills:readonly Fill[],vehicleId:string,now:string,starter?:RefillInterval|null) {
  // Typical purchase is a measurement of receipt volumes, not tank capacity.
  const known=fills.filter(f=>f.vehicleId===vehicleId&&Date.parse(f.at)<=Date.parse(now)&&validAmount(f.litres))
    .sort((a,b)=>Date.parse(b.at)-Date.parse(a.at)).slice(0,8).map(f=>f.litres!).sort((a,b)=>a-b);
  const n=known.length;
  const typicalLitres=n<3?null:Math.round((known[Math.floor((n-1)/2)]+known[Math.ceil((n-1)/2)])/2*10)/10;
  return {cadence:estimateCadence(fills,vehicleId,now,starter),volumeRecords:n,typicalLitres};
}

export function editReceipt(fills:readonly Fill[],id:string,litres:string,paid:string,now:string,odometer?:string,tank?:"full"|"partial"|"unknown"):Fill[] {
  const old=fills.find(f=>f.id===id);
  if(!old)throw Error("Fuel-up no longer exists.");
  const parse=(v:string,label:string)=>{
    if(!v.trim())return undefined;
    const n=Number(v);
    if(!validAmount(n))throw Error("Enter a valid "+label+".");
    return n;
  };
  return recordFill(deleteFill(fills,id),{...old,litres:parse(litres,"number of litres"),paidCpl:parse(paid,"price in cents per litre"),odometerKm:odometer===undefined?old.odometerKm:parseOdometer(odometer),fullTank:tank===undefined?old.fullTank:tank==="unknown"?undefined:tank==="full"},now);
}
