import test from "node:test";
import assert from "node:assert/strict";
import { estimateCadence, scorecard, timingHorizon, normalizeRefillInterval, type Fill } from "../lib/fuel-card";
import { recommend } from "../lib/personal-timing";
import { learnedRoutine } from "../lib/fuel-intelligence";
import { activeVehicle, loadGarage, newVehicle, saveGarageVehicle, selectGarageVehicle } from "../lib/vehicle-garage";

const now="2027-01-02T00:00:00.000Z";
const day=86_400_000;
const visits:Fill[]=Array.from({length:5},(_,i)=>({id:"f"+i,vehicleId:"my-car",at:new Date(Date.parse(now)-(4-i)*4*day).toISOString()}));
const defaults={grade:"E10" as const,litres:45};

test("each vehicle remembers an optional validated starting refill interval",()=>{
 const g=loadGarage(null,null,defaults),first=activeVehicle(g);
 assert.equal(first.refillDays,null);
 const seeded=saveGarageVehicle(g,{...first,refillDays:7});
 const second=newVehicle("vehicle-second-123",defaults);
 const two=saveGarageVehicle(seeded,{...second,refillDays:14});
 const reloaded=loadGarage(JSON.stringify(two),null,defaults);
 assert.equal(activeVehicle(reloaded).refillDays,14);
 assert.equal(activeVehicle(selectGarageVehicle(reloaded,first.id)).refillDays,7);
 for(const v of [0,4.5,60,"7",true,{},null])assert.equal(normalizeRefillInterval(v),null);
 const stale=loadGarage(JSON.stringify({...seeded,vehicles:[{...first,refillDays:999}]}),null,defaults);
 assert.equal(activeVehicle(stale).refillDays,null);
});

test("the preferred interval starts the routine and actual visits gradually replace it",()=>{
 const starter=7;
 const none=estimateCadence([],"my-car",now,starter);
 assert.equal(none.source,"starting");
 assert.equal(none.medianDays,7);
 assert.equal(none.lastFillAt,null);
 assert.equal(none.nextRoutineWindow,null);
 const one=estimateCadence(visits.slice(0,1),"my-car",now,starter);
 assert.equal(one.source,"starting");
 assert.equal(one.medianDays,7);
 assert.equal(Date.parse(one.nextRoutineWindow!.from),Date.parse(visits[0].at)+7*day);
 for(let n=2;n<=4;n++){
   const c=estimateCadence(visits.slice(0,n),"my-car",now,starter);
   assert.equal(c.source,"blending");
   assert.equal(c.medianDays,7-(n-1)*.75);
   assert.equal(c.consistency,"not-enough-history");
 }
 const learned=estimateCadence(visits,"my-car",now,starter);
 assert.equal(learned.medianDays,4);
 assert.equal(learned.source,undefined);
 assert.deepEqual(learned,estimateCadence(visits,"my-car",now,null));
 assert.equal(scorecard(visits.slice(0,2),"my-car",now,starter).cadence.medianDays,6.25);
 assert.equal(learnedRoutine(visits.slice(0,2),"my-car",now,starter).cadence.medianDays,6.25);
});

test("a starter routine cannot create a range confirmation or a safe waiting limit",()=>{
 const c=estimateCadence(visits.slice(0,2),"my-car",now,7);
 assert.equal(timingHorizon(c,"my-car",null,now).horizon,null);
 assert.equal(timingHorizon(c,"my-car",{vehicleId:"my-car",confirmedAt:now,maxSafeWaitDays:0},now).horizon,0);
 const rec=recommend({policy:"personal_soft_zero",fills:visits.slice(0,2),vehicleId:"my-car",stationId:"1",grade:"E10",now,starter:7,confirmation:null,quote:null});
 assert.equal(rec.action,"CHECK RANGE");
 assert.equal(rec.cadence?.medianDays,6.25);
 assert.equal(rec.horizon,null);
 assert.equal(rec.deadlineAt,null);
 const due=recommend({policy:"personal_soft_zero",fills:visits.slice(0,2),vehicleId:"my-car",stationId:"1",grade:"E10",now,starter:7,confirmation:{vehicleId:"my-car",confirmedAt:now,maxSafeWaitDays:0},quote:null});
 assert.equal(due.action,"FILL UP");
});
