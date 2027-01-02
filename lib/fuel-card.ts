// Experimental in-app refuel stamp card. No account, tracking, cloud sync,
// external Wallet credentials or production integration. Never infer that a
// driver's tank is safe to wait from receipt/stamp cadence alone.
export type Fill = {
  id: string
  vehicleId: string
  at: string // ISO timestamp with explicit timezone
  stationId?: string
  grade?: string
  litres?: number
  paidCpl?: number // cents per litre AFTER any discount, if user provides
  pumpCpl?: number // separate undiscounted quote, if user knows it
  fullTank?: boolean // undefined means not recorded, not "full"
  odometerKm?: number
}
export type Confirmation = {
  vehicleId: string
  confirmedAt: string
  maxSafeWaitDays: number // user's explicit conservative 0–5 day limit
}
const DAY=86_400_000
const ISO=/T.*(?:Z|[+-]\d\d:\d\d)$/
function epoch(s:string):number {
  const t=Date.parse(s)
  if (!ISO.test(s)||!Number.isFinite(t)) throw new Error("Use an ISO timestamp with a timezone")
  return t
}
function validNumber(v: number|undefined, name:string, max:number):void {
  if (v!==undefined&&(!Number.isFinite(v)||v<=0||v>max)) throw new Error("Invalid "+name)
}
export function recordFill(fills:readonly Fill[],fill:Fill,now:string):Fill[] {
  const t=epoch(fill.at),n=epoch(now)
  if (!fill.id.trim()||!fill.vehicleId.trim()) throw new Error("Missing fill or vehicle ID")
  if (t>n) throw new Error("Cannot stamp a future visit")
  if (fills.some(f=>f.id===fill.id || (f.vehicleId===fill.vehicleId&&epoch(f.at)===t)))
    throw new Error("Duplicate fuel-up")
  validNumber(fill.litres,"litres",1000)
  validNumber(fill.paidCpl,"paid cents/L",1000)
  validNumber(fill.pumpCpl,"pump cents/L",1000)
  if (fill.odometerKm!==undefined&&(!Number.isFinite(fill.odometerKm)||fill.odometerKm<0))
    throw new Error("Invalid odometer")
  return [...fills,{...fill}].sort((a,b)=>epoch(a.at)-epoch(b.at))
}
export function deleteFill(fills:readonly Fill[],id:string):Fill[] {
  return fills.filter(f=>f.id!==id).map(f=>({...f}))
}
function quantile(xs:number[],q:number):number{
  const sorted=[...xs].sort((a,b)=>a-b),i=(sorted.length-1)*q,lo=Math.floor(i)
  return sorted[lo]+(sorted[Math.min(lo+1,sorted.length-1)]-sorted[lo])*(i-lo)
}
export const REFILL_INTERVAL_OPTIONS = [1,2,3,5,7,10,14,21,30] as const;
export type RefillInterval = typeof REFILL_INTERVAL_OPTIONS[number];
export function normalizeRefillInterval(v:unknown):RefillInterval|null {
  return REFILL_INTERVAL_OPTIONS.find(days=>days===v)??null;
}
export type Cadence = {
  /** An estimate based on stated preference, not a measured tank range. */
  source?:"starting"|"blending";

  lastFillAt:string|null
  intervals:number
  medianDays:number|null
  earlyDays:number|null
  lateDays:number|null
  nextRoutineWindow:{from:string;to:string}|null
  consistency:"not-enough-history"|"variable"|"regular"
  message:string
}
export function estimateCadence(fills:readonly Fill[],vehicleId:string,now:string,starter?:RefillInterval|null):Cadence {
  const n=epoch(now)
  const visits=fills.filter(f=>f.vehicleId===vehicleId&&epoch(f.at)<=n)
      .sort((a,b)=>epoch(a.at)-epoch(b.at))
  const last=visits.at(-1)?.at??null
  const intervals=visits.slice(1).map((f,i)=>(epoch(f.at)-epoch(visits[i].at))/DAY)
      .filter(x=>Number.isFinite(x)&&x>0).slice(-8)
  const starting=normalizeRefillInterval(starter);
  // With one to three measured intervals, progressively replace the user's
  // starting estimate with their observed median. Four intervals (five visits)
  // are enough for the existing observed routine to take over completely.
  // No artificial visits or claims of regularity; the prior cannot confirm range.
  if(intervals.length<4 && starting!==null){
    const w=intervals.length/4;
    const med=starting*(1-w)+(intervals.length?quantile(intervals,.5):starting)*w;
    const early=starting*(1-w)+(intervals.length?quantile(intervals,.2):starting)*w;
    const late=starting*(1-w)+(intervals.length?quantile(intervals,.8):starting)*w;
    return {source:intervals.length?"blending":"starting",lastFillAt:last,intervals:intervals.length,
      medianDays:med,earlyDays:early,lateDays:late,
      nextRoutineWindow:last?{from:new Date(epoch(last)+early*DAY).toISOString(),to:new Date(epoch(last)+late*DAY).toISOString()}:null,
      consistency:"not-enough-history",message:"Estimated refill routine based on your preference and recorded visits. Not a measure of fuel remaining."};
  }
  if(intervals.length<4 || !last)return {lastFillAt:last,intervals:intervals.length,medianDays:null,
      earlyDays:null,lateDays:null,nextRoutineWindow:null,consistency:"not-enough-history",
      message:"Log at least five visits to estimate your usual refill routine."}
  const med=quantile(intervals,.5),early=quantile(intervals,.20),late=quantile(intervals,.80)
  const regular=(late-early)/med<=.6
  const from=new Date(epoch(last)+early*DAY).toISOString()
  const to=new Date(epoch(last)+late*DAY).toISOString()
  return {lastFillAt:last,intervals:intervals.length,medianDays:med,earlyDays:early,lateDays:late,
      nextRoutineWindow:{from,to},consistency:regular?"regular":"variable",
      message:regular?"Estimated visit routine, not a measure of fuel remaining.":
      "Your fill-up intervals vary; check your actual range instead of relying on the routine."}
}
export function timingHorizon(cadence:Cadence,vehicleId:string,confirmation:Confirmation|null,now:string):
  {horizon:number|null;reason:string;routineDays:number|null} {
  const n=epoch(now)
  const routineDays=cadence.nextRoutineWindow&&cadence.consistency==="regular"
     ? Math.max(0,Math.floor((epoch(cadence.nextRoutineWindow.from)-n)/DAY)):null
  // Ordinarily ask for tank/range confirmation on each new buy/wait session.
  // A prior confirmation is invalid after 24h or after a new fill.
  if(!confirmation||confirmation.vehicleId!==vehicleId||
     !Number.isInteger(confirmation.maxSafeWaitDays)||confirmation.maxSafeWaitDays<0||
     confirmation.maxSafeWaitDays>5)return {horizon:null,reason:"Confirm how long you can safely wait.",routineDays}
  const t=epoch(confirmation.confirmedAt)
  if(t>n||n-t>=DAY||(cadence.lastFillAt!==null&&t<epoch(cadence.lastFillAt)))
    return {horizon:null,reason:"Update your fuel range before deciding to wait.",routineDays}
  if(confirmation.maxSafeWaitDays===0)return {horizon:0,reason:"You've confirmed you need fuel now.",routineDays}
  // Visits can only shorten a user-confirmed safe waiting limit. They never
  // establish a safe limit or instruct waiting beyond actual vehicle range.
  const horizon=Math.min(5,confirmation.maxSafeWaitDays,routineDays??5)
  return {horizon,reason:horizon<confirmation.maxSafeWaitDays
     ?"Your usual refill window is approaching; reassess sooner."
     :"Use your confirmed safe waiting limit; reassess daily or when driving changes.",routineDays}
}
export function scorecard(fills:readonly Fill[],vehicleId:string,now:string,starter?:RefillInterval|null){
  const n=epoch(now)
  const rows=fills.filter(f=>f.vehicleId===vehicleId&&epoch(f.at)<=n)
  let knownLitres=0,knownSpend=0,litreRecords=0,spendRecords=0
  for(const f of rows){
    if(f.litres!==undefined){knownLitres+=f.litres;litreRecords++}
    if(f.litres!==undefined&&f.paidCpl!==undefined){knownSpend+=f.litres*f.paidCpl/100;spendRecords++}
  }
  return {stamps:rows.length,knownLitres:litreRecords?knownLitres:null,litreRecords,
     knownSpendAud:spendRecords?Math.round(knownSpend*100)/100:null,spendRecords,
     cadence:estimateCadence(rows,vehicleId,now,starter)}
}
// Optional post-session timing score. Compare like-for-like verified observed
// pump quotes at the same station/fuel, not a discounted receipt or guessed
// lowest price. The caller must attest full coverage and matching clock; do
// not use live/intraday receipts with a daily-close oracle unless compatible.
export type TimingBenchmark={stationId:string;grade:string;decisionAt:string;deadlineAt:string;
  minObservedPumpCpl:number;actualComparablePumpCpl:number;fullCoverage:boolean;clockMatched:boolean}
export function timingResult(fill:Fill,b:TimingBenchmark,now:string):
 {status:"pending"|"unavailable"|"near-best"|"above-best";gapCpl:number|null}{
  const start=epoch(b.decisionAt),end=epoch(b.deadlineAt),t=epoch(fill.at)
  if(epoch(now)<end)return {status:"pending",gapCpl:null}
  if(!b.fullCoverage||!b.clockMatched||b.stationId!==fill.stationId||b.grade!==fill.grade||
      end<start||end-start>5*DAY||t<start||t>end||
      !Number.isFinite(b.minObservedPumpCpl)||!Number.isFinite(b.actualComparablePumpCpl)||
      b.minObservedPumpCpl<=0||b.actualComparablePumpCpl<=0||
      b.actualComparablePumpCpl<b.minObservedPumpCpl-.11)
    return {status:"unavailable",gapCpl:null}
  const gap=Math.max(0,b.actualComparablePumpCpl-b.minObservedPumpCpl)
  return {status:gap<=2.001?"near-best":"above-best",gapCpl:Math.round(gap*10)/10}
}
