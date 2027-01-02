/** Presentation policy for live fuel buying suggestions. A routine is a
 * visit estimate, NOT an actual fuel level, safe waiting limit, or deadline. */
import type {Cadence} from "./fuel-card";
import type {LiveVerdict} from "./live-forecast";
import type {ForecastDays} from "./demo-preferences";

const DAY=86_400_000;
export type PersonalOutlook = {
  verdict:LiveVerdict;
  title:string;
  message:string;
  refillLabel:string;
  evaluationDays:ForecastDays|null;
  source:"starting"|"blending"|"recorded";
};

export function personalOutlook(cadence:Cadence|null|undefined,now:number,selected:ForecastDays,decisions:readonly LiveVerdict[]):PersonalOutlook|null{
  // Callers must first validate the live station/grade/quote and freshness.
  if(!cadence||!cadence.lastFillAt||cadence.medianDays===null||!Number.isFinite(cadence.medianDays)||
    cadence.medianDays<=0||!Number.isFinite(now)||!Number.isInteger(selected)||selected<1||selected>5||
    decisions.length!==5||!decisions.every(v=>v==="FILL UP"||v==="WATCH"||v==="WAIT")||
    (cadence.consistency!=="regular"&&!cadence.source)||cadence.consistency==="variable")return null;
  const last=Date.parse(cadence.lastFillAt),interval=cadence.medianDays;
  if(!Number.isFinite(last)||last>now)return null;
  const elapsed=(now-last)/DAY;
  // Missing visits or a changed driving routine make an old estimate unreliable.
  // Let the general price forecast take over rather than issue an indefinite
  // refill-now prompt when the user stopped logging fuel-ups.
  if(elapsed>interval+Math.max(7,interval))return null;
  const remaining=interval-elapsed;
  const days=Math.max(0,Math.ceil(remaining-1e-9));
  const refillLabel=days===0?"Around now":days===1?"Within 1 day":"In about "+days+" days";
  const source=cadence.source??"recorded";
  const base:Pick<PersonalOutlook,"refillLabel"|"source">={refillLabel,source};
  if(days===0)return {...base,verdict:"FILL UP",title:"Your usual refill time is here",
    message:"Check your fuel gauge and consider filling up if you need fuel.",evaluationDays:null};
  if(days>5){
    const market=decisions[selected-1];
    return {...base,verdict:"WATCH",title:"Keep monitoring prices",
      message:market==="FILL UP"?"Prices could rise, but your usual refill is beyond the forecast window."
        :"Your usual refill is beyond the five-day forecast window. Check again closer to your refill.",
      evaluationDays:selected};
  }
  // Don't count a jump expected only after the usual refill date against
  // the driver's choice. Respect the user's selected forecast period.
  const evaluationDays=Math.min(selected,days) as ForecastDays;
  const market=decisions[evaluationDays-1];
  if(market==="FILL UP")return {...base,verdict:"FILL UP",title:"Consider filling up sooner",
    message:"Your usual refill is approaching, and petrol could cost more before then.",evaluationDays};
  if(market==="WAIT")return {...base,verdict:"WATCH",title:"Cheaper fuel may be ahead",
    message:"Prices may fall before your estimated refill. Only wait if you have enough fuel.",evaluationDays};
  return {...base,verdict:"WATCH",title:"Keep watching prices",
    message:"Your usual refill is approaching, but there is no clear advantage to filling early.",evaluationDays};
}
