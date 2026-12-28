import test from "node:test";
import assert from "node:assert/strict";
import {recommend,type QuoteForecast,type Session} from "../lib/personal-timing";
const DAY=86_400_000,STEP=300_000,start=Date.parse("2026-12-24T10:00:00+10:00");
const iso=(ms:number)=>new Date(ms).toISOString();
const vehicleId="car",stationId="123",grade="E10";
const quote:QuoteForecast={stationId,grade,observationAt:iso(start),pumpCpl:169.9,
  modelSupported:true,consistentlyCheap:true,waitCostCpl:[-2,-2,-2,-2,-2],phase4BuyNow:[false,false,false,false,false]};
const args=(days:number)=>({policy:"personal_soft_zero" as const,fills:[],vehicleId,stationId,grade,
  now:iso(start),confirmation:{vehicleId,confirmedAt:iso(start),maxSafeWaitDays:days},quote});
test("each 1–5 day initial WAIT survives clock ticks; neither deadline nor review moves",()=>{
  for(let days=1;days<=5;days++){
    const input=args(days),first=recommend(input);
    assert.equal(first.action,"WAIT");
    for(const elapsed of [1,30_000,60_000,3_600_000,DAY-60_000,DAY-1]){
      const r=recommend({...input,now:iso(start+elapsed),session:first.session});
      assert.equal(r.action,"WAIT",`days=${days} elapsed=${elapsed}`);
      assert.equal(r.horizon,days);
      assert.equal(r.remainingMs,days*DAY-elapsed);
      assert.equal(r.deadlineAt,first.deadlineAt);
      assert.equal(r.nextReviewAt,first.nextReviewAt);
      assert.ok(Date.parse(r.nextReviewAt!)<=Date.parse(r.deadlineAt!));
    }
  }
});
test("first decision delayed by milliseconds does not slide the confirmed deadline",()=>{
  const input=args(1);
  const result=recommend({...input,now:iso(start+30_000)});
  assert.equal(result.action,"WAIT");
  assert.equal(result.nextReviewAt,iso(start+DAY));
  assert.equal(result.deadlineAt,iso(start+DAY));
});
test("exact waiting deadline is terminal; a daily review with no reconfirmation cannot wait",()=>{
  const i=args(1),first=recommend(i);
  assert.equal(recommend({...i,now:iso(start+DAY),session:first.session}).action,"FILL UP");
  const j=args(3),another=recommend(j);
  const r=recommend({...j,now:iso(start+DAY),quote:{...quote,observationAt:iso(start+DAY)},session:another.session});
  assert.equal(r.action,"CHECK RANGE");
});
test("after daily review use Phase 4 on remaining anchored slots, never renew old deadline",()=>{
  const i=args(2),first=recommend(i);
  const now=iso(start+DAY+30_000);
  const r=recommend({...i,now,confirmation:{vehicleId,confirmedAt:now,maxSafeWaitDays:5},
    quote:{...quote,observationAt:now,waitCostCpl:[99,99,99,99,99]},session:first.session});
  assert.equal(r.action,"WAIT");assert.equal(r.horizon,1);
  assert.equal(r.deadlineAt,iso(start+2*DAY));assert.equal(r.nextReviewAt,iso(start+2*DAY));
});
test("shorter confirmation persists even during missing forecast; later confirmation does not extend it",()=>{
  const i=args(5),r=recommend(i);
  const t=iso(start+3600_000);
  const shorter=recommend({...i,now:t,confirmation:{vehicleId,confirmedAt:t,maxSafeWaitDays:1},quote:null,session:r.session});
  assert.equal(shorter.action,"WATCH");assert.equal(shorter.session?.deadlineAt,iso(start+DAY+3600_000));
  const later=recommend({...i,now:t,confirmation:{vehicleId,confirmedAt:t,maxSafeWaitDays:5},session:shorter.session});
  assert.ok(Date.parse(later.deadlineAt!)<=Date.parse(shorter.deadlineAt!));
  assert.ok(Date.parse(later.nextReviewAt!)<=Date.parse(shorter.deadlineAt!));
});
test("a changed price forecast can override an otherwise stable WAIT immediately",()=>{
  const i=args(2),r=recommend(i),now=iso(start+30_000);
  const changed={...quote,observationAt:now,pumpCpl:179.9,waitCostCpl:[5,5,5,5,5]};
  assert.equal(recommend({...i,now,quote:changed,session:r.session}).action,"FILL UP");
  assert.equal(recommend({...i,now,quote:null,session:r.session}).action,"WATCH");
});
test("simulated steps consume model days, not wall days; stale quote cannot wait",()=>{
  const i=args(3),q={...quote,simulationDay:79,simulationStepMs:STEP};
  const first=recommend({...i,quote:q});
  assert.equal(first.nextReviewAt,iso(start+STEP));
  const refresh=recommend({...i,now:iso(start+STEP-1),quote:q,session:first.session});
  assert.equal(refresh.action,"WAIT");assert.equal(refresh.horizon,3);
  const late=recommend({...i,now:iso(start+STEP),quote:q,session:first.session});
  assert.equal(late.action,"WATCH");
  const next=recommend({...i,now:iso(start+STEP+30_000),quote:{...q,simulationDay:80,observationAt:iso(start+STEP)},session:first.session});
  assert.equal(next.action,"WAIT");assert.equal(next.horizon,2);
  assert.equal(next.deadlineAt,first.deadlineAt);
  assert.equal(next.nextReviewAt,iso(start+2*STEP));
  assert.equal(next.session?.simulationDeadlineDay,82);
  const terminal=recommend({...i,now:iso(start+3*STEP),quote:{...q,simulationDay:82,observationAt:iso(start+3*STEP)},session:next.session});
  assert.equal(terminal.action,"FILL UP");
});
test("replay rollover, same-day reset, rewind and clock mode changes require recheck",()=>{
  const i=args(4),q={...quote,simulationDay:79,simulationStepMs:STEP},first=recommend({...i,quote:q});
  const now=iso(start+STEP);
  const advanced=recommend({...i,now,quote:{...q,simulationDay:80,observationAt:now},session:first.session});
  assert.equal(advanced.action,"WAIT");
  for(const other of [{...q,observationAt:now},{...q,simulationDay:80,observationAt:iso(start+STEP-1)},quote])
    assert.equal(recommend({...i,now,quote:other,session:advanced.session}).action,"CHECK RANGE");
});
test("identity changes, new fill, and future/invalid confirmations never wait",()=>{
  const i=args(2),r=recommend(i),now=iso(start+30_000);
  const s=r.session as Session;
  for(const wrong of [{...i,stationId:"456"},{...i,grade:"U91"},{...i,vehicleId:"other"},
    {...i,fills:[{id:"new",vehicleId,at:now}]},{...i,confirmation:{...i.confirmation,confirmedAt:iso(start+31_000)}}])
    assert.notEqual(recommend({...wrong,now,session:s}).action,"WAIT");
});
