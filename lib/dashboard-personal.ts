// Phase 8 phone-demo adapter. NEVER present these simulated inputs as the
// frozen Phase 6 estimator: the live feed and exact feature pipeline are not
// available. All fitted examples mature at or before the current demo close.
import type { Board } from "./board";
import { isFuel } from "./fuels";
import { recordFill, type Fill, type TimingBenchmark } from "./fuel-card";
import type { QuoteForecast } from "./personal-timing";

export const FUEL_CARD_KEY = "fueltiming.fuel-card.v1";
export const VEHICLE = "my-car";
export const SAMPLE_VEHICLE = "sample-car";
const DAY = 86_400_000;
function finite(x: unknown): x is number { return typeof x === "number" && Number.isFinite(x); }
function cents(x: number|null|undefined): number|null { return finite(x) && x > 0 ? x/10 : null; }
type Point={price:number;lowGap:number;trend:number;marketGap:number;marketTrend:number};
function point(own:(number|null)[],market:(number|null)[],i:number):Point|null {
  if(i<7)return null;
  const p=own[i],p3=own[i-3],m=market[i],m3=market[i-3],recent=own.slice(i-7,i+1);
  if(!finite(p)||!finite(p3)||!finite(m)||!finite(m3)||!recent.every(finite))return null;
  return {price:p,lowGap:p-Math.min(...recent as number[]),trend:p-p3,marketGap:p-m,marketTrend:m-m3};
}
// Transparent demo teacher: avoid waiting through a rise or a flat/near-low
// market; wait only when there is a meaningful recent decline. Only past/current closes.
function demoBuy(own:(number|null)[],market:(number|null)[],i:number): boolean|null {
  const x=point(own,market,i);
  if(!x)return null;
  return x.trend>=-.5 || (x.lowGap<=1 && x.trend>=-1);
}
function distance(a:Point,b:Point) {
  return Math.abs(a.lowGap-b.lowGap)/4+Math.abs(a.trend-b.trend)/3+
    Math.abs(a.marketGap-b.marketGap)/10+Math.abs(a.marketTrend-b.marketTrend)/3;
}
// Simulated expected wait-one-then-demo-teacher cost, by 1–5 day deadline.
// Nearest preceding mature states only; no current or future sim close is used as
// an outcome. The 10c penalty mirrors the Phase 6 target, not a promised saving.
export function simulatedForecast(board:Board|null,now:number):QuoteForecast|null {
  const s=board?.selected,h=board?.history,t=board?.timing;
  if(!board||board.source!=="demo"||!s||!h||!t||!finite(s.tenths)||s.tenths<=0||
      !finite(board.checkedAt)||board.checkedAt>now||now-board.checkedAt>=DAY||
      !finite(board.validForMs)||board.validForMs<=0||
      !Number.isInteger(h.day)||t.day!==h.day||h.station.at(-1)!==s.tenths||
      h.station.length!==h.market.length||(board.grade!=="E10"&&board.grade!=="U91"))return null;
  if(t.current&&(t.current.siteId!==s.id||t.current.grade!==board.grade||t.current.tenths!==s.tenths))return null;
  const own=h.station.map(cents),market=h.market.map(cents),i=own.length-1;
  const current=point(own,market,i);
  if(!current)return null;
  const waitCostCpl:(number|null)[]=[];
  const teacher=demoBuy(own,market,i);
  for(let horizon=1;horizon<=5;horizon++){
    const candidates:{dist:number;cost:number}[]=[];
    for(let j=7;j+horizon<=i;j++){
      const x=point(own,market,j);
      if(!x||!own.slice(j,j+horizon+1).every(finite))continue;
      let paid:number|null=null;
      for(let k=1;k<=horizon;k++){
        const d=demoBuy(own,market,j+k);
        if(k===horizon||d===true){paid=own[j+k];break}
        if(d===null)break;
      }
      if(paid===null)continue;
      const delta=paid-x.price;
      candidates.push({dist:distance(x,current),cost:delta+(delta>=9.999?10:0)});
    }
    candidates.sort((a,b)=>a.dist-b.dist);
    const nearest=candidates.slice(0,16);
    const totalWeight=nearest.reduce((sum,c)=>sum+1/(1+c.dist),0);
    waitCostCpl.push(nearest.length>=8?nearest.reduce((sum,c)=>sum+c.cost/(1+c.dist),0)/totalWeight:null);
  }
  // Demo-only eligibility proxy, NOT the Phase 5 180-day nearest-peer cohort.
  const comparable=own.flatMap((p,j)=>finite(p)&&finite(market[j])?[p-market[j]!]:[]);
  const cheap=comparable.length>=30&&comparable.filter(g=>g<=2).length/comparable.length>=.60;
  // An existing seven-day Fill up alert is a conservative guard in the phone
  // demo. Preserve its notifications and do not convert it to an accuracy claim.
  const urgent=t.current?.action==="Fill up";
  return {stationId:s.id,grade:board.grade,observationAt:new Date(board.checkedAt).toISOString(),
    pumpCpl:s.tenths/10,modelSupported:true,consistentlyCheap:cheap&&!urgent,
    waitCostCpl,phase4BuyNow:Array(5).fill(urgent?true:teacher)};
}

