import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { fuelCardMonths, loadFuelCard, VEHICLE, SAMPLE_VEHICLE, visitTimestamp } from "../lib/dashboard-personal";
import { personalScore } from "../lib/personal-timing";
import { deleteFill, recordFill, type Fill } from "../lib/fuel-card";
import { MonthlyFuelStamps } from "../components/fuel-stamps";

const fill=(id:string,at:string,vehicleId=VEHICLE):Fill=>({id,at,vehicleId,grade:"E10"});
const lastDecember=Date.parse("2026-12-31T13:59:59.999Z");
const firstJanuary=lastDecember+1;
const december=fill("dec","2026-12-31T13:59:00Z");
const november=fill("nov","2026-11-20T12:00:00+10:00");

test("the monthly card resets at Brisbane midnight on January 1, not UTC or the accelerated replay",()=>{
  const rows=Object.freeze([november,december]);
  const before=fuelCardMonths(rows,VEHICLE,lastDecember);
  assert.equal(before.current.key,"2026-12");
  assert.equal(before.current.label,"December 2026");
  assert.deepEqual(before.current.fills,[december]);
  const after=fuelCardMonths(rows,VEHICLE,firstJanuary);
  assert.equal(after.current.key,"2027-01");
  assert.equal(after.current.label,"January 2027");
  assert.deepEqual(after.current.fills,[]);
  assert.deepEqual(after.history.map(g=>g.key),["2026-12","2026-11"]);
  assert.deepEqual(after.history.flatMap(g=>g.fills),[december,november]);
  assert.deepEqual(rows,[november,december]);
  assert.equal(personalScore(rows,VEHICLE,new Date(firstJanuary).toISOString(),{}).stamps,2);
});

test("backdated stamps appear in the visit's month; deleting a visit updates only the derived views",()=>{
  const now=Date.parse("2027-01-03T12:00:00+10:00"), iso=new Date(now).toISOString();
  let rows=recordFill([november,december],fill("jan",visitTimestamp("2027-01-03",now)),iso);
  rows=recordFill(rows,fill("late",visitTimestamp("2026-12-17",now)),iso);
  const {current,history}=fuelCardMonths(rows,VEHICLE,now);
  assert.deepEqual(current.fills.map(f=>f.id),["jan"]);
  assert.deepEqual(history.find(g=>g.key==="2026-12")!.fills.map(f=>f.id),["dec","late"]);
  const removed=fuelCardMonths(deleteFill(rows,"jan"),VEHICLE,now);
  assert.equal(removed.current.fills.length,0);
  assert.equal(removed.history.flatMap(g=>g.fills).length,3);
  assert.equal(rows.length,4);
});

test("month changes do not reset cadence; sample stamps are isolated from actual visits",()=>{
  const now=Date.parse("2027-01-03T12:00:00+10:00");
  const rows=Array.from({length:5},(_,i)=>fill("real"+i,new Date(now-(i+1)*7*86_400_000).toISOString()));
  const sample=fill("sample",new Date(now).toISOString(),SAMPLE_VEHICLE);
  const all=[...rows,sample,fill("future","2027-02-01T00:00:00Z")];
  const score=personalScore(rows,VEHICLE,new Date(now).toISOString(),{});
  assert.equal(score.stamps,5);
  assert.equal(score.cadence.medianDays,7);
  assert.equal(fuelCardMonths(all,VEHICLE,now).current.fills.length,0);
  assert.equal(fuelCardMonths(all,VEHICLE,now).history.flatMap(g=>g.fills).length,5);
  assert.deepEqual(fuelCardMonths(all,SAMPLE_VEHICLE,now).current.fills,[sample]);
});

test("reload keeps all valid historical fills even beyond the former 1000-visit cutoff",()=>{
  const now=Date.parse("2027-01-03T12:00:00+10:00");
  const rows=Array.from({length:1051},(_,i)=>({...fill("fill"+i,new Date(now-i*86_400_000).toISOString()),pumpCpl:181.2,odometerKm:i*100}));
  const stored=loadFuelCard(JSON.stringify([...rows,{...rows[0],id:"different-id-same-time"},{...rows[1],at:"2027-01-02T00:00:00+10:00"},fill("sample",new Date(now).toISOString(),SAMPLE_VEHICLE)]),new Date(now).toISOString());
  assert.equal(stored.length,1051);
  assert.deepEqual(stored,[...rows].reverse());
  assert.equal(fuelCardMonths(stored,VEHICLE,now).history.flatMap(g=>g.fills).length,1051);
});

test("a fresh card renders just one accessible plus, and adds an uncapped stamp for each current month visit",()=>{
  const now=Date.parse("2027-01-15T00:00:00+10:00");
  const initial=fuelCardMonths([december],VEHICLE,now).current;
  const render=(month:typeof initial,loaded=true,sample=false)=>renderToStaticMarkup(createElement(MonthlyFuelStamps,{month,loaded,sample,onAdd:()=>{}}));
  const empty=render(initial);
  assert.equal((empty.match(/class="ft-fuel-stamp"/g)??[]).length,0);
  assert.equal((empty.match(/class="ft-fuel-add-stamp"/g)??[]).length,1);
  assert.match(empty,/<button type="button" class="ft-fuel-add-stamp" aria-label="Add fuel-up"/);
  const rows=Array.from({length:9},(_,i)=>fill("jan"+i,"2027-01-"+String(i+1).padStart(2,"0")+"T12:00:00+10:00"));
  const current=fuelCardMonths([...rows,december],VEHICLE,now).current;
  const populated=render(current);
  assert.equal((populated.match(/class="ft-fuel-stamp"/g)??[]).length,9);
  assert.equal((populated.match(/class="ft-fuel-add-stamp"/g)??[]).length,1);
  assert.match(render(initial,false),/disabled=""/);
  assert.match(render(initial,true,true),/aria-label="Add sample fuel-up"/);
});
