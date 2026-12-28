import test from "node:test";
import assert from "node:assert/strict";
import type { Board } from "../lib/board";
import { fuelUpContext, makeFuelUp } from "../lib/fuel-up-entry";
import { recordFill } from "../lib/fuel-card";
import { loadFuelCard, VEHICLE, SAMPLE_VEHICLE } from "../lib/dashboard-personal";
const now=Date.parse("2026-12-29T14:01:00Z");
const row={id:"61401545",name:"Freedom Fuels Mt Gravatt",brand:"Freedom Fuels",address:"",km:0,tenths:1755,reportedAt:now-10000};
const board:Board={state:"ready",source:"qld",grade:"E10",selected:row,checkedAt:now-1000,validForMs:60000,area:null,matches:1,rows:[row],notice:""};

test("fuel-up context pre-fills only a fresh matching live pump quote or an explicit sample",()=>{
  const live=fuelUpContext(board,"E10",now,false);
  assert.equal(live.suggestedPaidCpl,175.5);
  assert.equal(live.stationId,row.id);
  const demo=fuelUpContext({...board,source:"demo"},"E10",now,false);
  assert.equal(demo.quotedCpl,175.5);
  assert.equal(demo.suggestedPaidCpl,undefined);
  assert.equal(fuelUpContext({...board,source:"demo"},"E10",now,true).suggestedPaidCpl,175.5);
  for(const unavailable of [{...board,checkedAt:now-30*60_000},{...board,checkedAt:now+1},{...board,validForMs:0},{...board,selected:{...row,tenths:null}},{...board,selected:{...row,reportedAt:null}}]){
    assert.equal(fuelUpContext(unavailable,"E10",now,false).suggestedPaidCpl,undefined);
  }
  assert.equal(fuelUpContext(board,"Diesel",now,false).stationId,undefined);
  assert.equal(fuelUpContext(null,"E10",now,false).quotedCpl,undefined);
});
test("full tank stamps use today's timestamp and preserve actual paid price separately from pump quote",()=>{
  const context=fuelUpContext(board,"E10",now,false);
  const full=makeFuelUp({context,atStation:true,tank:"full",litres:"",price:"169.5",sample:false,id:"fill-1",vehicleId:VEHICLE,now});
  assert.equal(full.at,new Date(now).toISOString());
  assert.equal(full.fullTank,true);
  assert.equal(full.litres,undefined);
  assert.equal(full.stationId,row.id);
  assert.equal(full.paidCpl,169.5);
  assert.equal(full.pumpCpl,175.5);
  assert.deepEqual(loadFuelCard(JSON.stringify(recordFill([],full,full.at)),full.at),[Object.fromEntries(Object.entries(full).filter(([,v])=>v!==undefined))]);
});
test("partial fuel-ups require actual litres, and switching station or logging a real demo fill cannot attach a simulated pump price",()=>{
  const context=fuelUpContext({...board,source:"demo"},"E10",now,false);
  const input={context,atStation:true,tank:"partial" as const,litres:"32.5",price:"",sample:false,id:"fill-2",vehicleId:VEHICLE,now};
  const fill=makeFuelUp(input);
  assert.equal(fill.fullTank,false);assert.equal(fill.litres,32.5);
  assert.equal(fill.paidCpl,undefined);assert.equal(fill.pumpCpl,undefined);
  for(const litres of ["","0","-1","Infinity","1001"])assert.throws(()=>makeFuelUp({...input,litres}));
  assert.throws(()=>makeFuelUp({...input,price:"-1"}));
  const other=makeFuelUp({...input,context:fuelUpContext(board,"E10",now,false),atStation:false,price:"180"});
  assert.equal(other.stationId,undefined);assert.equal(other.pumpCpl,undefined);assert.equal(other.paidCpl,180);
  const sample=makeFuelUp({...input,context:fuelUpContext({...board,source:"demo"},"E10",now,true),sample:true,vehicleId:SAMPLE_VEHICLE,price:"175.5"});
  assert.equal(sample.pumpCpl,175.5);
  assert.equal(loadFuelCard(JSON.stringify([sample]),sample.at).length,0);
});