// Treat local storage as untrusted; no fabricated records, future visits,
// malformed dates or unknown optional fields. Never use generated samples here.
export function loadFuelCard(raw:string|null,now:string):Fill[] {
  if(!raw)return [];
  try {
    const source:unknown=JSON.parse(raw);
    if(!Array.isArray(source))return [];
    let rows:Fill[]=[];
    for(const x of source.slice(-1000)){
      if(!x||typeof x!=="object"||x.vehicleId!==VEHICLE||typeof x.id!=="string"||typeof x.at!=="string")continue;
      const row:Fill={id:x.id.slice(0,100),vehicleId:VEHICLE,at:x.at};
      if(typeof x.stationId==="string"&&/^\d{1,15}$/.test(x.stationId))row.stationId=x.stationId;
      if(isFuel(x.grade))row.grade=x.grade;
      if(finite(x.litres)&&x.litres>0&&x.litres<=1000)row.litres=x.litres;
      if(finite(x.paidCpl)&&x.paidCpl>0&&x.paidCpl<=1000)row.paidCpl=x.paidCpl;
      if(typeof x.fullTank==="boolean")row.fullTank=x.fullTank;
      try{rows=recordFill(rows,row,now)}catch{/* skip invalid/duplicate stored row */}
    }
    return rows;
  }catch{return []}
}
export function brisbaneDate(ms:number) {return new Date(ms+10*3600000).toISOString().slice(0,10)}
export function visitTimestamp(date:string,now:number) {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||date>brisbaneDate(now))throw Error("Choose today or a past date.");
  if(date===brisbaneDate(now))return new Date(now).toISOString();
  const s=date+"T12:00:00+10:00",t=Date.parse(s);
  if(!Number.isFinite(t)||brisbaneDate(t)!==date)throw Error("Choose a valid visit date.");
  return s;
}
// Six fictional visits, isolated in memory. Scores are calculated only on
// fully observed historical simulated closes, not real fuel purchases.
// Anchored to the demo history's clock, then mapped to illustrative visit dates.
export function exampleCard(board:Board|null,now:number) {
  const fills:Fill[]=[],benchmarks:Record<string,TimingBenchmark>={};
  const site=board?.selected,h=board?.history;
  const iso=(ago:number)=>new Date(now-ago*DAY).toISOString();
  for(const ago of [41,34,27,20,13,6]){
    const f:Fill={id:"sample-"+ago,vehicleId:SAMPLE_VEHICLE,at:iso(ago),stationId:site?.id,grade:board?.grade};
    fills.push(f);
    if(board?.source!=="demo"||!site||!h)continue;
    const i=h.station.length-1-ago;
    if(i<2||i+2>=h.station.length)continue;
    const path=h.station.slice(i-2,i+3).map(cents);
    if(!path.every(finite))continue;
    const actual=path[2]!;
    benchmarks[f.id]={stationId:site.id,grade:board.grade,decisionAt:iso(ago+2),deadlineAt:iso(ago-2),
      minObservedPumpCpl:Math.min(...path as number[]),actualComparablePumpCpl:actual,fullCoverage:true,clockMatched:true};
  }
  return {fills,benchmarks};
}
