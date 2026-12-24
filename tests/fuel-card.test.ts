import {test} from "node:test"
import assert from "node:assert/strict"
import {recordFill,deleteFill,estimateCadence,timingHorizon,scorecard,timingResult,type Fill} from "../lib/fuel-card"
const now="2026-12-24T10:00:00+10:00"
const make=(day:number,id:string,vehicleId="car"):Fill=>({at:`2026-12-${String(day).padStart(2,"0")}T10:00:00+10:00`,id,vehicleId})
const fills=[make(1,"1"),make(5,"2"),make(9,"3"),make(13,"4"),make(17,"5"),make(21,"6")]
test("stamp-only history measures cadence, not remaining fuel",()=>{
 const c=estimateCadence(fills,"car",now);assert.equal(c.medianDays,4)
 assert.equal(c.intervals,5);assert.equal(c.consistency,"regular")
 assert.equal(timingHorizon(c,"car",null,now).horizon,null)
 assert.equal(timingHorizon(c,"car",{vehicleId:"car",confirmedAt:now,maxSafeWaitDays:5},now).horizon,1)
 assert.equal(timingHorizon(c,"car",{vehicleId:"car",confirmedAt:now,maxSafeWaitDays:0},now).horizon,0)
})
test("range confirmation expires, and cannot carry across a new fill",()=>{
 const c=estimateCadence(fills,"car",now)
 assert.equal(timingHorizon(c,"car",{vehicleId:"car",confirmedAt:"2026-12-23T10:00:00+10:00",maxSafeWaitDays:5},now).horizon,null)
 assert.equal(timingHorizon(c,"car",{vehicleId:"other",confirmedAt:now,maxSafeWaitDays:5},now).horizon,null)
 assert.equal(timingHorizon(c,"car",{vehicleId:"car",confirmedAt:now,maxSafeWaitDays:6},now).horizon,null)
})
test("no cadence from inadequate logged history; user confirmation never extended",()=>{
 const c=estimateCadence(fills.slice(0,3),"car",now)
 assert.equal(c.medianDays,null)
 assert.equal(timingHorizon(c,"car",{vehicleId:"car",confirmedAt:now,maxSafeWaitDays:2},now).horizon,2)
})
test("duplicates, future stamps, invalid amounts, deletion and vehicle separation",()=>{
 assert.throws(()=>recordFill(fills,{...fills[0]},now))
 assert.throws(()=>recordFill(fills,make(21,"new-id"),now))
 assert.throws(()=>recordFill(fills,make(25,"future"),now))
 assert.throws(()=>recordFill(fills,{...make(24,"bad"),litres:-1},now))
 const r=recordFill(fills,{...make(24,"7"),litres:30,paidCpl:169.9,fullTank:false},now)
 const card=scorecard(r,"car",now);assert.equal(card.stamps,7);assert.equal(card.knownSpendAud,50.97)
 assert.equal(card.litreRecords,1);assert.equal(scorecard(r,"other",now).stamps,0)
 assert.equal(deleteFill(r,"7").length,6)
})
test("timing scores require matched matured price history, not discount",()=>{
 const f={...make(21,"6"),stationId:"61477691",grade:"E10"}
 const b={stationId:"61477691",grade:"E10",decisionAt:"2026-12-20T10:00:00+10:00",
  deadlineAt:"2026-12-24T10:00:00+10:00",minObservedPumpCpl:168,actualComparablePumpCpl:169.9,fullCoverage:true,clockMatched:true}
 assert.equal(timingResult(f,b,"2026-12-23T10:00:00+10:00").status,"pending")
 assert.equal(timingResult(f,b,now).status,"near-best")
 assert.equal(timingResult(f,{...b,clockMatched:false},now).status,"unavailable")
 assert.equal(timingResult(f,{...b,actualComparablePumpCpl:175},now).status,"above-best")
})
