import test from "node:test";
import assert from "node:assert/strict";
import {PHASE6_MODEL,type Phase6Forecast} from "../lib/phase6";
import {riskAdjusted,RISK_POLICIES,type RiskContext} from "../lib/risk-timing";
const forecast:Phase6Forecast={model:PHASE6_MODEL,stationId:"1",grade:"E10",day:112,tenths:1600,consistentlyCheap:false,waitCostCpl:[0,0,0,0,0],phase4BuyNow:[false,false,false,false,false],riseProbability:[.01,.1,.2,.3,.4],savingProbability:[.2,.3,.4,.5,.6]};
const context=(over:Partial<RiskContext>={}):RiskContext=>({forecast,stationId:"1",grade:"E10",day:112,tenths:1600,history:Array(60).fill(1600),horizon:3,litres:45,minimumDollars:1,...over});
test("phase13 never initiates WAIT, bypasses non-decisions or weakens existing fill advice",()=>{
 for(const policy of RISK_POLICIES)for(const a of ["FILL UP","CHECK RANGE","WATCH"])assert.equal(riskAdjusted(a,policy,context()).action,a)
});
test("phase13 rejects mismatched model, invalid settings and malformed probabilities",()=>{
 for(const c of [context({stationId:"2"}),context({day:113}),context({grade:"U91"}),context({horizon:0}),context({litres:0}),context({forecast:{...forecast,riseProbability:[.2,.1,.3,.4,.5]}})])assert.equal(riskAdjusted("WAIT","combined",c).action,"WAIT")
});
test("price-rise guard uses next close and is isolated",()=>{
 const c=context({forecast:{...forecast,riseProbability:[.15,.2,.3,.4,.5]},history:[...Array(59).fill(1500),1600]});
 assert.equal(riskAdjusted("WAIT","hike",c).action,"FILL UP");
 assert.equal(riskAdjusted("WAIT","value",c).action,"WAIT");
});
test("minimum worthwhile saving depends on litres and validates causal coverage",()=>{
 const c=context({history:[...Array(59).fill(1590),1600]});
 assert.equal(riskAdjusted("WAIT","value",c).action,"FILL UP");
 assert.equal(riskAdjusted("WAIT","value",{...c,minimumDollars:0}).action,"WAIT");
 assert.equal(riskAdjusted("WAIT","value",{...c,history:[...Array(59).fill(null),1600]}).action,"WAIT");
 assert.equal(riskAdjusted("WAIT","value",{...c,history:Array(60).fill(1590)}).action,"WAIT");
});
test("cheap cohort has separate threshold",()=>{
 const c=context({forecast:{...forecast,consistentlyCheap:true,riseProbability:[.08,.1,.2,.3,.4]}});
 assert.equal(riskAdjusted("WAIT","cheap",c).action,"FILL UP");
 assert.equal(riskAdjusted("WAIT","cheap",{...c,forecast:{...c.forecast!,consistentlyCheap:false}}).action,"WAIT");
});
test("expiring edge is incremental, large enough and cannot be assumed from a recurring offer",()=>{
 const c=context({history:[...Array(59).fill(1570),1600],expiringEdgeCpl:6});
 assert.equal(riskAdjusted("WAIT","combined",c).reason,"Protect an expiring one-use offer");
 assert.equal(riskAdjusted("WAIT","combined",{...c,expiringEdgeCpl:0}).action,"WAIT");
 assert.equal(riskAdjusted("WAIT","combined",{...c,minimumDollars:2.8,history:[...Array(59).fill(1530),1600]}).action,"WAIT");
});
