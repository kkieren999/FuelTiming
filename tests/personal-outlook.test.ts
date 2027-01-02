import test from "node:test";
import assert from "node:assert/strict";
import {estimateCadence,type Fill} from "../lib/fuel-card";
import {personalOutlook} from "../lib/personal-outlook";
import type {LiveVerdict} from "../lib/live-forecast";

const DAY=86_400_000, now=Date.parse("2027-01-02T00:00:00Z"), iso=new Date(now).toISOString();
const decision=["WAIT","WATCH","FILL UP","FILL UP","FILL UP"] as const;
const fill=(daysAgo:number,id="f"):Fill=>({id,vehicleId:"car",at:new Date(now-daysAgo*DAY).toISOString()});
const routine=(daysAgo:number)=>estimateCadence([fill(daysAgo)],"car",iso,7);

test("automatic outlook needs an actual refill anchor and a usable routine",()=>{
 assert.equal(personalOutlook(estimateCadence([],"car",iso,7),now,5,decision),null);
 assert.equal(personalOutlook(estimateCadence([fill(2)],"car",iso,null),now,5,decision),null);
 assert.equal(personalOutlook(routine(20),now,5,decision),null);
 const variable={...routine(2),source:undefined,consistency:"variable" as const};
 assert.equal(personalOutlook(variable,now,5,decision),null);
 assert.equal(personalOutlook({...routine(2),lastFillAt:new Date(now+DAY).toISOString()},now,5,decision),null);
});

test("automatic advice considers rise risk only within the selected period and estimated refill",()=>{
 const near=routine(4);
 const p=personalOutlook(near,now,5,decision)!;
 assert.equal(p.refillLabel,"In about 3 days");
 assert.equal(p.evaluationDays,3);
 assert.equal(p.verdict,"FILL UP");
 assert.equal(p.source,"starting");
 assert.equal(personalOutlook(near,now,1,decision)?.evaluationDays,1);
 assert.equal(personalOutlook(near,now,1,decision)?.verdict,"WATCH");
 // Later price increases do not determine the shorter personal recommendation.
 const soon=personalOutlook(routine(5),now,5,decision)!;
 assert.equal(soon.evaluationDays,2);
 assert.equal(soon.verdict,"WATCH");
 assert.equal(soon.refillLabel,"In about 2 days");
});

test("a normal routine is not a tank gauge, guaranteed saving or permission to wait",()=>{
 const falls=["WAIT","WAIT","WAIT","WAIT","WAIT"] as const;
 const due=personalOutlook(routine(7),now,5,falls)!;
 assert.equal(due.verdict,"FILL UP");
 assert.equal(due.evaluationDays,null);
 assert.equal(due.refillLabel,"Around now");
 assert.match(due.message,/Check your fuel gauge/);
 assert.equal(personalOutlook(routine(6),now,5,falls)?.verdict,"WATCH");
 const far=personalOutlook(routine(0),now,5,decision)!;
 assert.equal(far.verdict,"WATCH");
 assert.match(far.message,/beyond the forecast window/);
 assert.equal(personalOutlook(routine(4),now,5,["WAIT"] as readonly LiveVerdict[]),null);
});

test("recorded refill habit takes over from the initial preference",()=>{
 const fills=[18,14,10,6,2].map((d,i)=>fill(d,"f"+i));
 const learned=estimateCadence(fills,"car",iso,7);
 const p=personalOutlook(learned,now,5,decision)!;
 assert.equal(p.source,"recorded");
 assert.equal(p.refillLabel,"In about 2 days");
 assert.equal(p.evaluationDays,2);
 assert.equal(p.verdict,"WATCH");
});
