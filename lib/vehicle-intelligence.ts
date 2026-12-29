// Phase 15. Descriptive analytics only: never used to infer remaining fuel,
// confirm a waiting limit, or make a buy/wait decision.
import type {Fill} from "./fuel-card";
import type {Vehicle} from "./vehicle-garage";
const DAY=86_400_000,SHIFT=10*3600000;
const validNumber=(x:unknown,min:number,max:number):x is number=>typeof x==="number"&&Number.isFinite(x)&&x>=min&&x<=max;
export const validOdometer=(x:unknown):x is number=>validNumber(x,0,9_999_999);
export function parseOdometer(raw:string|undefined):number|undefined{
 if(raw===undefined||!raw.trim())return undefined;
 const n=Number(raw);
 if(!validOdometer(n)||!Number.isInteger(n))throw Error("Enter a valid odometer reading in whole kilometres.");
 return n;
}
type Segment={km:number;litres:number;cpl:number;family:string};
const family=(grade:string|undefined)=>grade==="LPG"?"lpg":grade==="Diesel"||grade==="PremiumDiesel"?"diesel":grade&&["E10","U91","P95","P98","E85","Opal"].includes(grade)?"petrol":"unknown";
export function consumptionSegments(fills:readonly Fill[],vehicleId:string,now:number,tankLitres?:number|null):Segment[]{
 const rows=fills.filter(f=>f.vehicleId===vehicleId&&Number.isFinite(Date.parse(f.at))&&Date.parse(f.at)<=now).sort((a,b)=>Date.parse(a.at)-Date.parse(b.at));
 const segments:Segment[]=[];
 let start:Fill|null=null,volume=0,complete=true,lastOdo:number|null=null;
 for(const f of rows){
  if(start){
   if(!validNumber(f.litres,.01,1000)||typeof f.fullTank!=="boolean"||family(f.grade)!==family(start.grade)||family(f.grade)==="unknown"||(tankLitres!=null&&f.litres>tankLitres+1))complete=false;
   else volume+=f.litres;
   if(f.odometerKm!==undefined){if(!validOdometer(f.odometerKm)||lastOdo!==null&&f.odometerKm<lastOdo)complete=false;else lastOdo=f.odometerKm;}
   if(f.fullTank===true){
    if(complete&&validOdometer(f.odometerKm)&&validOdometer(start.odometerKm)){
     const km=f.odometerKm-start.odometerKm,cpl=100*volume/km;
     // Tiny intervals and grossly implausible readings are not learned.
     if(km>=50&&km<=200_000&&validNumber(cpl,1,100))segments.push({km,litres:volume,cpl,family:family(start.grade)});
    }
   }
  }
  // Every full fill is a new anchor. Missing odometer => no next segment
  // until a later full reading. Its purchased litres do not count in the next interval.
  if(f.fullTank===true){start=validOdometer(f.odometerKm)?f:null;volume=0;complete=true;lastOdo=start?.odometerKm??null;}
 }
 return segments;
}
const round=(x:number)=>Math.round(x*10)/10;
export function vehicleConsumption(fills:readonly Fill[],vehicle:Vehicle,now:number){
 const segments=consumptionSegments(fills,vehicle.id,now,vehicle.tankLitres).filter(s=>s.family===family(vehicle.grade)).slice(-6);
 const km=segments.reduce((s,v)=>s+v.km,0),litres=segments.reduce((s,v)=>s+v.litres,0);
 const learned=segments.length>=2?round(litres*100/km):null;
 const manual=validNumber(vehicle.manualConsumption,1,100)?vehicle.manualConsumption:null;
 const rate=learned??manual;
 const fullTankKm=rate!==null&&validNumber(vehicle.tankLitres,5,300)?Math.round(vehicle.tankLitres*100/rate):null;
 return {segments:segments.length,km,litres,learned,rate,source:learned!==null?"logged" as const:manual!==null?"manual" as const:null,fullTankKm};
}
function period(rows:Fill[],from:number,to:number,divisor:number,requireHistory:boolean){
 const window=rows.filter(f=>Date.parse(f.at)>=from&&Date.parse(f.at)<to);
 const priced=window.filter(f=>validNumber(f.litres,.01,1000)&&validNumber(f.paidCpl,.01,1000));
 const knownCents=priced.reduce((s,f)=>s+Math.round(f.litres!*f.paidCpl!),0);
 const covered=!requireHistory||rows.some(f=>Date.parse(f.at)<=from);
 return {averageCents:covered&&priced.length?Math.round(knownCents/divisor):null,records:window.length,priced:priced.length,covered};
}
export function vehicleSpend(fills:readonly Fill[],vehicleId:string,now:number){
 const rows=fills.filter(f=>f.vehicleId===vehicleId&&Number.isFinite(Date.parse(f.at))&&Date.parse(f.at)<=now);
 const today=new Date(now+SHIFT),month=Date.UTC(today.getUTCFullYear(),today.getUTCMonth(),1)-SHIFT;
 const threeMonths=Date.UTC(today.getUTCFullYear(),today.getUTCMonth()-3,1)-SHIFT;
 return {week:period(rows,now-28*DAY,now+1,4,true),month:period(rows,threeMonths,month,3,true),current:period(rows,month,now+1,1,false)};
}
