import test from "node:test";
import assert from "node:assert/strict";
import {ADAPTIVE_POLICIES,adaptiveCycle,adaptiveEvidence} from "../lib/adaptive-cycle";
import {PHASE6_MODEL,type Phase6Forecast} from "../lib/phase6";
import type {RiskContext} from "../lib/risk-timing";
const forecast:Phase6Forecast={model:PHASE6_MODEL,stationId:"1",grade:"E10",day:202,tenths:1600,consistentlyCheap:false,waitCostCpl:[0,0,0,0,0],phase4BuyNow:[false,false,false,false,false],riseProbability:[.01,.02,.03,.04,.05],savingProbability:[.1,.2,.3,.4,.45]};
const context=(history:(number|null)[],over:Partial<RiskContext>={}):RiskContext=>({forecast,stationId:"1",grade:"E10",day:202,tenths:1600,history,horizon:3,litres:45,minimumDollars:1,...over});
test("never originates Wait or changes range and watch advice",()=>{
 for(const p of ADAPTIVE_POLICIES)for(const a of ["FILL UP","WATCH","CHECK RANGE"])assert.equal(adaptiveCycle(a,p,context(Array(90).fill(1600))).action,a);
});
test("missing or mismatched quote and insufficient history preserve prior action",()=>{
 assert.equal(adaptiveCycle("WAIT","combined",context(Array(90).fill(1600),{day:203})).action,"WAIT");
 const e=adaptiveEvidence([1600,1600],3);assert.equal(e.feature,null);assert.equal(e.analogue,null);
 assert.equal(adaptiveCycle("WAIT","combined",context([1600,1600])).action,"WAIT");
});
test("analogue support demands separated fully matured complete windows",()=>{
 const h=Array(90).fill(1600);const e=adaptiveEvidence(h,3);
 assert.ok(e.analogue&&e.analogue.separated>=5);assert.equal(e.analogue?.saveRate,0);assert.equal(e.analogue?.riseRate,0);
 const incomplete=Array.from({length:90},(_,i)=>i%2?null:1600);assert.equal(adaptiveEvidence(incomplete,3).analogue,null);
});
test("history is capped at 90; future changes after an issued date cannot affect its evidence",()=>{
 const past=Array(95).fill(1600);past[0]=2400;
 const full=[...past,2200,900,2400];
 assert.deepEqual(adaptiveEvidence(past,3),adaptiveEvidence(full.slice(0,past.length),3));
 assert.deepEqual(adaptiveEvidence(past,3),adaptiveEvidence(past.slice(-90),3));
});
test("pace guard is only added to phase13 Wait near a slow plateau",()=>{
 const h=[...Array(40).fill(1500),...Array(22).fill(1550),...Array(28).fill(1600)],c=context(h);
 assert.equal(adaptiveCycle("WAIT","risk",c).action,"WAIT");
 assert.equal(adaptiveCycle("WAIT","pace",c).action,"FILL UP");
 const dropping=[...Array(83).fill(1700),1660,1650,1640,1630,1620,1610,1600];
 assert.equal(adaptiveCycle("WAIT","pace",context(dropping,{minimumDollars:0})).action,"WAIT");
});
test("analogue guard handles insufficient support without forcing a fill",()=>{
 const h=[...Array(40).fill(1500),...Array(22).fill(1550),...Array(28).fill(1600)],c=context(h);
 const e=adaptiveEvidence(h,3);
 assert.equal(adaptiveCycle("WAIT","analogue",c,{feature:e.feature,analogue:null}).action,"WAIT");
});
