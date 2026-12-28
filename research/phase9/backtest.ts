/** Paired replay of the exact deployed frozen Phase 6 forecasts. No fitting,
 * horizon/threshold selection, live data or future information in decisions.
 * Complete 5-day paths only, equal 1–5 day scenarios per eligible arrival.
 * All prices are SIMULATED (not historical or independent model validation).
 */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { loadPhase6Replay } from "../../server/phase6-replay";
import { cyclePrice } from "../../server/cycle";
import { phase6At } from "../../lib/phase6";
import { recommend, type QuoteForecast } from "../../lib/personal-timing";
import { recommend as baseline } from "./baseline";
import type { Fill } from "../../lib/fuel-card";
const STEP=300_000,DAY=86_400_000,start=Date.parse("2026-12-24T18:00:00+10:00");
const iso=(ms:number)=>new Date(ms).toISOString();
const vehicleId="test-car";
type Engine=typeof baseline|typeof recommend;
type Action="WAIT"|"FILL UP"|"WATCH"|"CHECK RANGE";
type Metric={n:number;price:number;regret:number;nearBest:number;costly:number;buyNow:number;waitDays:number;initialWait:number;
  prematureFill:number;sameCloseChange:number;nonDecision:number;boundsViolation:number};
const metric=():Metric=>({n:0,price:0,regret:0,nearBest:0,costly:0,buyNow:0,waitDays:0,initialWait:0,prematureFill:0,sameCloseChange:0,nonDecision:0,boundsViolation:0});
type Run={initial:Action;lag:number;prematureFill:boolean;changed:boolean;nonDecision:boolean;boundsViolation:boolean};
const summary=(m:Metric)=>({n:m.n,meanPaidCpl:m.price/m.n,meanRegretCpl:m.regret/m.n,
  within2Percent:100*m.nearBest/m.n,costlyWaitPercent:100*m.costly/m.n,buyNowPercent:100*m.buyNow/m.n,
  meanWaitDays:m.waitDays/m.n,initialWait:m.initialWait,prematureFill:m.prematureFill,
  sameCloseChange:m.sameCloseChange,nonDecision:m.nonDecision,boundsViolation:m.boundsViolation});
