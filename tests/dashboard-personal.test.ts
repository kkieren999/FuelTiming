import test from "node:test";
import assert from "node:assert/strict";
import type { Board } from "../lib/board";
import { cyclePrice } from "../server/cycle";
import { simulatedForecast, exampleCard, loadFuelCard, visitTimestamp, VEHICLE, SAMPLE_VEHICLE } from "../lib/dashboard-personal";
import { personalScore, recommend } from "../lib/personal-timing";

const now=Date.parse("2026-12-24T13:00:00+10:00"),station="61477691";
const make=(day=79):Board=>{
 const own=Array.from({length:day+1},(_,d)=>cyclePrice(station,"E10",d));
 const market=Array.from({length:day+1},(_,d)=>cyclePrice("61401545","E10",d));
 const selected={id:station,name:"Liberty Annerley",address:"",brand:"Liberty",km:0,tenths:own.at(-1)??null,reportedAt:now};
 const scores={total:0,pending:0,incomplete:0,fill:{hits:0,scored:0},watch:{hits:0,scored:0},retention:null};
 return {state:"ready",source:"demo",grade:"E10",checkedAt:now,validForMs:60_000,selected,area:null,matches:1,rows:[selected],notice:"",
   history:{day,station:own,market},
   timing:{day,through:day,stepSeconds:300,current:null,station:{scores,alerts:[]},sample:{scores,alerts:[]}}};
};
test("demo adapter uses compatible past simulated closes and 1–5 horizon values, refuses other sources",()=>{
 const b=make();const q=simulatedForecast(b,now);assert.ok(q);assert.equal(q.stationId,station);assert.equal(q.waitCostCpl.length,5);
 assert.ok(q.waitCostCpl.every(x=>x===null||Number.isFinite(x)));
 assert.equal(simulatedForecast({...b,source:"qld"},now),null);
 assert.equal(simulatedForecast({...b,grade:"Diesel"},now),null);
 assert.equal(simulatedForecast({...b,timing:undefined},now),null);
 assert.equal(simulatedForecast({...b,selected:{...b.selected!,tenths:9999}},now),null);
 assert.equal(simulatedForecast({...b,checkedAt:now-86_400_000},now),null);
 assert.equal(simulatedForecast({...b,checkedAt:now+1},now),null);
 // Current horizon price estimate does not import or query future simulation.
 const c=make(80);const prior=structuredClone(b);
 assert.notEqual(c.history!.day,b.history!.day);
 assert.deepEqual(simulatedForecast(prior,now),q);
});
test("cycle Fill up alert is a conservative guard without pretending to be a cost-model forecast",()=>{
 const b=make();b.timing!.current={day:b.history!.day,siteId:station,grade:"E10",tenths:b.selected!.tenths!,action:"Fill up",reason:"demo",phase:"Rising",rising:10,observed:50};
 const q=simulatedForecast(b,now)!;
 assert.equal(q.consistentlyCheap,false);assert.ok(q.phase4BuyNow.every(Boolean));
 const rec=recommend({policy:"personal_soft_zero",fills:[],vehicleId:VEHICLE,stationId:station,grade:"E10",now:new Date(now).toISOString(),confirmation:{vehicleId:VEHICLE,confirmedAt:new Date(now).toISOString(),maxSafeWaitDays:2},quote:q});
 assert.equal(rec.action,"FILL UP");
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
