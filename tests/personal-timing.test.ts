import {test} from "node:test"
import assert from "node:assert/strict"
import {policyLimits,recommend,personalScore,relativeRoutine,type QuoteForecast,type Policy} from "../lib/personal-timing"
import {estimateCadence,type Fill,type Confirmation} from "../lib/fuel-card"
import {readFileSync} from "node:fs"
const now="2026-12-24T10:00:00+10:00",car="car",station="61477691",grade="E10"
const fills:Fill[]=[1,5,9,13,17,21].map(day=>({id:String(day),vehicleId:car,at:`2026-12-${String(day).padStart(2,"0")}T10:00:00+10:00`,stationId:station,grade}))
const confirmation:Confirmation={vehicleId:car,confirmedAt:now,maxSafeWaitDays:4}
const quote:QuoteForecast={stationId:station,grade,observationAt:now,pumpCpl:169.9,modelSupported:true,consistentlyCheap:true,
  waitCostCpl:[.7,.7,.7,.7,.7],phase4BuyNow:[false,false,false,false,false]}
const input={policy:"personal_soft_zero" as Policy,fills,vehicleId:car,stationId:station,grade,now,confirmation,quote}
test("personal cadence changes a marginal wait decision without inventing a range",()=>{
 assert.equal(relativeRoutine(estimateCadence(fills,car,now),now)?.median,1)
 assert.equal(recommend({...input,policy:"phase6"}).action,"WAIT")
 assert.equal(recommend(input).action,"FILL UP")
 assert.equal(recommend({...input,confirmation:null}).action,"CHECK RANGE")
})
test("missing, expired, malformed, future or wrong-vehicle confirmation cannot wait",()=>{
 for(const c of [null,{...confirmation,vehicleId:"another"},{...confirmation,confirmedAt:"bad"},{...confirmation,confirmedAt:"2026-12-25T10:00:00+10:00"},{...confirmation,confirmedAt:"2026-12-23T10:00:00+10:00"},{...confirmation,maxSafeWaitDays:6}])
  assert.notEqual(recommend({...input,confirmation:c}).action,"WAIT")
})
test("zero days wins over price and elapsed limit ages",()=>{
 assert.equal(recommend({...input,confirmation:{...confirmation,maxSafeWaitDays:0},quote:null}).action,"FILL UP")
 assert.equal(recommend({...input,confirmation:{...confirmation,maxSafeWaitDays:1,confirmedAt:"2026-12-24T09:00:00+10:00"}}).action,"FILL UP")
})
test("mismatched, unsupported, missing, stale data never waits",()=>{
 for(const q of [null,{...quote,stationId:"wrong"},{...quote,grade:"U91"},{...quote,modelSupported:false},{...quote,observationAt:"2026-12-23T10:00:00+10:00"},{...quote,observationAt:"2026-12-25T10:00:00+10:00"},{...quote,waitCostCpl:[null,null,null,null,null]}])
  assert.notEqual(recommend({...input,quote:q}).action,"WAIT")
})
test("cold start or variable routine falls back to Phase6; non-cheap uses Phase4",()=>{
 assert.equal(recommend({...input,fills:fills.slice(0,2)}).action,"WAIT")
 assert.equal(recommend({...input,quote:{...quote,consistentlyCheap:false}}).action,"WAIT")
 assert.equal(recommend({...input,quote:{...quote,consistentlyCheap:false,phase4BuyNow:[true,true,true,true,true]}}).action,"FILL UP")
})
test("wait review and original deadline cannot be extended on a later confirmation",()=>{
 const first=recommend({...input,policy:"personal_median_buffer",quote:{...quote,waitCostCpl:[-2,-2,-2,-2,-2]}})
 assert.equal(first.action,"WAIT"); assert.equal(first.horizon,2)
 const tomorrow="2026-12-25T10:00:00+10:00"
 const second=recommend({...input,policy:"personal_median_buffer",now:tomorrow,confirmation:{...confirmation,confirmedAt:tomorrow,maxSafeWaitDays:5},
     quote:{...quote,observationAt:tomorrow},session:first.session})
 assert.equal(second.confirmedDays,1);assert.equal(second.horizon,1);assert.equal(second.session?.deadlineAt,first.session?.deadlineAt)
 const later="2026-12-26T10:00:00+10:00"
 assert.equal(recommend({...input,now:later,confirmation:{...confirmation,confirmedAt:later},quote:{...quote,observationAt:later},session:first.session}).action,"FILL UP")
 assert.equal(recommend({...input,now:tomorrow,confirmation,quote:{...quote,observationAt:tomorrow},session:first.session}).action,"CHECK RANGE")
})
test("new fill invalidates old range and session",()=>{
 const r=recommend({...input,policy:"phase6"})
 const added={id:"new",vehicleId:car,at:"2026-12-24T11:00:00+10:00"}
 const future="2026-12-24T12:00:00+10:00"
 assert.equal(recommend({...input,now:future,fills:[...fills,added],session:r.session}).action,"CHECK RANGE")
})
test("timing score is earned over verified mature opportunities, not stamp count",()=>{
 const b={stationId:station,grade,decisionAt:"2026-12-20T10:00:00+10:00",deadlineAt:now,minObservedPumpCpl:168,actualComparablePumpCpl:169.9,fullCoverage:true,clockMatched:true}
 const s=personalScore(fills,car,now,{"21":b})
 assert.equal(s.timingScore,100);assert.equal(s.eligible,1);assert.equal(s.stamps,6)
 assert.equal(personalScore(fills,car,now,{}).timingScore,null)
})
test("Python policy parity across all 11 strategies, horizons and routine situations",()=>{
 const cases=JSON.parse(readFileSync(new URL("./fixtures/phase7-policy-parity.json",import.meta.url),"utf8"))
 for(const c of cases)assert.deepEqual(policyLimits(c.policy,c.safe,c.routine),c.expected)
})
