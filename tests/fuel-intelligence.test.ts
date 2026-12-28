import test from "node:test";
import assert from "node:assert/strict";
import type { Board } from "../lib/board";
import type { Fill } from "../lib/fuel-card";
import { demoWindow, captureDemoEvidence, fillPerformance, fuelPerformance, loadEvidence, learnedRoutine, editReceipt } from "../lib/fuel-intelligence";
import { exampleCard, loadFuelCard, loadSampleCard, fuelCardMonths, SAMPLE_VEHICLE, VEHICLE } from "../lib/dashboard-personal";
import { fuelUpContext, makeFuelUp } from "../lib/fuel-up-entry";
const now=Date.parse("2026-12-29T00:00:00Z"),iso=new Date(now).toISOString();
const site={id:"61401545",name:"Freedom Mt Gravatt",address:"",brand:"Freedom",km:0,tenths:1600,reportedAt:now};
const board:Board={state:"ready",source:"demo",grade:"E10",checkedAt:now,validForMs:60000,selected:site,
  area:null,matches:1,rows:[site],notice:"",history:{day:90,station:[1800,1800,1800,1800,1800,1800,1600],market:[]}};
const sample:Fill={id:"sample",vehicleId:SAMPLE_VEHICLE,at:iso,stationId:site.id,grade:"E10",pumpCpl:160,paidCpl:155,litres:40};
const expensive:Fill={...sample,id:"above",pumpCpl:180,paidCpl:174,litres:20};
const below=demoWindow(board)!;
const above={...below,tenths:[1600,1600,1600,1600,1600,1600,1800]};

test("price timing uses seven closes, same station / grade, without including future prices",()=>{
  assert.deepEqual(below.tenths,[1800,1800,1800,1800,1800,1800,1600]);
  assert.equal(demoWindow({...board,history:{day:90,station:[1800,null,1800,1800,1800,1800,1600],market:[]}}),null);
  assert.equal(demoWindow({...board,source:"qld"}),null);
  assert.equal(demoWindow({...board,selected:{...site,tenths:1601}}),null);
  assert.equal(demoWindow(board,1),null);
  const r=fillPerformance(sample,below);
  assert.equal(r.nearBest,true);assert.equal(r.gapCpl,0);
  assert.equal(r.spendCents,6200);assert.equal(r.comparisonCents,686);
  assert.equal(fillPerformance({...sample,paidCpl:160},below).comparisonCents,r.comparisonCents);
  assert.equal(fillPerformance(expensive,above).comparisonCents,-343);
  assert.equal(fillPerformance(expensive,above).nearBest,false);
  for(const w of [{...below,stationId:"other"},{...below,grade:"U91"},{...below,tenths:Array(6).fill(1600)},{...below,day:5},{...below,tenths:Array(7).fill(1590)}]){
    assert.equal(fillPerformance(sample,w).nearBest,null);
  }
  assert.equal(fillPerformance({...sample,vehicleId:VEHICLE},below).comparisonCents,null);
});

test("coverage, weighted signed savings, recorded spend and score denominator remain honest",()=>{
  const missing={...sample,id:"unknown",litres:undefined,paidCpl:undefined,pumpCpl:undefined};
  const noVolume={...sample,id:"no-volume",litres:undefined};
  const real={...sample,id:"real",vehicleId:VEHICLE};
  const evidence={sample:below,above,"no-volume":below,real:below};
  const result=fuelPerformance([sample,expensive,missing,noVolume,real],SAMPLE_VEHICLE,iso,evidence);
  assert.equal(result.stamps,4);assert.equal(result.scored,3);assert.equal(result.timingScore,67);
  assert.equal(result.nearBest,2);assert.equal(result.compared,2);assert.equal(result.comparisonCents,343);
  assert.equal(result.spendCents,9680);assert.equal(result.spendRecords,2);assert.equal(result.litres,60);
  const actual=fuelPerformance([real],VEHICLE,iso,evidence);
  assert.equal(actual.spendCents,6200);assert.equal(actual.timingScore,null);assert.equal(actual.comparisonCents,null);
  assert.equal(fuelPerformance([missing],SAMPLE_VEHICLE,iso,{}).spendCents,null);
});

