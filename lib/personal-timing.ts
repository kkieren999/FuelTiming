// Phase 7 research policy, wired into the Phase 8 phone test. Canonical client decision contract; no network,
// no live-model promotion, no implied vehicle range from the stamp history.
import { estimateCadence, timingHorizon, timingResult, scorecard } from "./fuel-card"
import type { Fill, Confirmation, Cadence, TimingBenchmark } from "./fuel-card"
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
  consistentlyCheap:boolean;modelSupported:boolean;simulationDay?:number
}
export type Session={vehicleId:string;stationId:string;grade:string;startedAt:string;deadlineAt:string;simulationStartDay?:number;simulationDeadlineDay?:number}
export type Recommendation={
  action:"FILL UP"|"WAIT"|"CHECK RANGE"|"WATCH";message:string;cadence:Cadence|null;
  routine:Routine|null;confirmedDays:number|null;horizon:number|null;threshold:number|null;
  nextReviewAt:string|null;session:Session|null;policy:Policy
}
export function recommend(input:{
  policy:Policy;fills:readonly Fill[];vehicleId:string;stationId:string;grade:string;now:string;
  confirmation:Confirmation|null;quote:QuoteForecast|null;session?:Session|null
}):Recommendation{
  const {policy,vehicleId,stationId,grade,now,confirmation,quote,session}=input
  const empty:Recommendation={action:"CHECK RANGE",message:"Confirm how long you can safely wait.",cadence:null,routine:null,
    confirmedDays:null,horizon:null,threshold:null,nextReviewAt:null,session:null,policy}
  if(!validTime(now))return {...empty,message:"A current timestamp is required."}
  let cadence:Cadence
  try{cadence=estimateCadence(input.fills,vehicleId,now)}catch{return {...empty,message:"Check your saved fuel-up dates."}}
  const routine=relativeRoutine(cadence,now),base={...empty,cadence,routine}
  let checked
  try{checked=timingHorizon(cadence,vehicleId,confirmation,now)}catch{return {...base,message:"Confirm your current fuel range."}}
  if(checked.horizon===null||!confirmation)return {...base,message:checked.reason}
  const n=Date.parse(now)
  let confirmedDays=confirmation.maxSafeWaitDays
  // Even a still-valid confirmation ages: a 1-day confirmation from 23h
  // ago cannot establish another full day of waiting.
  confirmedDays=Math.max(0,Math.floor((Date.parse(confirmation.confirmedAt)+confirmedDays*DAY-n)/DAY))
  let activeSession:Session|null=null
  if(session){
    if(session.vehicleId!==vehicleId||session.stationId!==stationId||session.grade!==grade||
       !validTime(session.startedAt)||!validTime(session.deadlineAt)||Date.parse(session.startedAt)>n||
       Date.parse(session.deadlineAt)<Date.parse(session.startedAt)||
       Date.parse(session.deadlineAt)-Date.parse(session.startedAt)>5*DAY||
       (cadence.lastFillAt!==null&&Date.parse(cadence.lastFillAt)>Date.parse(session.startedAt)))
      return {...base,message:"The previous timing session has ended. Confirm a new session."}
    activeSession=session
    confirmedDays=Math.min(confirmedDays,Math.max(0,Math.floor((Date.parse(session.deadlineAt)-n)/DAY)))
  }
  if(confirmedDays===0)return {...base,action:"FILL UP",message:"No full-day wait fits within your confirmed range. Fill before your actual limit.",confirmedDays,horizon:0,session:activeSession}
  if(!quote||quote.stationId!==stationId||quote.grade!==grade||!quote.modelSupported||!validTime(quote.observationAt)||
      Date.parse(quote.observationAt)>n||n-Date.parse(quote.observationAt)>=DAY||!Number.isFinite(quote.pumpCpl)||quote.pumpCpl<=0)
    return {...base,action:"WATCH",message:"No fresh matching price. Check the actual pump quote; no wait advice.",confirmedDays}
  // In hosted demo mode a five-minute tick is one model day. Continue the
  // frozen wait-one-then-Phase4 policy on the next simulated close, rather
  // than repeatedly restarting Phase 6 until a wall-clock day has elapsed.
  const simulated = quote.simulationDay;
  const startDay = activeSession?.simulationStartDay;
  const deadlineDay = activeSession?.simulationDeadlineDay;
  if(activeSession && startDay!==undefined){
    if(!Number.isInteger(simulated)||simulated!<startDay||!Number.isInteger(deadlineDay))
      return {...base,message:"The demo replay restarted. Clear this timing check and confirm again."}
    confirmedDays=Math.min(confirmedDays,Math.max(0,deadlineDay!-simulated!))
    if(confirmedDays===0)return {...base,action:"FILL UP",message:"Your simulated waiting deadline has arrived. Check your actual range.",confirmedDays,horizon:0,session:activeSession}
  }
  const continuation=activeSession&&(n-Date.parse(activeSession.startedAt)>=DAY||
    (startDay!==undefined&&simulated!==undefined&&simulated>startDay))
  const effectivePolicy=continuation||(!quote.consistentlyCheap)?"phase4":policy
  const {horizon,threshold}=policyLimits(effectivePolicy,confirmedDays,routine)
  const nextSession:Session=activeSession?{...activeSession,deadlineAt:new Date(Math.min(Date.parse(activeSession.deadlineAt),n+horizon*DAY)).toISOString()}:
    {vehicleId,stationId,grade,startedAt:now,deadlineAt:new Date(n+horizon*DAY).toISOString()}
  if(simulated!==undefined&&Number.isInteger(simulated)){
    nextSession.simulationStartDay=startDay??simulated
    nextSession.simulationDeadlineDay=Math.min(deadlineDay??Infinity,simulated+horizon)
  }
  const detail={...base,confirmedDays,horizon,threshold,session:nextSession}
  if(horizon===0)return {...detail,action:"FILL UP",message:"Your routine or chosen timing policy favours filling now."}
  const guard=effectivePolicy==="phase4"||!quote.consistentlyCheap
  const v=quote.waitCostCpl[horizon-1],teacher=quote.phase4BuyNow[horizon-1]
  if(guard?typeof teacher!=="boolean":typeof v!=="number"||!Number.isFinite(v))
    return {...detail,action:"WATCH",message:"The forecast is unavailable. Check the price and your range; no wait advice."}
  const wait=guard?!teacher:(v as number)<=threshold
  if(!wait)return {...detail,action:"FILL UP",message:"The estimated cost of waiting outweighs the potential benefit."}
  return {...detail,action:"WAIT",message:"Consider waiting at most one day, then check your range and current price again. Do not wait if your plans or range change.",
    nextReviewAt:new Date(n+DAY).toISOString()}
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
