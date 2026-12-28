import test from "node:test";
import assert from "node:assert/strict";
import type { Board } from "../lib/board";
import { cyclePrice } from "../server/cycle";
import { phase6At } from "../lib/phase6";
import { loadPhase6Replay } from "../server/phase6-replay";
import { frozenForecast, exampleCard, loadFuelCard, visitTimestamp, VEHICLE, SAMPLE_VEHICLE } from "../lib/dashboard-personal";
import { personalScore, recommend } from "../lib/personal-timing";

const now=Date.parse("2026-12-24T13:00:00+10:00"),station="61477691";
const make=(day=79):Board=>{
 const own=Array.from({length:day+1},(_,d)=>cyclePrice(station,"E10",d));
 const market=Array.from({length:day+1},(_,d)=>cyclePrice("61401545","E10",d));
 const selected={id:station,name:"Liberty Annerley",address:"",brand:"Liberty",km:0,tenths:own.at(-1)??null,reportedAt:now};
 const scores={total:0,pending:0,incomplete:0,fill:{hits:0,scored:0},watch:{hits:0,scored:0},retention:null};
 return {state:"ready",source:"demo",grade:"E10",checkedAt:now,validForMs:60_000,selected,area:null,matches:1,rows:[selected],notice:"",
   history:{day,station:own,market},phase6:phase6At(loadPhase6Replay("E10"),station,day,selected.tenths),
   timing:{day,through:day,stepSeconds:300,current:null,station:{scores,alerts:[]},sample:{scores,alerts:[]}}};
};
test("frozen adapter matches original replay and rejects stale, mismatched and missing predictions",()=>{
 const b=make();const q=frozenForecast(b,now);assert.ok(q);assert.equal(q.stationId,station);assert.equal(q.waitCostCpl.length,5);
 assert.deepEqual(q.waitCostCpl,b.phase6!.waitCostCpl);
 assert.deepEqual(q.phase4BuyNow,b.phase6!.phase4BuyNow);
 assert.equal(q.consistentlyCheap,b.phase6!.consistentlyCheap);
 assert.equal(frozenForecast({...b,source:"qld"},now),null);
 assert.equal(frozenForecast({...b,grade:"Diesel"},now),null);
 assert.equal(frozenForecast({...b,timing:undefined},now),null);
 assert.equal(frozenForecast({...b,phase6:undefined},now),null);
 assert.equal(frozenForecast({...b,phase6:{...b.phase6!,day:80}},now),null);
 assert.equal(frozenForecast({...b,phase6:{...b.phase6!,stationId:"61401545"}},now),null);
 assert.equal(frozenForecast({...b,selected:{...b.selected!,tenths:9999}},now),null);
 assert.equal(frozenForecast({...b,checkedAt:now-30*60_000},now),null);
 assert.ok(frozenForecast(b,now+299_999));
 assert.equal(frozenForecast(b,now+300_000),null);
 assert.equal(frozenForecast({...b,checkedAt:now+1},now),null);
 assert.deepEqual(frozenForecast(structuredClone(b),now),q);
});
test("old seven-day alert does not modify frozen cheap cohort or Phase 4 decision",()=>{
 const b=make();b.timing!.current={day:b.history!.day,siteId:station,grade:"E10",tenths:b.selected!.tenths!,action:"Fill up",reason:"demo",phase:"Rising",rising:10,observed:50};
 const q=frozenForecast(b,now)!;
 assert.equal(q.consistentlyCheap,b.phase6!.consistentlyCheap);
 assert.deepEqual(q.phase4BuyNow,b.phase6!.phase4BuyNow);
});
test("a simulated next day switches to frozen Phase 4 continuation and enforces the deadline",()=>{
 const b=make(),base=frozenForecast(b,now)!;
 // Isolate policy clock in a controlled scenario, not a claim about this station.
 const q={...base,consistentlyCheap:true,waitCostCpl:[-1,-1,-1,-1,-1],phase4BuyNow:[true,true,true,true,true]};
 const input={policy:"personal_soft_zero" as const,fills:[],vehicleId:VEHICLE,stationId:station,grade:"E10",now:new Date(now).toISOString(),confirmation:{vehicleId:VEHICLE,confirmedAt:new Date(now).toISOString(),maxSafeWaitDays:3},quote:q};
 const rec=recommend(input);assert.equal(rec.action,"WAIT");assert.equal(rec.session?.simulationDeadlineDay,82);
 const at=(d:number)=>new Date(now+(d-79)*300_000).toISOString();
 const next=recommend({...input,now:at(80),quote:{...q,observationAt:at(80),simulationDay:80},session:rec.session});
 assert.equal(next.action,"FILL UP");assert.equal(next.horizon,2);
 assert.equal(recommend({...input,now:at(82),quote:{...q,observationAt:at(82),simulationDay:82},session:rec.session}).action,"FILL UP");
 assert.equal(recommend({...input,quote:{...q,simulationDay:78},session:rec.session}).action,"CHECK RANGE");
});
test("sample scorecard is isolated from personal storage and may score only simulated mature windows",()=>{
 const ex=exampleCard(make(),now);
 assert.equal(ex.fills.length,6);assert.ok(ex.fills.every(f=>f.vehicleId===SAMPLE_VEHICLE));
 const timestamp=new Date(now).toISOString();
 assert.equal(loadFuelCard(JSON.stringify(ex.fills),timestamp).length,0);
 const sample=personalScore(ex.fills,SAMPLE_VEHICLE,timestamp,ex.benchmarks);
 assert.equal(sample.cadence.medianDays,7);assert.equal(sample.stamps,6);assert.ok(sample.eligible>0);
 assert.equal(personalScore(ex.fills,VEHICLE,timestamp,{}).timingScore,null);
 const missing=exampleCard(null,now);assert.equal(Object.keys(missing.benchmarks).length,0);
});
test("real stored stamps survive reload; fake, future and duplicate records excluded",()=>{
 const stamp={id:"real-1",vehicleId:VEHICLE,at:new Date(now-86400000).toISOString(),grade:"E10",litres:42,paidCpl:169.9};
 const data=[stamp,stamp,{...stamp,id:"future",at:new Date(now+5000).toISOString()},{...stamp,id:"sample",vehicleId:SAMPLE_VEHICLE}];
 const r=loadFuelCard(JSON.stringify(data),new Date(now).toISOString());
 assert.equal(r.length,1);assert.equal(r[0].litres,42);assert.equal(r[0].paidCpl,169.9);
 assert.equal(loadFuelCard("corrupt",new Date(now).toISOString()).length,0);
});
test("date entry uses Brisbane time and rejects future or impossible dates",()=>{
 assert.equal(visitTimestamp("2026-12-24",now),new Date(now).toISOString());
 assert.equal(visitTimestamp("2026-12-23",now),"2026-12-23T12:00:00+10:00");
 assert.throws(()=>visitTimestamp("2026-12-25",now));
 assert.throws(()=>visitTimestamp("2026-02-30",now));
});

test("golden frozen outputs from the research inference remain exact in the packed replay",()=>{
 const e=phase6At(loadPhase6Replay("E10"),station,79,2009)!;
 assert.equal(e.waitCostCpl[0],-0.7773957252502441);
 assert.equal(e.waitCostCpl[4],-3.7808737754821777);
 assert.equal(e.riseProbability[0],0.0015213791048154235);
 assert.equal(e.savingProbability[4],0.3552621006965637);
 assert.equal(e.consistentlyCheap,false);
 const u=phase6At(loadPhase6Replay("U91"),"61401545",111,1739)!;
 assert.equal(u.waitCostCpl[0],3.3207051753997803);
 assert.equal(u.riseProbability[4],0.4144180715084076);
 assert.deepEqual(u.phase4BuyNow,Array(5).fill(true));
});
