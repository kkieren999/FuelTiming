import test from "node:test";
import assert from "node:assert/strict";
import {estimateCadence,type Fill} from "../lib/fuel-card";
import {refillAdvice} from "../lib/personal-outlook";
import type {LiveVerdict} from "../lib/live-forecast";
import type {ForecastDays} from "../lib/demo-preferences";

const DAY=86_400_000, now=Date.parse("2027-01-02T00:00:00Z"), iso=new Date(now).toISOString();
const fill=(daysAgo:number,id="f"):Fill=>({id,vehicleId:"car",at:new Date(now-daysAgo*DAY).toISOString()});
const routine=(daysAgo:number)=>estimateCadence([fill(daysAgo)],"car",iso,7);
const mixed={decisions:["WAIT","WAIT","FILL UP","FILL UP","FILL UP"] as const,meanDeltaCpl:[-3,-4,3,5,8]};
const falls={decisions:["WAIT","WAIT","WAIT","WAIT","WAIT"] as const,meanDeltaCpl:[-2,-4,-6,-5,-3]};
const neutral={decisions:["WATCH","WATCH","WATCH","WATCH","WATCH"] as const,meanDeltaCpl:[0,-1,-1,0,1]};

test("always returns a specific day: today for risk or no clear saving, later only on a strong lower-price verdict",()=>{
 assert.equal(refillAdvice(null,now,3,mixed).title,"Fill up today");
 assert.equal(refillAdvice(null,now,3,neutral).title,"Fill up today");
 assert.equal(refillAdvice(null,now,1,mixed).title,"Fill up tomorrow");
 assert.equal(refillAdvice(null,now,2,mixed).title,"Fill up in 2 days");
 const best=refillAdvice(null,now,5,falls);
 assert.equal(best.day,3);
 assert.equal(best.action,"WAIT");
 assert.match(best.message,/Only wait if you have enough fuel/);
 assert.equal(refillAdvice(null,now,5,{...falls,meanDeltaCpl:[-4,-4,-4,-4,-4]}).day,1);
 // A rise flagged earlier in the period cannot be erased by a later mean.
 assert.equal(refillAdvice(null,now,3,{...falls,decisions:["FILL UP","WAIT","WAIT","WAIT","WAIT"]}).day,0);
});

test("use actual refill anchor and cap the specific day at the earlier routine window",()=>{
 const p=refillAdvice(routine(5),now,5,mixed);
 assert.equal(p.routine?.refillLabel,"In about 2 days");
 assert.equal(p.routine?.source,"starting");
 assert.equal(p.evaluationDays,2);
 assert.equal(p.day,2);
 assert.equal(refillAdvice(routine(4),now,5,mixed).day,0);
 assert.equal(refillAdvice(routine(5),now,1,falls).day,1);
 assert.equal(refillAdvice(routine(5.5),now,5,falls).day,1);
 assert.equal(refillAdvice(routine(6.5),now,5,falls).day,0);
 assert.equal(refillAdvice(routine(7),now,5,falls).day,0);
 assert.match(refillAdvice(routine(7),now,5,falls).message,/Check your fuel gauge/);
 const far=refillAdvice(routine(0),now,3,mixed);
 assert.equal(far.day,0);
 assert.equal(far.evaluationDays,3);
 assert.equal(far.routine?.refillLabel,"In about 7 days");
});

test("missing, variable, outdated or future routine falls back to the market; stale forecast cannot recommend waiting",()=>{
 for(const cadence of [
   estimateCadence([],"car",iso,7),estimateCadence([fill(2)],"car",iso,null),
   routine(20),{...routine(2),source:undefined,consistency:"variable" as const},
   {...routine(2),lastFillAt:new Date(now+DAY).toISOString()},
 ]){
   const result=refillAdvice(cadence,now,3,falls);
   assert.equal(result.routine,null);
   assert.equal(result.day,3);
 }
 for(const f of [null,undefined,{decisions:["WAIT"] as readonly LiveVerdict[],meanDeltaCpl:[-5]},
   {...falls,meanDeltaCpl:[NaN,-5,-5,-5,-5]}]){
   const result=refillAdvice(routine(3),now,3,f);
   assert.equal(result.day,0);
   assert.equal(result.title,"Fill up today if needed");
   assert.equal(result.forecastAvailable,false);
   assert.equal(result.evaluationDays,null);
 }
 assert.equal(refillAdvice(routine(7),now,3,null).day,0);
});

test("recorded habit takes over and earlier observed window takes priority over median",()=>{
 const fills=[18,14,10,6,2].map((d,i)=>fill(d,"f"+i));
 const learned=estimateCadence(fills,"car",iso,7);
 const p=refillAdvice(learned,now,5,falls);
 assert.equal(p.routine?.source,"recorded");
 assert.equal(p.routine?.refillLabel,"In about 2 days");
 assert.equal(p.evaluationDays,2);
 assert.equal(p.day,2);
 assert.equal(refillAdvice({...learned,earlyDays:3},now,5,falls).day,1);
 assert.equal(refillAdvice(null,now,99 as ForecastDays,falls).day,3);
});
