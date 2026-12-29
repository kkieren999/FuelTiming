// Paired, fixed policy replay. Do not tune on the stress output.
import {readFileSync,writeFileSync} from "node:fs";
import {gunzipSync} from "node:zlib";
import {loadPhase6Replay} from "../../server/phase6-replay";
import {syntheticClose,DEMO_DAY} from "../../server/cycle";
import {loadCatalogue} from "../../server/catalogue";
import {phase6At,type Phase6Replay} from "../../lib/phase6";
import {recommend,type QuoteForecast,type Session} from "../../lib/personal-timing";
import type {Fill} from "../../lib/fuel-card";
import {quote,isSevenEleven} from "../../lib/discounts";
import {riskAdjusted,RISK_POLICIES,type RiskPolicy,type RiskContext} from "../../lib/risk-timing";
const STEP=300000,DAY=86400000,start=Date.parse("2026-12-24T18:00:00+10:00"),iso=(n:number)=>new Date(n).toISOString();
const grades=["E10","U91"] as const;
type Grade=typeof grades[number];
type Panel={first:number;start:number;last:number;sites:{id:string}[];prices:(number|null)[][][];replays:Record<Grade,Phase6Replay>;causalPrefix:boolean;modelSha256:string};
const stress=JSON.parse(gunzipSync(readFileSync(process.argv[2])).toString()) as Panel;
const catalogue=new Map(loadCatalogue().map(s=>[s.id,s]));
const blank=()=>({n:0,arrival:0,paid:0,near:0,costly:0,fill:0,correctFill:0,wait:0,correctWait:0,realized:0,baseCorrectFill:0,retainedFill:0,baseCorrectWait:0,retainedWait:0,overrides:0,violations:0});
type Acc=ReturnType<typeof blank>;
type Groups=Map<string,Record<RiskPolicy,Acc>>;
const round=(n:number)=>Math.round(n*1000)/1000;
const ratio=(a:number,b:number)=>b?round(100*a/b):null;
function summary(a:Acc){return {...a,meanSavingCpl:round((a.arrival-a.paid)/a.n),nearBestPct:ratio(a.near,a.n),costlyPct:ratio(a.costly,a.n),fillAccuracy:ratio(a.correctFill,a.fill),waitAccuracy:ratio(a.correctWait,a.wait),fillRetention:ratio(a.retainedFill,a.baseCorrectFill),waitRetention:ratio(a.retainedWait,a.baseCorrectWait),realizedWaitPct:ratio(a.realized,a.wait)}}
function record(a:Acc,prices:number[],lag:number,initial:string,baseInitial:string,over:boolean,violation:boolean){
 const arrival=prices[0],oracle=Math.min(...prices),maySave=arrival-Math.min(...prices.slice(1))>2.001,near=arrival-oracle<=2.001;
 a.n++;a.arrival+=arrival;a.paid+=prices[lag];a.near+=Number(prices[lag]-oracle<=2.001);a.costly+=Number(prices[lag]-arrival>=9.999);
 a.fill+=Number(initial==="FILL UP");a.correctFill+=Number(initial==="FILL UP"&&near);
 a.wait+=Number(initial==="WAIT");a.correctWait+=Number(initial==="WAIT"&&maySave);a.realized+=Number(initial==="WAIT"&&arrival-prices[lag]>2.001);
 a.baseCorrectFill+=Number(baseInitial==="FILL UP"&&near);a.retainedFill+=Number(baseInitial==="FILL UP"&&near&&initial==="FILL UP");
 a.baseCorrectWait+=Number(baseInitial==="WAIT"&&maySave);a.retainedWait+=Number(baseInitial==="WAIT"&&maySave&&initial==="WAIT");
 a.overrides+=Number(over);a.violations+=Number(violation);
}
function replay(kind:"demo"|"stress"){
 const groups:Groups=new Map(),stations=new Set<string>();let arrivals=0,excluded=0;
 const get=(k:string)=>{let a=groups.get(k);if(!a){a=Object.fromEntries(RISK_POLICIES.map(p=>[p,blank()])) as Record<RiskPolicy,Acc>;groups.set(k,a)}return a};
 for(const [gi,grade] of grades.entries()){
  const r=kind==="demo"?loadPhase6Replay(grade):stress.replays[grade];
  const idx=new Map(stress.sites.map((s,i)=>[s.id,i]));
  for(const id of Object.keys(r.rows)){
   stations.add(id);const site=catalogue.get(id)!;
   const price=(d:number)=>kind==="demo"?syntheticClose(id,grade,d):stress.prices[gi][d-stress.first]?.[idx.get(id)!]??null;
   const f=Array.from({length:r.length},(_,i)=>phase6At(r,id,r.firstDay+i,price(r.firstDay+i)));
   const histories=f.map((_,i)=>Array.from({length:60},(_,j)=>price(r.firstDay+i-59+j)));
   for(let i=0;i+5<f.length;i++){
    const path=f.slice(i,i+6);if(!path.every(x=>x!==undefined)){excluded++;continue}
    arrivals++;const fs=path.map(x=>x!),p=fs.map(x=>x.tenths/10),cheap=fs[0].consistentlyCheap;
    const q:QuoteForecast[]=fs.map((x,lag)=>({stationId:id,grade,pumpCpl:p[lag],modelSupported:true,consistentlyCheap:x.consistentlyCheap,simulationDay:x.day,simulationStepMs:STEP,observationAt:iso(start+lag*STEP),waitCostCpl:x.waitCostCpl,phase4BuyNow:x.phase4BuyNow}));
    const slices=["all",grade,cheap?"cheap":"other",...(kind==="stress"?[fs[0].day<157?"fast":"slow"]:[])];
    // Hypothetical lock on arrival date only, 12c below pump, alternative 6c Linkt.
    // Compare prices after the lock expires; a 6c recurring offer cancels in timing.
    const lockDay="2026-12-24",locked=isSevenEleven(site);
    const lock=locked?quote(site,grade,p[0],45,lockDay,["linkt"],{grade,price:p[0]-12,start:"2026-12-18"}):null;
    const recurring=locked?quote(site,grade,p[0],45,lockDay,["linkt"],null):null;
    const lockPrices=locked?p.map((v,lag)=>lag===0?lock!.price:quote(site,grade,v,45,lockDay,["linkt"],null).price):[];
    for(const profile of ["cold","regular_due"]){
     const fills:Fill[]=profile==="cold"?[]:[34,27,20,13,6].map((d,k)=>({id:String(k),vehicleId:"validation-car",at:iso(start-d*DAY)}));
     for(let h=1;h<=5;h++){
      let session:Session|null=null,violation=false;
      const actions:string[]=[], contexts:RiskContext[]=[];
      for(let lag=0;lag<=h;lag++){
       const rec=recommend({policy:"personal_soft_zero",fills,vehicleId:"validation-car",stationId:id,grade,now:iso(start+lag*STEP),quote:q[lag],confirmation:{vehicleId:"validation-car",confirmedAt:iso(start),maxSafeWaitDays:h},session});
       actions.push(rec.action);
       contexts.push({forecast:fs[lag],stationId:id,grade,day:fs[lag].day,tenths:fs[lag].tenths,history:histories[i+lag],horizon:rec.horizon??0,litres:45,minimumDollars:1});
       if(rec.action==="WAIT"&&(!rec.session||!rec.nextReviewAt||lag>=h||Date.parse(rec.session.deadlineAt)>start+h*DAY||(rec.session.simulationDeadlineDay??Infinity)>fs[0].day+h||Date.parse(rec.nextReviewAt)>Date.parse(rec.session.deadlineAt)))violation=true;
       if(rec.action!=="WAIT"||lag===h)break;session=rec.session;
      }
      const baseLag=actions.length-1;
      const run=(policy:RiskPolicy,withLock=false)=>{
       let lag=baseLag,initial=actions[0],over=false;
       for(let j=0;j<actions.length&&actions[j]==="WAIT";j++){
        const c={...contexts[j],expiringEdgeCpl:withLock&&j===0?recurring!.price-lock!.price:0};
        const r=riskAdjusted(actions[j],policy,c);
        if(r.action==="FILL UP"){lag=j;over=true;if(j===0)initial=r.action;break}
       }return {lag,initial,over};
      };
      for(const policy of RISK_POLICIES){
       const {lag,initial,over}=run(policy);
       for(const k of [...slices,"horizon:"+h])record(get(k)[policy],p.slice(0,h+1),lag,initial,actions[0],over,violation);
       if(locked){const z=run(policy,true);record(get("expiringLock")[policy],lockPrices.slice(0,h+1),z.lag,z.initial,actions[0],z.over,violation)}
      }
     }
    }
   }
  }
 }
 return {kind,stations:stations.size,arrivals,excluded,groups:Object.fromEntries([...groups].map(([k,v])=>[k,Object.fromEntries(RISK_POLICIES.map(p=>[p,summary(v[p])]))]))};
}
const report={version:"phase13-risk-shadow-v1",promoted:false,protocol:{litres:45,minimumDollars:1,scope:"Brisbane E10/U91; matched six-close windows; two driver routines and five confirmed horizons",stress:"90 new synthetic closes; faster and slower cycles, staggered price pulses; no fitting; not independent historical or live data",stressPrefix:stress.causalPrefix,modelSha256:stress.modelSha256},datasets:[replay("demo"),replay("stress")]};
writeFileSync("research/phase13/report.json",JSON.stringify(report));
for(const d of report.datasets){console.log(d.kind,d.arrivals,d.stations,d.excluded);for(const [k,a] of Object.entries(d.groups.all)){console.log(k,a.n,a.waitAccuracy,a.costlyPct,a.fillAccuracy,a.fillRetention,a.waitRetention,a.meanSavingCpl,a.overrides,a.violations)}}