test("stamp evidence requires the original replay close, no stale board or different quote",()=>{
  const context=fuelUpContext(board,"E10",now,true);
  assert.deepEqual(captureDemoEvidence(board,context,sample,now),below);
  assert.equal(captureDemoEvidence(board,context,sample,now+300000),null);
  assert.equal(captureDemoEvidence({...board,history:{...board.history!,day:91}},context,sample,now),null);
  assert.equal(captureDemoEvidence(board,{...context,quotedCpl:159},sample,now),null);
  assert.equal(captureDemoEvidence(board,context,{...sample,vehicleId:VEHICLE},now),null);
});

test("sample seed and saved evidence are separate and reloadable; edits do not rewrite historical pump evidence",()=>{
  const fullBoard={...board,history:{day:90,station:Array(90).fill(1800).concat(1600),market:[]}};
  const ex=exampleCard(fullBoard,now);
  assert.equal(ex.fills.length,6);assert.equal(Object.keys(ex.evidence).length,6);
  assert.equal(fuelPerformance(ex.fills,SAMPLE_VEHICLE,iso,ex.evidence).scored,6);
  const raw=JSON.stringify({fills:[...ex.fills,{...sample,vehicleId:VEHICLE}],evidence:ex.evidence});
  const saved=loadSampleCard(raw,iso)!;
  assert.equal(saved.fills.length,6);
  assert.deepEqual(saved.evidence,ex.evidence);
  assert.equal(loadFuelCard(JSON.stringify(saved.fills),iso).length,0);
  assert.equal(Object.keys(loadEvidence([sample],{sample:{...below,grade:"Diesel"}})).length,0);
  const edits=editReceipt([sample],sample.id,"42.25","154.5",iso);
  assert.equal(edits[0].at,sample.at);assert.equal(edits[0].pumpCpl,sample.pumpCpl);
  assert.equal(edits[0].stationId,site.id);assert.equal(edits[0].litres,42.25);
  assert.equal(fillPerformance(edits[0],below).nearBest,true);
  assert.throws(()=>editReceipt([sample],sample.id,"-3","154.5",iso));
  assert.equal(editReceipt([sample],sample.id,"","",iso)[0].litres,undefined);
});

test("full-tank receipt volume is optional; typical fill learns only from measured receipts",()=>{
  const context=fuelUpContext(board,"E10",now,false);
  const args={context,atStation:true,tank:"full" as const,litres:"99",price:"",sample:false,id:"full",vehicleId:VEHICLE,now};
  assert.equal(makeFuelUp(args).litres,undefined);
  assert.equal(makeFuelUp({...args,fullLitres:"42.25"}).litres,42.25);
  assert.equal(makeFuelUp({...args,fullLitres:"42.25"}).pumpCpl,undefined);
  const visits=[35,46,43,undefined,undefined].map((litres,i)=>({...sample,id:String(i),vehicleId:VEHICLE,litres,at:new Date(now-(i+1)*7*86400000).toISOString()}));
  assert.equal(learnedRoutine(visits,VEHICLE,iso).typicalLitres,43);
  assert.equal(learnedRoutine(visits.slice(0,2),VEHICLE,iso).typicalLitres,null);
  assert.equal(learnedRoutine(visits,VEHICLE,iso).cadence.medianDays,7);
});

test("Brisbane monthly performance resets but lifetime savings and receipts remain",()=>{
  const a={...sample,id:"december",at:"2026-12-31T13:59:00Z"};
  const b={...sample,id:"january",at:"2026-12-31T14:00:00Z"};
  const after=Date.parse("2027-01-01T00:01:00+10:00");
  const months=fuelCardMonths([a,b],SAMPLE_VEHICLE,after);
  assert.deepEqual(months.current.fills.map(f=>f.id),["january"]);
  const evidence={december:below,january:below};
  assert.equal(fuelPerformance(months.current.fills,SAMPLE_VEHICLE,new Date(after).toISOString(),evidence).comparisonCents,686);
  assert.equal(fuelPerformance([a,b],SAMPLE_VEHICLE,new Date(after).toISOString(),evidence).comparisonCents,1372);
});
