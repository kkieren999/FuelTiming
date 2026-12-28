import {test} from "node:test";
import assert from "node:assert/strict";
import {smartSignal,parsePlan,ALERT_VEHICLE,type AlertPlan} from "../lib/smart-alert";
import {recommend,type QuoteForecast} from "../lib/personal-timing";
import {payloadFor,playbackAt,quoteAt} from "../hosted/smart-push";
const STEP=300_000,DAY=86_400_000,start=Date.UTC(2026,11,24,8),iso=(n:number)=>new Date(n).toISOString();
const station="61401545",grade="E10";
const quote:QuoteForecast={stationId:station,grade,pumpCpl:169.9,observationAt:iso(start),simulationDay:79,simulationStepMs:STEP,
  consistentlyCheap:true,modelSupported:true,waitCostCpl:[-1,-1,-1,-1,-1],phase4BuyNow:[false,false,false,false,false]};
const plan:AlertPlan={confirmation:{vehicleId:ALERT_VEHICLE,confirmedAt:iso(start),maxSafeWaitDays:3},fillTimes:[]};
test("market alert uses the exact cost/Phase4 rule without inventing safe range",()=>{
  assert.equal(smartSignal(quote,3,null,start).signal,"WATCH");
  assert.equal(smartSignal({...quote,waitCostCpl:[2,2,2,2,2]},3,null,start).signal,"FILL");
  assert.equal(smartSignal({...quote,consistentlyCheap:false,waitCostCpl:[-50,-50,-50,-50,-50],
    phase4BuyNow:[true,true,true,true,true]},3,null,start).signal,"FILL");
  assert.equal(smartSignal(quote,3,null,start).personalised,false);
  assert.equal(smartSignal(quote,3,null,start).plan,null);
});
test("shared range and fuel-up dates run the unchanged Phase 9 recommendation",()=>{
  const due={...plan,fillTimes:[34,27,20,13,6].map(d=>iso(start-d*DAY))};
  const marginal={...quote,waitCostCpl:[.7,.7,.7,.7,.7]};
  const rec=recommend({policy:"personal_soft_zero",fills:due.fillTimes.map((at,i)=>({id:String(i),vehicleId:ALERT_VEHICLE,at})),
    vehicleId:ALERT_VEHICLE,stationId:station,grade,now:iso(start),confirmation:due.confirmation,quote:marginal});
  assert.equal(rec.action,"FILL UP");
  assert.equal(smartSignal(marginal,5,due,start).signal,"FILL");
  assert.equal(smartSignal(marginal,5,null,start).signal,"WATCH");
});
test("personalised WAIT persists frozen session then Phase4 continuation on a new close",()=>{
  const first=smartSignal(quote,5,plan,start);
  assert.equal(first.signal,"WATCH");assert.equal(first.plan?.session?.simulationDeadlineDay,82);
  const next=smartSignal({...quote,observationAt:iso(start+STEP),simulationDay:80,phase4BuyNow:[true,true,true,true,true]},
    5,first.plan,start+STEP+30_000);
  assert.equal(next.signal,"FILL");assert.equal(next.horizon,2);
  assert.equal(next.plan,null);
  const reached=smartSignal({...quote,observationAt:iso(start+3*STEP),simulationDay:82},5,first.plan,start+3*STEP);
  assert.equal(reached.signal,"REVIEW");assert.equal(reached.plan,null);
});
test("replay resets and expired range request a new check, not permission to wait",()=>{
  const first=smartSignal(quote,3,plan,start);
  assert.equal(smartSignal({...quote,observationAt:iso(start+STEP)},3,first.plan,start+STEP).signal,"REVIEW");
  assert.equal(smartSignal({...quote,observationAt:iso(start+DAY)},3,first.plan,start+DAY).signal,"REVIEW");
});
test("missing, unsupported, future and stale quotes never trigger a fill alert",()=>{
  for(const q of [null,{...quote,modelSupported:false},{...quote,observationAt:iso(start+1)},{...quote,pumpCpl:0}])
    assert.equal(smartSignal(q,3,plan,start).signal,"NONE");
  assert.equal(smartSignal(quote,3,plan,start+STEP).signal,"NONE");
  assert.equal(smartSignal(quote,0,plan,start).signal,"NONE");
});
test("only minimal valid timing data is accepted",()=>{
  assert.ok(parsePlan(plan,station,grade,start));
  assert.equal(parsePlan({...plan,confirmation:{...plan.confirmation,maxSafeWaitDays:6}},station,grade,start),null);
  assert.equal(parsePlan({...plan,confirmation:{...plan.confirmation,confirmedAt:iso(start+1)}},station,grade,start),null);
  assert.equal(parsePlan({...plan,fillTimes:[iso(start+1)]},station,grade,start),null);
  assert.equal(parsePlan({...plan,fillTimes:Array(10).fill(iso(start-DAY))},station,grade,start),null);
  const p=parsePlan({...plan,rego:"SECRET",receipt:50},station,grade,start)!;
  assert.deepEqual(Object.keys(p),["confirmation","fillTimes","session"]);
});
test("demo playback rolls across cycles on the same anchor and payload is explicitly simulated",()=>{
  const p=playbackAt(start,start+33*STEP+1000)!;
  assert.equal(p.day,79);assert.equal(p.checkedAt,start+33*STEP);
  const r=smartSignal(quote,3,null,start);
  const payload=payloadFor({station,grade},"Example Station",quote,r,start,start+STEP,true);
  assert.match(payload.title,/Demo.*Smart test/);
  assert.match(payload.body,/169\.9¢\/L.*Check your actual fuel range and price/);
  assert.equal(payload.expiresAt,start+STEP);
  assert.equal(payload.station,station);
});
