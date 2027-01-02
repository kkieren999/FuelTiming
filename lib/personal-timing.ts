// Phase 7 policy with Phase 9 deadline reliability. Canonical client decision contract; no network,
// no live-model promotion, no implied vehicle range from the stamp history.
import { estimateCadence, timingHorizon, timingResult, scorecard } from "./fuel-card"
import type { Fill, Confirmation, Cadence, TimingBenchmark, RefillInterval } from "./fuel-card"
export type Policy = "buy_now"|"phase4"|"phase6"|"phase6_hard_routine"|
  "uniform_cautious_0"|"uniform_cautious_half"|"personal_soft_zero"|"personal_soft_half"|
  "personal_median_buffer"|"personal_early_buffer"|"personal_hybrid"
export type Routine={early:number;median:number;late:number;regular:boolean}
const DAY=86_400_000
const validTime=(s:string)=>/T.*(?:Z|[+-]\d\d:\d\d)$/.test(s)&&Number.isFinite(Date.parse(s))
export function relativeRoutine(c:Cadence,now:string):Routine|null{
  if(c.lastFillAt===null||c.earlyDays===null||c.medianDays===null||c.lateDays===null)return null
  const elapsed=(Date.parse(now)-Date.parse(c.lastFillAt))/DAY
  return {early:c.earlyDays-elapsed,median:c.medianDays-elapsed,late:c.lateDays-elapsed,regular:c.consistency==="regular"}
}
// Matched to simulate.py: only a CURRENT confirmed limit is passed here.
export function policyLimits(policy:Policy,h:number,c:Routine|null){
  if(!Number.isInteger(h)||h<0||h>5)throw Error("Invalid confirmed deadline")
  let threshold=1
  if(policy==="buy_now")return {horizon:0,threshold}
  if(policy==="uniform_cautious_0")threshold=0
  if(policy==="uniform_cautious_half")threshold=.5
  if(!c?.regular)return {horizon:h,threshold}
  if(policy==="phase6_hard_routine")h=Math.min(h,Math.max(0,Math.floor(c.early)))
  if((policy==="personal_soft_zero"||policy==="personal_hybrid")&&c.median<=1)threshold=0
  if(policy==="personal_soft_half"&&c.median<=1)threshold=.5
  if(policy==="personal_median_buffer"||policy==="personal_hybrid")h=Math.min(h,Math.max(0,Math.floor(c.median)+1))
  if(policy==="personal_early_buffer")h=Math.min(h,Math.max(0,Math.floor(c.early)+1))
  return {horizon:h,threshold}
}
export type QuoteForecast={
  stationId:string;grade:string;observationAt:string;pumpCpl:number
  // Indexed by horizon-1. Values are risk-penalized cost of waiting in research units,
  // NOT exact promised fuel savings. Null = unavailable.
  waitCostCpl:readonly (number|null)[]
  phase4BuyNow:readonly (boolean|null)[]
  consistentlyCheap:boolean;modelSupported:boolean;simulationDay?:number;simulationStepMs?:number;
  /** Provisional historical-analogue policy, not the synthetic Phase 4/6 policy. */
  liveDecisions?:readonly ("FILL UP"|"WAIT"|"WATCH")[];validUntilAt?:number
}
// The same frozen model rule is reused by market-only background alerts.
// A market verdict is not a driver range confirmation or permission to wait.
export function forecastVerdict(quote:QuoteForecast,horizon:number,threshold:number,guard:boolean):"FILL UP"|"WAIT"|"WATCH" {
  if(!Number.isInteger(horizon)||horizon<1||horizon>5)return "WATCH"
  if(quote.liveDecisions){const v=quote.liveDecisions[horizon-1];return v==="WAIT"||v==="FILL UP"?v:"WATCH"}
  const v=quote.waitCostCpl[horizon-1],teacher=quote.phase4BuyNow[horizon-1]
  if(guard?typeof teacher!=="boolean":typeof v!=="number"||!Number.isFinite(v))return "WATCH"
  return (guard?!teacher:(v as number)<=threshold)?"WAIT":"FILL UP"
}
export type Session={
  vehicleId:string;stationId:string;grade:string;startedAt:string;deadlineAt:string;
  simulationStartDay?:number;simulationDeadlineDay?:number;simulationLastDay?:number;
  simulationEpochMs?:number;simulationStepMs?:number
}
export type Recommendation={
  action:"FILL UP"|"WAIT"|"CHECK RANGE"|"WATCH";message:string;cadence:Cadence|null;
  routine:Routine|null;confirmedDays:number|null;horizon:number|null;threshold:number|null;
  // confirmedDays/horizon are discrete forecast slots, not elapsed range.
  // The absolute deadline and remaining wall time are the safety constraints.
  remainingMs:number|null;deadlineAt:string|null;nextReviewAt:string|null;session:Session|null;policy:Policy
}
const iso=(t:number)=>new Date(t).toISOString()
export function recommend(input:{
  policy:Policy;fills:readonly Fill[];vehicleId:string;stationId:string;grade:string;now:string;
  confirmation:Confirmation|null;quote:QuoteForecast|null;session?:Session|null;starter?:RefillInterval|null
}):Recommendation{
  const {policy,vehicleId,stationId,grade,now,confirmation,quote,session}=input
  const empty:Recommendation={action:"CHECK RANGE",message:"Confirm how long you can safely wait.",cadence:null,routine:null,
    confirmedDays:null,horizon:null,threshold:null,remainingMs:null,deadlineAt:null,nextReviewAt:null,session:null,policy}
  if(!validTime(now))return {...empty,message:"A current timestamp is required."}
  const n=Date.parse(now)
  let cadence:Cadence
  try{cadence=estimateCadence(input.fills,vehicleId,now,input.starter)}catch{return {...empty,message:"Check your saved fuel-up dates."}}
  const routine=relativeRoutine(cadence,now),base={...empty,cadence,routine}
  if(!confirmation||confirmation.vehicleId!==vehicleId||!validTime(confirmation.confirmedAt)||
    !Number.isInteger(confirmation.maxSafeWaitDays)||confirmation.maxSafeWaitDays<0||confirmation.maxSafeWaitDays>5)
    return base
  const confirmedAt=Date.parse(confirmation.confirmedAt)
  if(confirmedAt>n||(cadence.lastFillAt!==null&&Date.parse(cadence.lastFillAt)>confirmedAt))
    return {...base,message:"Update your fuel range before deciding to wait."}
  let deadline=confirmedAt+confirmation.maxSafeWaitDays*DAY
  let activeSession:Session|null=null
  if(session){
    if(session.vehicleId!==vehicleId||session.stationId!==stationId||session.grade!==grade||
       !validTime(session.startedAt)||!validTime(session.deadlineAt)||Date.parse(session.startedAt)>n||
       Date.parse(session.deadlineAt)<Date.parse(session.startedAt)||
       Date.parse(session.deadlineAt)-Date.parse(session.startedAt)>5*DAY||
       (cadence.lastFillAt!==null&&Date.parse(cadence.lastFillAt)>Date.parse(session.startedAt)))
      return {...base,message:"The previous timing session has ended. Confirm a new session."}
    deadline=Math.min(deadline,Date.parse(session.deadlineAt))
    // Keep a shorter explicit range even if the price is missing or the verdict
    // becomes fill-now. Reconfirming later must not silently extend this plan.
    activeSession={...session,deadlineAt:iso(Math.max(Date.parse(session.startedAt),deadline))}
  }
  const started=activeSession?Date.parse(activeSession.startedAt):confirmedAt
  // Model horizons are daily-close slots anchored to the original plan. Wall
  // clock refreshes within a slot must not consume a whole day or restart it.
  const anchor=started+Math.floor((n-started)/DAY)*DAY
  let confirmedDays=Math.max(0,Math.min(5,Math.floor((deadline-anchor)/DAY)))
  const withLimit={...base,confirmedDays,remainingMs:Math.max(0,deadline-n),deadlineAt:iso(deadline),session:activeSession}
  if(activeSession&&deadline<=n)
    return {...withLimit,action:"FILL UP",message:"Your confirmed waiting limit has arrived. Fill up before running low.",confirmedDays:0,horizon:0}
  let checked
  try{checked=timingHorizon(cadence,vehicleId,confirmation,now)}catch{return {...base,message:"Confirm your current fuel range."}}
  if(checked.horizon===null)return {...withLimit,action:"CHECK RANGE",message:checked.reason,horizon:null}
  if(deadline<=n)return {...withLimit,action:"FILL UP",message:"You need fuel now. Fill up before running low.",confirmedDays:0,horizon:0}
  // No extrapolation to sub-day price forecasts after a partial final slot.
  if(confirmedDays===0)return {...withLimit,action:"WATCH",message:"Less than a full forecast day remains. Check your range and fill before your limit.",horizon:0}
  if(!quote||quote.stationId!==stationId||quote.grade!==grade||!quote.modelSupported||!validTime(quote.observationAt)||
      Date.parse(quote.observationAt)>n||n-Date.parse(quote.observationAt)>=DAY||!Number.isFinite(quote.pumpCpl)||quote.pumpCpl<=0||
      (quote.validUntilAt!==undefined&&(!Number.isFinite(quote.validUntilAt)||quote.validUntilAt<=n)))
    return {...withLimit,action:"WATCH",message:"No fresh matching price. Check the actual pump quote; no wait advice."}
  const observed=Date.parse(quote.observationAt)
  const simulated=quote.simulationDay,step=quote.simulationStepMs
  if((simulated!==undefined&&(!Number.isInteger(simulated)||simulated<0))||
     (step!==undefined&&(simulated===undefined||!Number.isInteger(step)||step<=0||step>DAY)))
    return {...withLimit,action:"WATCH",message:"The forecast clock is unavailable. Check again."}
  const epoch=simulated!==undefined&&step!==undefined?observed-simulated*step:undefined
  const startDay=activeSession?.simulationStartDay,deadlineDay=activeSession?.simulationDeadlineDay
  if(activeSession&&((startDay===undefined)!==(simulated===undefined)||
    (startDay!==undefined&&(!Number.isInteger(deadlineDay)||simulated!<(activeSession.simulationLastDay??startDay)||
      activeSession.simulationStepMs!==step||activeSession.simulationEpochMs!==epoch))))
    return {...withLimit,message:"The demo replay restarted. Clear this timing check and confirm again."}
  if(step!==undefined&&n>=observed+step)
    return {...withLimit,action:"WATCH",message:"A new simulated price is due. Refresh before deciding to wait."}
  if(startDay!==undefined){
    confirmedDays=Math.min(confirmedDays,Math.max(0,deadlineDay!-simulated!))
    if(confirmedDays===0)return {...withLimit,action:"FILL UP",message:"Your simulated waiting deadline has arrived. Check your actual range.",confirmedDays:0,horizon:0,
      session:{...activeSession!,simulationLastDay:simulated}}
  }
  const continuation=!!activeSession&&(anchor>started||(startDay!==undefined&&simulated!>startDay))
  const effectivePolicy=continuation||!quote.consistentlyCheap?"phase4":policy
  const {horizon,threshold}=policyLimits(effectivePolicy,confirmedDays,routine)
  // Real deadline and accelerated demo deadline are independent; a new
  // simulated close consumes a model day, not 24 hours of the driver's range.
  const wallHorizon=policyLimits(effectivePolicy,withLimit.confirmedDays,routine).horizon
  const boundedDeadline=Math.min(deadline,anchor+wallHorizon*DAY)
  const nextSession:Session={
    vehicleId,stationId,grade,startedAt:iso(started),deadlineAt:iso(boundedDeadline)
  }
  if(simulated!==undefined){
    nextSession.simulationStartDay=startDay??simulated
    nextSession.simulationDeadlineDay=Math.min(deadlineDay??Infinity,simulated+horizon)
    nextSession.simulationLastDay=simulated
    nextSession.simulationStepMs=step
    nextSession.simulationEpochMs=epoch
  }
  const detail={...withLimit,confirmedDays,horizon,threshold}
  if(horizon===0)return {...detail,action:"FILL UP",message:"Your routine or chosen timing policy favours filling now."}
  const guard=effectivePolicy==="phase4"||!quote.consistentlyCheap
  const verdict=forecastVerdict(quote,horizon,threshold,guard)
  if(verdict==="WATCH")
    return {...detail,action:"WATCH",message:quote.liveDecisions?"The historical evidence is mixed. Watch the reported price and fill sooner if needed.":"The forecast is unavailable. Check the price and your range; no wait advice."}
  if(verdict==="FILL UP")return {...detail,action:"FILL UP",message:quote.liveDecisions?"The provisional historical outlook favours filling now. Prices can still change.":"The estimated cost of waiting outweighs the potential benefit.",
    session:activeSession?nextSession:null}
  const review=Math.min(boundedDeadline,anchor+DAY,confirmedAt+DAY,
    step!==undefined?observed+step:Infinity,observed+DAY,quote.validUntilAt??Infinity)
  if(review<=n)return {...detail,action:"WATCH",message:"A new price or range check is due. Recheck before waiting."}
  return {...detail,action:"WAIT",message:simulated!==undefined
    ?"Recheck the price and your fuel range at the next simulated update. Fill sooner if needed."
    :quote.liveDecisions?"The provisional historical outlook suggests lower prices may be possible. Recheck the price and your actual range by the review time. Fill sooner if needed.":"Recheck the price and your fuel range by the review time. Fill sooner if needed.",
    remainingMs:boundedDeadline-n,deadlineAt:iso(boundedDeadline),session:nextSession,nextReviewAt:iso(review)}
}
// Score genuine visits against matured and compatible price observation windows.
// Never reward quantity or number of stamps. Unknown/missing outcome is unscored.
export function personalScore(fills:readonly Fill[],vehicleId:string,now:string,benchmarks:Readonly<Record<string,TimingBenchmark>>){
  const card=scorecard(fills,vehicleId,now)
  let eligible=0,nearBest=0,pending=0,unavailable=0
  const seen=new Set<string>()
  for(const f of fills){
    if(f.vehicleId!==vehicleId||Date.parse(f.at)>Date.parse(now)||seen.has(f.id))continue
    seen.add(f.id)
    const b=benchmarks[f.id]
    if(!b){unavailable++;continue}
    const outcome=timingResult(f,b,now)
    if(outcome.status==="pending")pending++
    else if(outcome.status==="unavailable")unavailable++
    else{eligible++;if(outcome.status==="near-best")nearBest++}
  }
  return {...card,timingScore:eligible?Math.round(100*nearBest/eligible):null,
    eligible,nearBest,pending,unavailable}
}
