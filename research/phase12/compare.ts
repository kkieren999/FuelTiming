// Paired synthetic close-only benchmark. Every strategy gets exactly the same
// confirmed window and never sees a future price in its decision procedure.
import { loadCatalogue } from "../../server/catalogue";
import { loadPhase6Replay } from "../../server/phase6-replay";
import { cyclePrice, DEMO_DAY } from "../../server/cycle";
import { phase6At, PHASE6_MODEL } from "../../lib/phase6";
import { recommend, type QuoteForecast, type Session } from "../../lib/personal-timing";
import type { Fill } from "../../lib/fuel-card";
import { distance } from "../../lib/replay";
import { STRATEGIES, type Strategy, type StrategyMetric, type AuditMetrics, type ValidationReport } from "../../lib/validation-types";

const STEP=300_000,DAY=86_400_000,start=Date.parse("2026-12-24T18:00:00+10:00"),iso=(n:number)=>new Date(n).toISOString();
type Run={day:number;price:number;oracle:number|null;initial:string;abstained:boolean;violation:boolean};
type ModelRun={lag:number;initial:string;abstained:boolean;violation:boolean};
export function modelRun(quotes:(QuoteForecast|null)[],horizon:number,fills:Fill[],fallback?:{stationId:string;grade:string}):ModelRun{
  let session:Session|null=null,initial="",abstained=false,violation=false;
  const {stationId,grade}=quotes[0]??fallback!,vehicleId="validation-car";
  const confirmation={vehicleId,confirmedAt:iso(start),maxSafeWaitDays:horizon};
  for(let lag=0;lag<=horizon;lag++){
    const rec=recommend({policy:"personal_soft_zero",fills,vehicleId,stationId,grade,now:iso(start+lag*STEP),quote:quotes[lag],confirmation,session});
    if(lag===0)initial=rec.action;
    if(rec.action==="WAIT"&&(!rec.session||!rec.nextReviewAt||lag>=horizon||Date.parse(rec.session.deadlineAt)>start+horizon*DAY||
       (rec.session.simulationDeadlineDay??Infinity)>(quotes[0]?.simulationDay??Infinity)+horizon||Date.parse(rec.nextReviewAt)>Date.parse(rec.session.deadlineAt)))violation=true;
    if(rec.action!=="WAIT"&&rec.action!=="FILL UP")abstained=true;
    if(rec.action!=="WAIT"||lag===horizon)return {lag,initial,abstained,violation};
    session=rec.session;
  }
  throw Error("Unsettled window");
}
export function weekdayLag(weekday:number,h:number) {
  for(let lag=0;lag<h;lag++)if((weekday+lag)%7===1||(weekday+lag)%7===2)return lag;
  return h;
}
export function watcherLag(prices:(number|null)[],arrival:number,h:number) {
  for(let lag=0;lag<h;lag++){
    const end=arrival+lag,window=prices.slice(Math.max(0,end-6),end+1);
    if(window.length!==7||!window.every((p):p is number=>p!==null))return lag; // conservative abstention buys now
    if(window[6]-Math.min(...window)<=2.001)return lag;
  }
  return h;
}
const blank=()=>({n:0,price:0,regret:0,coverage:0,nearBest:0,costly:0,wait:0,lower:0,higher:0});
const audit=():AuditMetrics=>({fills:0,correctFills:0,waits:0,correctWaits:0,realizedWaits:0,abstained:0,deadlineViolations:0,baselineCorrect:0,retainedCorrect:0});
type Acc={key:string;label:string;n:number;metrics:Record<Strategy,ReturnType<typeof blank>>;audit:AuditMetrics};
function stat(a:ReturnType<typeof blank>,r:Run,arrivalPrice:number,strategyArrival=arrivalPrice){
  a.n++;a.price+=r.price;a.wait+=r.day;
  if(r.oracle!==null){a.coverage++;a.regret+=r.price-r.oracle;a.nearBest+=Number(r.price-r.oracle<=2.001)}
  a.costly+=Number(r.price-strategyArrival>=9.999);a.lower+=Number(r.price<arrivalPrice-.001);a.higher+=Number(r.price>arrivalPrice+.001);
}
const round=(v:number)=>Math.round(v*1000)/1000;
const summary=(m:ReturnType<typeof blank>):StrategyMetric=>({n:m.n,price:round(m.price/m.n),regret:m.coverage?round(m.regret/m.coverage):null,coverage:m.coverage,
 nearBest:m.coverage?round(100*m.nearBest/m.coverage):null,costly:round(100*m.costly/m.n),wait:round(m.wait/m.n),lower:round(100*m.lower/m.n),higher:round(100*m.higher/m.n)});
