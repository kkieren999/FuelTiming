// Phase 10: pure shared decision contract. Market-only monitoring never
// pretends a forecast horizon is a confirmed safe vehicle waiting limit.
import type { Fill, Confirmation } from "./fuel-card";
import { forecastVerdict, recommend, policyLimits, type QuoteForecast, type Session } from "./personal-timing";

export const ALERT_DAY_MS=86_400_000;
export const ALERT_VEHICLE="my-car";
export const DEFAULT_ALERT_HORIZON=3;
export type AlertPlan={confirmation:Confirmation; fillTimes:string[]; session?:Session|null};
export type AlertSignal="FILL"|"WATCH"|"REVIEW"|"NONE";
export type SmartResult={signal:AlertSignal;horizon:number;personalised:boolean;plan:AlertPlan|null;reason:string};
const iso=(ms:number)=>new Date(ms).toISOString();
const time=(x:unknown):x is string=>typeof x==="string"&&Number.isFinite(Date.parse(x))&&/T.*(?:Z|[+-]\d\d:\d\d)$/.test(x);
export const validAlertHorizon=(h:unknown):h is number=>Number.isInteger(h)&&Number(h)>=1&&Number(h)<=5;
// Share only selected vehicle's explicit confirmation and recent timestamps.
 // The server uses its existing anonymous alias, never real garage IDs or details.
export function anonymousAlertPlan(confirmation:Confirmation,fills:readonly Fill[],session:Session|null):AlertPlan {
 const alias={...confirmation,vehicleId:ALERT_VEHICLE};
 const fillTimes=fills.filter(f=>f.vehicleId===confirmation.vehicleId&&Date.parse(f.at)<=Date.parse(confirmation.confirmedAt)).slice(-9).map(f=>f.at);
 return {confirmation:alias,fillTimes,session:session?.vehicleId===confirmation.vehicleId?{...session,vehicleId:ALERT_VEHICLE}:null};
}
export function parsePlan(raw:unknown,station:string,grade:string,now:number):AlertPlan|null {
  if(!raw||typeof raw!=="object")return null;
  const p=raw as AlertPlan,c=p.confirmation,s=p.session;
  if(!c||c.vehicleId!==ALERT_VEHICLE||!time(c.confirmedAt)||Date.parse(c.confirmedAt)>now||
    now-Date.parse(c.confirmedAt)>=ALERT_DAY_MS||!validAlertHorizon(c.maxSafeWaitDays)||
    !Array.isArray(p.fillTimes)||p.fillTimes.length>9||p.fillTimes.some(x=>!time(x)||Date.parse(x)>Date.parse(c.confirmedAt)))return null;
  const confirmation={vehicleId:ALERT_VEHICLE,confirmedAt:iso(Date.parse(c.confirmedAt)),maxSafeWaitDays:c.maxSafeWaitDays};
  const fillTimes=[...new Set(p.fillTimes.map(x=>iso(Date.parse(x))))].sort();
  let session:Session|null=null;
  if(s){
    if(s.vehicleId!==ALERT_VEHICLE||s.stationId!==station||s.grade!==grade||!time(s.startedAt)||!time(s.deadlineAt)||
      Date.parse(s.startedAt)>Date.parse(c.confirmedAt)||Date.parse(s.deadlineAt)<Date.parse(s.startedAt)||
      Date.parse(s.deadlineAt)>Date.parse(c.confirmedAt)+c.maxSafeWaitDays*ALERT_DAY_MS||
      Date.parse(s.deadlineAt)-Date.parse(s.startedAt)>5*ALERT_DAY_MS||
      !Number.isInteger(s.simulationStartDay)||!Number.isInteger(s.simulationDeadlineDay)||
      !Number.isInteger(s.simulationLastDay)||!Number.isSafeInteger(s.simulationEpochMs)||
      s.simulationStepMs!==300_000||s.simulationStartDay!>s.simulationLastDay!||
      s.simulationDeadlineDay!<s.simulationStartDay!||s.simulationDeadlineDay!-s.simulationStartDay!>5)return null;
    session={vehicleId:ALERT_VEHICLE,stationId:station,grade,startedAt:iso(Date.parse(s.startedAt)),
      deadlineAt:iso(Date.parse(s.deadlineAt)),simulationStartDay:s.simulationStartDay,
      simulationDeadlineDay:s.simulationDeadlineDay,simulationLastDay:s.simulationLastDay,
      simulationEpochMs:s.simulationEpochMs,simulationStepMs:s.simulationStepMs};
  }
  return {confirmation,fillTimes,session};
}
export function smartSignal(quote:QuoteForecast|null,horizon:number,plan:AlertPlan|null,now:number):SmartResult {
  const empty:SmartResult={signal:"NONE",horizon,personalised:false,plan:null,reason:"No fresh supported model quote."};
  if(!validAlertHorizon(horizon)||!quote||!quote.modelSupported||!Number.isFinite(quote.pumpCpl)||quote.pumpCpl<=0||
    !time(quote.observationAt)||!Number.isInteger(quote.simulationDay)||quote.simulationStepMs!==300_000||
    Date.parse(quote.observationAt)>now||now>=Date.parse(quote.observationAt)+quote.simulationStepMs)
    return {...empty,plan}; // do not lose a plan solely because a report is missing
  if(plan){
    const p=parsePlan(plan,quote.stationId,quote.grade,now);
    if(p){
      const fills:Fill[]=p.fillTimes.map((at,i)=>({id:String(i),vehicleId:ALERT_VEHICLE,at}));
      const rec=recommend({policy:"personal_soft_zero",fills,vehicleId:ALERT_VEHICLE,stationId:quote.stationId,
        grade:quote.grade,now:iso(now),confirmation:p.confirmation,session:p.session,quote});
      // A simulation deadline or changed clock is a check/review prompt,
      // never real fuel advice. Retire this plan after its terminal review.
      if(rec.action==="CHECK RANGE"||(rec.action==="FILL UP"&&rec.horizon===0))
        return {signal:"REVIEW",horizon:rec.horizon??0,personalised:true,plan:null,reason:"Your saved timing check needs review."};
      return {signal:rec.action==="FILL UP"?"FILL":rec.action==="WAIT"?"WATCH":"NONE",
        horizon:rec.horizon??horizon,personalised:true,plan:rec.action==="FILL UP"?null:{...p,session:rec.session??p.session},
        reason:rec.action==="FILL UP"?"Saved timing model favours filling.":rec.action==="WAIT"?"No fill-up signal at this check.":"Forecast unavailable."};
    }
    return {signal:"REVIEW",horizon:0,personalised:true,plan:null,reason:"Your saved range check expired. Reconfirm in the app."};
  }
  const guard=!quote.consistentlyCheap;
  const {threshold}=policyLimits(guard?"phase4":"phase6",horizon,null);
  const verdict=forecastVerdict(quote,horizon,threshold,guard);
  return {signal:verdict==="FILL UP"?"FILL":verdict==="WAIT"?"WATCH":"NONE",horizon,personalised:false,plan:null,
    reason:verdict==="FILL UP"?"Model favours buying rather than waiting.":verdict==="WAIT"?"No fill-up signal at this check.":"Forecast unavailable."};
}
