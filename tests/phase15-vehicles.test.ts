import test from "node:test";
import assert from "node:assert/strict";
import {activeVehicle,archiveGarageVehicle,displayVehicle,loadGarage,newVehicle,patchGaragePreferences,replaceVehicleFills,restoreGarageVehicle,saveGarageVehicle,selectGarageVehicle} from "../lib/vehicle-garage";
import {loadFuelCard,loadGarageFuelCard,SAMPLE_VEHICLE,VEHICLE} from "../lib/dashboard-personal";
import {consumptionSegments,parseOdometer,vehicleConsumption,vehicleSpend} from "../lib/vehicle-intelligence";
import {makeFuelUp} from "../lib/fuel-up-entry";
import {editReceipt} from "../lib/fuel-intelligence";
import {anonymousAlertPlan,parsePlan,ALERT_VEHICLE} from "../lib/smart-alert";
import {recommend} from "../lib/personal-timing";
import type {Fill} from "../lib/fuel-card";
const defaults={grade:"E10" as const,litres:45},now=Date.parse("2026-12-29T12:00:00+10:00"),iso=(n:number)=>new Date(n).toISOString(),day=86400000;
const id2="vehicle-12345678",vehicle=(id=VEHICLE)=>({...newVehicle(id,defaults),name:"Test car",tankLitres:55});
const fill=(id:string,days:number,odo?:number,litres?:number,fullTank=true,vehicleId=VEHICLE,grade="E10"):Fill=>({id,vehicleId,grade,at:iso(now-days*day),odometerKm:odo,litres,fullTank,paidCpl:180});
test("legacy plate and preferences migrate to the stable original vehicle ID; no registration required",()=>{
 const legacy=JSON.stringify({plate:"abc123",state:"QLD",details:{make:"Toyota",model:"Corolla"},source:"manual"});
 const g=loadGarage(null,legacy,defaults),v=activeVehicle(g);
 assert.equal(v.id,VEHICLE);assert.equal(v.plate,"ABC123");assert.equal(displayVehicle(v),"Toyota Corolla");assert.equal(v.usualLitres,45);
 const m=loadGarage(null,null,defaults);
 assert.equal(activeVehicle(m).plate,"");assert.equal(activeVehicle(m).tankLitres,null);
 assert.equal(saveGarageVehicle(m,{...vehicle(),plate:""}).activeId,VEHICLE);
});
test("garage switch remembers distinct fuel and fill preferences and archiving retains IDs",()=>{
 let g=loadGarage(null,null,defaults);
 g=saveGarageVehicle(g,{...vehicle(id2),name:"Work ute",grade:"Diesel",usualLitres:50,tankLitres:80});
 assert.equal(activeVehicle(g).grade,"Diesel");
 g=patchGaragePreferences(g,{litres:60});assert.equal(activeVehicle(g).usualLitres,60);
 g=selectGarageVehicle(g,VEHICLE);assert.equal(activeVehicle(g).grade,"E10");assert.equal(activeVehicle(g).usualLitres,45);
 g=archiveGarageVehicle(g,id2);assert.throws(()=>selectGarageVehicle(g,id2));assert.throws(()=>archiveGarageVehicle(g,VEHICLE));
 assert.equal(activeVehicle(restoreGarageVehicle(g,id2)).usualLitres,60);
 assert.deepEqual(loadGarage(JSON.stringify(g),null,defaults),g);
 assert.throws(()=>saveGarageVehicle(g,{...vehicle(id2),tankLitres:20,usualLitres:45}));
});
test("reload validates malformed vehicle details and refuses duplicate registration",()=>{
 let g=saveGarageVehicle(loadGarage(null,null,defaults),{...vehicle(),plate:"ABC123"});
 assert.throws(()=>saveGarageVehicle(g,{...vehicle(id2),plate:"ABC 123"}));
 const raw=JSON.stringify({activeId:"sample-car",vehicles:[{...vehicle(),tankLitres:20,usualLitres:90,owner:"secret"},{...vehicle(id2),tankLitres:-5},{...vehicle("vehicle-12345678"),archived:true},{id:"sample-car"}]});
 g=loadGarage(raw,null,defaults);
 assert.equal(g.vehicles.length,2);assert.equal(g.activeId,VEHICLE);
 assert.equal(activeVehicle(g).usualLitres,20);assert.equal(g.vehicles[1].tankLitres,null);assert.ok(!("owner" in activeVehicle(g)));
});
test("multi-vehicle fuel history persists same-time visits and clears only the chosen vehicle",()=>{
 const a=fill("a",1,1000,40),b=fill("b",1,8000,30,true,id2),sample=fill("sample",1,99,10,true,SAMPLE_VEHICLE);
 const all=loadGarageFuelCard(JSON.stringify([a,b,sample,{...b,id:"dupe"},{...b,at:iso(now+day),id:"future"}]),iso(now));
 assert.equal(all.length,2);assert.equal(loadFuelCard(JSON.stringify(all),iso(now)).length,1);
 assert.equal(loadFuelCard(JSON.stringify(all),iso(now),id2).length,1);
 assert.deepEqual(replaceVehicleFills(all,VEHICLE,[]),[b]);assert.throws(()=>replaceVehicleFills(all,VEHICLE,[b]));
 assert.deepEqual(replaceVehicleFills(all,id2,[{...b,litres:31}]),[a,{...b,litres:31}]);
});
test("full-to-full consumption includes partial purchased volume but excludes the anchor fill; needs two intervals",()=>{
 const rows=[fill("a",20,10000,50),fill("b",17,10200,10,false),fill("c",14,10500,30),fill("d",7,10900,40),fill("other",10,90000,90,true,id2)];
 const first=vehicleConsumption(rows.slice(0,3),vehicle(),now);assert.equal(first.segments,1);assert.equal(first.learned,null);assert.equal(first.fullTankKm,null);
 const learned=vehicleConsumption(rows,vehicle(),now);
 assert.equal(learned.segments,2);assert.equal(learned.km,900);assert.equal(learned.litres,80);assert.equal(learned.learned,8.9);
 assert.equal(learned.fullTankKm,618);
 assert.equal(vehicleConsumption([], {...vehicle(),manualConsumption:7.5},now).source,"manual");
 assert.equal(vehicleConsumption(rows,{...vehicle(),manualConsumption:7.5},now).source,"logged");
});
test("incomplete receipts, odometer rollback, ambiguous tank flags, mixed fuel systems and tiny distances cannot create learning",()=>{
 const anchor=fill("a",20,1000,40),end=fill("c",10,1500,40);
 for(const bad of [fill("b",15,1200,undefined,false),fill("b",15,900,15,false),{...fill("b",15,1200,10,false),fullTank:undefined},fill("b",15,1200,10,false,VEHICLE,"LPG"),fill("b",15,undefined,10,true)]){
  assert.equal(consumptionSegments([anchor,bad,end],VEHICLE,now).length,0);
 }
 assert.equal(consumptionSegments([anchor,{...end,odometerKm:1030}],VEHICLE,now).length,0);
 assert.equal(consumptionSegments([anchor,{...end,litres:70}],VEHICLE,now,55).length,0);
});
test("odometer is optional, validated and editable without changing receipt identity",()=>{
 assert.equal(parseOdometer(""),undefined);assert.equal(parseOdometer("0"),0);assert.throws(()=>parseOdometer("-1"));assert.throws(()=>parseOdometer("12.4"));assert.throws(()=>parseOdometer("10000000"));
 const f=makeFuelUp({context:{grade:"E10",stationId:undefined,stationName:undefined,source:null,quotedCpl:undefined,suggestedPaidCpl:undefined},atStation:false,tank:"full",litres:"",fullLitres:"40",price:"170",odometer:"12345",sample:false,id:"abc",vehicleId:id2,now});
 assert.equal(f.odometerKm,12345);assert.equal(editReceipt([f],f.id,"40","171",iso(now),"12400")[0].odometerKm,12400);
 assert.equal(editReceipt([f],f.id,"40","171",iso(now),"")[0].odometerKm,undefined);
 assert.equal(editReceipt([f],f.id,"40","171",iso(now))[0].odometerKm,12345);
});
test("spend averages use known receipts, exclude other vehicles and require period coverage",()=>{
 const rows=[fill("old",130,1000,30),fill("m1",100,1000,30),fill("m2",60,1000,30),fill("m3",35,1000,30),fill("recent",3,1000,40),fill("unknown",1,1000,undefined),fill("other",1,1000,100,true,id2)];
 const spend=vehicleSpend(rows,VEHICLE,now);
 assert.equal(spend.week.averageCents,1800);assert.equal(spend.week.priced,1);assert.equal(spend.week.records,2);
 assert.equal(spend.current.averageCents,7200);assert.equal(spend.month.averageCents,5400);
 assert.equal(vehicleSpend(rows.filter(f=>f.id==="recent"),VEHICLE,now).week.averageCents,null);
});
test("vehicle switches cannot inherit the previous confirmation; personal alerts anonymize the selected vehicle and only share its timestamps",()=>{
 const confirmation={vehicleId:id2,confirmedAt:iso(now),maxSafeWaitDays:3};
 const rows=[fill("a",1,1000,40),fill("b",2,8000,30,true,id2),fill("sample",3,99,10,true,SAMPLE_VEHICLE)];
 const plan=anonymousAlertPlan(confirmation,rows,null);
 assert.equal(plan.confirmation.vehicleId,ALERT_VEHICLE);assert.deepEqual(plan.fillTimes,[rows[1].at]);assert.ok(!JSON.stringify(plan).includes(id2));
 assert.ok(parsePlan(plan,"1","E10",now));
 assert.equal(recommend({policy:"personal_soft_zero",fills:rows,vehicleId:VEHICLE,stationId:"1",grade:"E10",now:iso(now),confirmation,quote:null}).action,"CHECK RANGE");
});