function record(m:Metric,run:Run,prices:number[],h:number){
  const paid=prices[run.lag],initial=prices[0],regret=paid-Math.min(...prices.slice(0,h+1));
  m.n++;m.price+=paid;m.regret+=regret;m.nearBest+=Number(regret<=2.001);
  m.costly+=Number(paid-initial>=9.999);m.buyNow+=Number(run.lag===0);m.waitDays+=run.lag;
  m.initialWait+=Number(run.initial==="WAIT");m.prematureFill+=Number(run.prematureFill);
  m.sameCloseChange+=Number(run.changed);m.nonDecision+=Number(run.nonDecision);m.boundsViolation+=Number(run.boundsViolation);
}
function run(engine:Engine,jitter:boolean,quotes:QuoteForecast[],h:number,fills:Fill[]):Run{
  const {stationId,grade}=quotes[0],confirmation={vehicleId,confirmedAt:iso(start),maxSafeWaitDays:h};
  let session:Parameters<typeof recommend>[0]["session"]=null;
  let initial:Action="CHECK RANGE",changed=false,prematureFill=false,nonDecision=false,boundsViolation=false;
  for(let lag=0;lag<=h;lag++){
    let closeAction:Action|undefined;
    // Mimic the UI: refresh clock every 30s; no future model data until the
    // next five-minute simulated close. Stop on FILL UP. WATCH/CHECK are
    // counted separately and conservatively assumed buy-at-current-close.
    for(const offset of (jitter?[0,30_000,60_000,90_000,120_000,150_000,180_000,210_000,240_000,270_000]:[0])){
      const now=start+lag*STEP+offset;
      const rec:ReturnType<Engine>=engine({policy:"personal_soft_zero",fills,vehicleId,stationId,grade,now:iso(now),confirmation,
        quote:quotes[lag],session});
      if(lag===0&&offset===0)initial=rec.action;
      if(closeAction===undefined)closeAction=rec.action;
      else if(rec.action!==closeAction){changed=true;if(closeAction==="WAIT"&&rec.action==="FILL UP")prematureFill=true}
      if(rec.action==="WAIT"&&rec.session){
        if(Date.parse(rec.session.deadlineAt)>start+h*DAY||
          (rec.session.simulationDeadlineDay??Infinity)>quotes[0].simulationDay!+h||
          !rec.nextReviewAt||Date.parse(rec.nextReviewAt)>Date.parse(rec.session.deadlineAt)||
          lag>=h)boundsViolation=true;
      }
      if(rec.action!=="FILL UP"&&rec.action!=="WAIT")nonDecision=true;
      if(rec.action!=="WAIT"||lag===h)return {initial,lag,prematureFill,changed,nonDecision,boundsViolation};
      // Match old UI's WAIT-only update; new policy also retains shortened
      // limits outside WAIT, but this complete-window path stops at non-WAIT.
      if(!session&&rec.session)session=rec.session;
      else if(rec.session&&session&&(rec.session.deadlineAt<session.deadlineAt||
        (engine===recommend&&JSON.stringify(rec.session)!==JSON.stringify(session))))session=rec.session;
    }
  }
  throw new Error("Replay did not settle by deadline");
}
const reports:Record<string,unknown>={};
const total=Object.fromEntries(["old_refresh","new_refresh","old_close","new_close"].map(k=>[k,metric()]));
const grades=["E10","U91"] as const;
let uniqueArrivals=0,cheapArrivals=0,pairedDifferent=0,pairedBetter=0,pairedWorse=0,parityMismatch=0;
for(const grade of grades){
  const replay=loadPhase6Replay(grade);
  const stats:Record<string,Metric>={};
  const stat=(k:string)=>stats[k]??(stats[k]=metric());
  for(const stationId of Object.keys(replay.rows)){
    const days=Array.from({length:replay.length},(_,i)=>{
      const day=replay.firstDay+i,price=cyclePrice(stationId,grade,day),f=phase6At(replay,stationId,day,price);
      return f?{stationId,grade,pumpCpl:f.tenths/10,modelSupported:true,consistentlyCheap:f.consistentlyCheap,
        simulationDay:day,simulationStepMs:STEP,waitCostCpl:f.waitCostCpl,phase4BuyNow:f.phase4BuyNow}:null;
    });
    for(let arrival=0;arrival+5<days.length;arrival++){
      const path=days.slice(arrival,arrival+6);
      if(!path.every(p=>p!==null))continue;
      const quotes=path.map((q,i)=>({...q!,observationAt:iso(start+i*STEP)}));
      const prices=quotes.map(q=>q.pumpCpl),cheap=quotes[0].consistentlyCheap;
      uniqueArrivals++;if(cheap)cheapArrivals++;
      for(const profile of ["cold","regular_due"] as const){
        const fills:Fill[]=profile==="cold"?[]:[34,27,20,13,6].map((days,i)=>({id:String(i),vehicleId,at:iso(start-days*DAY)}));
        for(let h=1;h<=5;h++){
          const runs={old_refresh:run(baseline,true,quotes,h,fills),new_refresh:run(recommend,true,quotes,h,fills),
            old_close:run(baseline,false,quotes,h,fills),new_close:run(recommend,false,quotes,h,fills)};
          // Preserve model decision at each arrival. Phase 9 must fix the
          // refresh issue without rewriting initial model recommendations.
          assert.equal(runs.old_refresh.initial,runs.new_refresh.initial);
          assert.equal(runs.old_close.initial,runs.new_close.initial);
          if(runs.new_refresh.lag!==runs.new_close.lag)parityMismatch++;
          const oldPaid=prices[runs.old_refresh.lag],newPaid=prices[runs.new_refresh.lag];
          if(runs.old_refresh.lag!==runs.new_refresh.lag)pairedDifferent++;
          if(newPaid<oldPaid-.001)pairedBetter++;
          if(newPaid>oldPaid+.001)pairedWorse++;
          for(const [k,v] of Object.entries(runs)){
            record(total[k],v,prices,h);
            record(stat("all/"+h+"/"+k),v,prices,h);
            if(cheap)record(stat("cheap/"+h+"/"+k),v,prices,h);
            record(stat(profile+"/"+h+"/"+k),v,prices,h);
          }
        }
      }
    }
  }
  reports[grade]=Object.fromEntries(Object.entries(stats).map(([k,v])=>[k,summary(v)]));
}
const result={status:"SIMULATED POLICY RELIABILITY ONLY — not historical or live forecasting accuracy",
  scope:{firstDay:79,lastDay:111,uniqueArrivals,cheapArrivals,grades,profiles:["cold", "regular_due"],
    horizons:[1,2,3,4,5],refreshSeconds:30,simulationStepSeconds:300,completeWindowDays:5},
  baseline:"662084df282c3cdb2796596754601332fa1be73e",
  metrics:Object.fromEntries(Object.entries(total).map(([k,v])=>[k,summary(v)])),
  paired:{differentPurchaseDay:pairedDifferent,lowerPrice:pairedBetter,higherPrice:pairedWorse,updatedCloseRefreshMismatch:parityMismatch},
  byGrade:reports};
console.log(JSON.stringify({scope:result.scope,metrics:result.metrics,paired:result.paired},null,2));
assert.equal(total.new_refresh.prematureFill,0,"unchanged-price clock tick caused early fill");
assert.equal(total.new_refresh.sameCloseChange,0,"clock-only flip");
assert.equal(total.new_refresh.boundsViolation,0,"unsafe deadline or review exceeded");
assert.equal(total.new_refresh.nonDecision,0,"complete supported replay unexpectedly abstained");
assert.equal(parityMismatch,0,"phone refresh and close-only new policy disagree");
if(process.argv.includes("--write"))writeFileSync("research/phase9/results.json",JSON.stringify(result,null,2)+"\n");
