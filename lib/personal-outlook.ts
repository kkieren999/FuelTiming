/** Specific-day live buying suggestions. A routine is a visit estimate,
 * not a fuel gauge, safe waiting limit, or guarantee about tomorrow's price. */
import type {Cadence} from "./fuel-card";
import type {LiveVerdict} from "./live-forecast";
import type {ForecastDays} from "./demo-preferences";

const DAY=86_400_000;
type Routine = {refillLabel:string; source:"starting"|"blending"|"recorded"; daysUntilWindow:number};
type Forecast = {decisions:readonly LiveVerdict[]; meanDeltaCpl:readonly number[]};
export type RefillAdvice = {
  action:"FILL UP"|"WAIT";
  day:number;
  title:string;
  message:string;
  routine:Routine|null;
  evaluationDays:ForecastDays|null;
  forecastAvailable:boolean;
};

function refillRoutine(cadence:Cadence|null|undefined,now:number):Routine|null {
  if(!cadence||!cadence.lastFillAt||cadence.medianDays===null||!Number.isFinite(cadence.medianDays)||
    cadence.medianDays<=0||!Number.isFinite(now)||
    (cadence.consistency!=="regular"&&!cadence.source)||cadence.consistency==="variable")return null;
  const last=Date.parse(cadence.lastFillAt),interval=cadence.medianDays;
  if(!Number.isFinite(last)||last>now)return null;
  const elapsed=(now-last)/DAY;
  if(elapsed>interval+Math.max(7,interval))return null;
  const days=Math.max(0,Math.ceil(interval-elapsed-1e-9));
  // Use the earlier edge of the routine window when available. A partially
  // remaining day is not a reason to recommend delaying until tomorrow.
  const early=cadence.earlyDays;
  const start=early!==null&&Number.isFinite(early)&&early>0?Math.min(early,interval):interval;
  return {refillLabel:days===0?"Around now":days===1?"Within 1 day":"In about "+days+" days",
    source:cadence.source??"recorded",daysUntilWindow:Math.max(0,Math.floor(start-elapsed+1e-9))};
}

function validForecast(f:Forecast|null|undefined):f is Forecast {
  return !!f&&Array.isArray(f.decisions)&&f.decisions.length===5&&
    f.decisions.every(v=>v==="FILL UP"||v==="WATCH"||v==="WAIT")&&
    Array.isArray(f.meanDeltaCpl)&&f.meanDeltaCpl.length===5&&f.meanDeltaCpl.every(Number.isFinite);
}

/** Callers must validate the live station/grade/quote and freshness before
 * passing any forecast. A missing or unverified forecast never suggests waiting.
 * Use the model's conservative buy/wait thresholds, not a new price model. */
export function refillAdvice(cadence:Cadence|null|undefined,now:number,selected:ForecastDays,forecast:Forecast|null|undefined):RefillAdvice {
  const routine=refillRoutine(cadence,now);
  const available=validForecast(forecast);
  const period:ForecastDays=Number.isInteger(selected)&&selected>=1&&selected<=5?selected:3;
  const cap=Math.min(period,routine?.daysUntilWindow??period);
  const evaluationDays=available&&cap>0?cap as ForecastDays:null;
  const base={routine,evaluationDays,forecastAvailable:available};
  const today=(message:string,title="Fill up today"):RefillAdvice=>({...base,action:"FILL UP",day:0,title,message});
  if(routine?.daysUntilWindow===0)return today(available
    ?"Your usual refill window is approaching or has arrived. Check your fuel gauge; don't delay if fuel is needed."
    :"Your usual refill window is approaching or has arrived. No reliable price forecast is available; check your gauge.");
  if(!available)return today("No reliable price forecast is available, so there is no evidence-based reason to delay.","Fill up today if needed");

  // A material rise risk anywhere before the earlier of the forecast period
  // and the next routine window outweighs the benefit of trying to time a dip.
  if(forecast.decisions.slice(0,cap).includes("FILL UP"))return today("Prices could rise within the "+(cap===1?"next day":"next "+cap+" days")+". Filling sooner may help avoid paying more.");
  // WAIT is the model's strict low-risk savings verdict. Among qualifying
  // daily estimates, choose the lowest expected price, breaking ties earlier.
  let best=0;
  for(let day=1;day<=cap;day++){
    if(forecast.decisions[day-1]!=="WAIT"||forecast.meanDeltaCpl[day-1]>-2)continue;
    if(best===0||forecast.meanDeltaCpl[day-1]<forecast.meanDeltaCpl[best-1]-1e-9)best=day;
  }
  if(best>0){
    const when=best===1?"tomorrow":"in "+best+" days";
    return {...base,action:"WAIT",day:best,title:"Fill up "+when,
      message:"Prices may be lower "+when+". Only wait if you have enough fuel; recheck the price before filling."};
  }
  return today("There is no clear price advantage to waiting. Fill today if you need fuel.");
}