export function compareStrategies():ValidationReport{
  const catalogue=loadCatalogue(),groups=new Map<string,Acc>(),siteIds=new Set<string>();
  const get=(key:string,label:string)=>{let s=groups.get(key);if(!s){s={key,label,n:0,metrics:Object.fromEntries(STRATEGIES.map(k=>[k,blank()])) as Acc["metrics"],audit:audit()};groups.set(key,s)}return s};
  let arrivals=0,cheapArrivals=0,excludedWindows=0,scenarios=0;
  for(const grade of ["E10","U91"] as const){
    const replay=loadPhase6Replay(grade),sellers=catalogue.filter(s=>s.fuels.includes(grade));
    const byId=new Map(sellers.map(s=>[s.id,s]));
    const forecasts=new Map<string,(QuoteForecast|null)[]>();
    const seriesFor=(stationId:string)=>{
      let series=forecasts.get(stationId);if(series)return series;
      series=Array.from({length:replay.length},(_,i)=>{
        const day=replay.firstDay+i,p=cyclePrice(stationId,grade,day),f=phase6At(replay,stationId,day,p);
        return f?{stationId,grade,pumpCpl:f.tenths/10,modelSupported:true,consistentlyCheap:f.consistentlyCheap,simulationDay:day,
          simulationStepMs:STEP,observationAt:iso(start),waitCostCpl:f.waitCostCpl,phase4BuyNow:f.phase4BuyNow}:null;
      });forecasts.set(stationId,series);return series;
    };
    // All currently reporting sellers within 5 km of the preferred station,
    // including outside the model boundary. No travel/discount costs assumed.
    for(const stationId of Object.keys(replay.rows)){
      const site=byId.get(stationId)!;siteIds.add(stationId);
      const neighbours=sellers.filter(s=>distance({lat:site.lat,lng:site.lng},{lat:s.lat,lng:s.lng})<=5);
      const prices=Array.from({length:DEMO_DAY+replay.length},(_,day)=>{const p=cyclePrice(stationId,grade,day);return p===null?null:p/10});
      const quotes=seriesFor(stationId);
      for(let i=0;i+5<quotes.length;i++){
        const path=quotes.slice(i,i+6);
        if(!path.every(p=>p!==null)){excludedWindows++;continue}
        const q=path.map((p,lag)=>({...p!,observationAt:iso(start+lag*STEP)})),day=q[0].simulationDay!,p=q.map(x=>x.pumpCpl),cheap=q[0].consistentlyCheap;
        const arrival=p[0];arrivals++;if(cheap)cheapArrivals++;
        const best=neighbours.map(s=>({id:s.id,price:cyclePrice(s.id,grade,day)})).filter((s):s is {id:string;price:number}=>s.price!==null)
          .sort((a,b)=>a.price-b.price||a.id.localeCompare(b.id))[0]??{id:stationId,price:arrival*10};
        const alt=Array.from({length:6},(_,lag)=>{const v=cyclePrice(best.id,grade,day+lag);return v===null?null:v/10});
        const alternateForecasts=seriesFor(best.id).slice(i,i+6).map((v,lag)=>v?{...v,observationAt:iso(start+lag*STEP)}:null);
        const prev=prices[day-3],move=prev===null||prev===undefined?"unknown":arrival-prev>=2?"rising":arrival-prev<=-2?"falling":"steady";
        for(const profile of ["cold","regular_due"] as const){
          const fills:Fill[]=profile==="cold"?[]:[34,27,20,13,6].map((d,i)=>({id:String(i),vehicleId:"validation-car",at:iso(start-d*DAY)}));
          for(let h=1;h<=5;h++){
            scenarios++;
            const model=modelRun(q,h,fills),baseline=profile==="cold"?model:modelRun(q,h,[]);
            const oracle=Math.min(...p.slice(0,h+1)),future=Math.min(...p.slice(1,h+1)),maySave=arrival-future>2.001;
            const modelNear=arrival-oracle<=2.001,baselineCorrect=baseline.initial==="FILL UP"&&modelNear;
            const actual=(lag:number,initial="",abstained=false,violation=false):Run=>({day:lag,price:p[lag],oracle,initial,abstained,violation});
            const alternate=alt.slice(0,h+1),altOracle=alternate.every(v=>v!==null)?Math.min(...alternate as number[]):null;
            const hybrid=modelRun(alternateForecasts,h,fills,{stationId:best.id,grade});
            const hybridPrice=alt[hybrid.lag]??p[hybrid.lag];
            const runs={hybrid:{...actual(hybrid.lag,hybrid.initial,hybrid.abstained,hybrid.violation),price:hybridPrice,oracle:alt[hybrid.lag]===null?null:altOracle},regular:actual(0),bargain:{...actual(0),price:best.price/10,oracle:altOracle},watcher:actual(watcherLag(prices,day,h)),fueltiming:actual(model.lag,model.initial,model.abstained,model.violation)};
            const weekday=Array.from({length:7},(_,d)=>actual(weekdayLag(d,h)));
            const slices=[get("all","All supported scenarios"),get("grade:"+grade,grade),get("horizon:"+h,h+(h===1?" day":" days")),
              get("cohort:"+(cheap?"cheap":"other"),cheap?"Consistently cheap":"Other stations"),
              get("profile:"+profile,profile==="cold"?"No logged history":"Routine due soon"),
              get("movement:"+move,move==="unknown"?"Missing prior close":move==="rising"?"Recent rise":move==="falling"?"Recent fall":"Steady"),
              get("station:"+grade+":"+stationId,site.name+" · "+grade+" · "+site.suburb)];
            for(const a of slices){
              a.n++;for(const [k,r] of Object.entries(runs))stat(a.metrics[k as Strategy],r,arrival,k==="hybrid"||k==="bargain"?best.price/10:arrival);
              for(const r of weekday)stat(a.metrics.weekday,r,arrival);
              const m=a.audit;
              if(model.initial==="FILL UP"){m.fills++;if(modelNear)m.correctFills++}
              if(model.initial==="WAIT"){m.waits++;if(maySave)m.correctWaits++;if(arrival-runs.fueltiming.price>2.001)m.realizedWaits++}
              if(model.abstained)m.abstained++;if(model.violation)m.deadlineViolations++;
              if(baselineCorrect){m.baselineCorrect++;if(model.initial==="FILL UP")m.retainedCorrect++}
            }
          }
        }
      }
    }
  }
  return {model:PHASE6_MODEL,scope:{firstDay:DEMO_DAY,lastDay:DEMO_DAY+32,arrivals,stations:siteIds.size,scenarios,cheapArrivals,excludedWindows,hypotheticalLitres:45},
    slices:[...groups.values()].map(a=>({key:a.key,label:a.label,n:a.n,metrics:Object.fromEntries(STRATEGIES.map(k=>[k,summary(a.metrics[k])])) as Record<Strategy,StrategyMetric>,audit:a.audit}))};
}
