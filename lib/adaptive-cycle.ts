// Phase 14: causal, station-specific cycle signals. Shadow only.
// Prices are tenths of a cent; each element represents a daily close.
import {riskAdjusted,type RiskContext} from "./risk-timing";
export const ADAPTIVE_POLICIES=["baseline","risk","pace","analogue","combined"] as const;
export type AdaptivePolicy=typeof ADAPTIVE_POLICIES[number];
type Feature={gap:number;range:number;drop3:number;drop7:number;dailyDecline:number;flat:number;recentRange:number};
export type Analogue={matches:number;separated:number;saveRate:number;riseRate:number;meanSavingCpl:number};
export type AdaptiveEvidence={feature:Feature|null;analogue:Analogue|null};
export type AdaptiveResult={action:string;reason:string;evidence:AdaptiveEvidence|null};
const valid=(p:number|null|undefined):p is number=>typeof p==="number"&&Number.isFinite(p)&&p>0;
function feature(history:(number|null)[],i:number):Feature|null{
 if(i<27)return null;
 const recent=history.slice(i-6,i+1),long=history.slice(i-27,i+1).filter(valid);
 if(!recent.every(valid)||long.length<23)return null;
 const p=recent[6]/10;
 const d3=(recent[3]-recent[6])/10,d7=(recent[0]-recent[6])/10;
 let flat=0;for(let j=6;j>0&&recent[j]===recent[j-1];j--)flat++;
 return {gap:p-Math.min(...long)/10,range:(Math.max(...long)-Math.min(...long))/10,drop3:d3,drop7:d7,
  dailyDecline:Math.max(0,d7/6),flat,recentRange:(Math.max(...recent)-Math.min(...recent))/10};
}
function distance(a:Feature,b:Feature){
 return Math.abs(a.gap-b.gap)/5+Math.abs(a.drop3-b.drop3)/2+Math.abs(a.drop7-b.drop7)/4+
  Math.abs(a.range-b.range)/15+Math.abs(a.flat-b.flat)/4;
}
// Score only mature windows whose final day is strictly before the current
// observation. Select separated matches before calculating descriptive rates.
// The same 90-close maximum history is available in the phone lab and replay.
export function adaptiveEvidence(history:(number|null)[],horizon:number):AdaptiveEvidence{
 const x=history.slice(-90),i=x.length-1,f=feature(x,i);
 if(!f||!Number.isInteger(horizon)||horizon<1||horizon>5)return {feature:f,analogue:null};
 const matches:{day:number;distance:number;save:number;rise:number}[]=[];
 for(let t=27;t+horizon<i;t++){
  const past=feature(x,t),future=x.slice(t+1,t+horizon+1),price=x[t];
  if(!past||future.length!==horizon||!future.every(valid)||!valid(price))continue;
  const delta=distance(f,past);if(delta>2.4)continue;
  matches.push({day:t,distance:delta,save:(price-Math.min(...future))/10,rise:(Math.max(...future)-price)/10});
 }
 matches.sort((a,b)=>a.distance-b.distance||b.day-a.day);
 const chosen:typeof matches=[];
 for(const m of matches){if(chosen.every(q=>Math.abs(q.day-m.day)>Math.max(horizon,2)))chosen.push(m);if(chosen.length===12)break}
 // At least five non-overlapping paths and observations from two distinct
 // 21-close blocks; small cohorts abstain instead of inventing probabilities.
 const blocks=new Set(chosen.map(m=>Math.floor((i-m.day)/21))).size;
 if(chosen.length<5||blocks<2)return {feature:f,analogue:null};
 return {feature:f,analogue:{matches:matches.length,separated:chosen.length,
  saveRate:chosen.filter(m=>m.save>2.001).length/chosen.length,
  riseRate:chosen.filter(m=>m.rise>=9.999).length/chosen.length,
  meanSavingCpl:chosen.reduce((s,m)=>s+Math.max(0,m.save),0)/chosen.length}};
}

export function adaptiveCycle(action:string,policy:AdaptivePolicy,c:RiskContext,evidence?:AdaptiveEvidence):AdaptiveResult{
 if(policy==="baseline"||action!=="WAIT")return {action,reason:"Existing advice retained",evidence:null};
 const base=riskAdjusted(action,"combined",c);
 if(base.action!=="WAIT"||policy==="risk"||!base.evidence)
  return {action:base.action,reason:base.reason,evidence:null};
 // Do not score stale/mismatched histories or increase the confirmed horizon.
 if(c.history.at(-1)!==c.tenths)return {action,reason:"No matched station history",evidence:null};
 const e=evidence??adaptiveEvidence(c.history,c.horizon),f=e.feature,a=e.analogue;
 const stop=(reason:string)=>({action:"FILL UP",reason,evidence:e});
 // A plateau close to the recent floor with weak frozen-model saving signal;
 // don't mistake a slow but still material decline for exhaustion.
 const worthwhile=Math.max(2.001,100*c.minimumDollars/c.litres);
 if((policy==="pace"||policy==="combined")&&f&&f.gap<=8&&f.drop3>=0&&f.drop3<=1&&f.drop7>=0&&
    f.recentRange<=6&&f.dailyDecline*c.horizon<worthwhile&&base.evidence.saving<.5)
  return stop("Slow decline near the recent low; limited worthwhile saving");
 // Empirical station analogues, not calibrated probabilities. A low opportunity
 // rate alone is insufficient: past matching paths must also indicate little
 // expected headroom or a material risk of a price rise.
 if((policy==="analogue"||policy==="combined")&&a&&a.saveRate<=.2&&
    (a.meanSavingCpl<worthwhile*.75||a.riseRate>=.2)&&base.evidence.saving<.5)
  return stop("Similar completed price windows rarely offered worthwhile savings");
 return {action,reason:e.feature?"No additional cycle guard triggered":"Insufficient close history",evidence:e};
}
