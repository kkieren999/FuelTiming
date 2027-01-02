// Phase 15. Device-local garage; immutable IDs preserve legacy fill association.
import {isFuel,type Fuel} from "./fuels";
import {cleanVehicleDetails,emptyVehicleDetails,loadVehicleProfile,normalisePlate,validPlate,validState,type RegoState,type VehicleDetails} from "./vehicle-profile";
import {normalizeRefillInterval,type Fill,type RefillInterval} from "./fuel-card";
export const GARAGE_KEY="fueltiming.garage.v1";
export const LEGACY_VEHICLE_ID="my-car";
export const MAX_VEHICLES=30;
export type Vehicle = {id:string;name:string;plate:string;state:RegoState;details:VehicleDetails;source:"manual"|"lookup";grade:Fuel;usualLitres:number;tankLitres:number|null;manualConsumption:number|null;refillDays?:RefillInterval|null;archived:boolean};
export type Garage={activeId:string;vehicles:Vehicle[]};
type Defaults={grade:Fuel;litres:number};
const validNum=(n:unknown,min:number,max:number):n is number=>typeof n==="number"&&Number.isFinite(n)&&n>=min&&n<=max;
export const realVehicleId=(v:unknown):v is string=>v===LEGACY_VEHICLE_ID||typeof v==="string"&&/^vehicle-[a-zA-Z0-9-]{8,80}$/.test(v);
const cleanName=(s:unknown)=>typeof s==="string"?s.replace(/[\u0000-\u001f\u007f]/g,"").trim().slice(0,40):"";
export function newVehicle(id:string,defaults:Defaults):Vehicle{
 if(!realVehicleId(id))throw Error("Invalid vehicle ID.");
 return {id,name:"My car",plate:"",state:"QLD",details:emptyVehicleDetails(),source:"manual",grade:defaults.grade,usualLitres:defaults.litres,tankLitres:null,manualConsumption:null,refillDays:null,archived:false};
}
export function displayVehicle(v:Vehicle):string {return v.name||[v.details.make,v.details.model].filter(Boolean).join(" ")||"My car"}
function cleanVehicle(x:unknown,d:Defaults):Vehicle|null{
 if(!x||typeof x!=="object")return null;
 const v=x as Partial<Vehicle>;
 if(!realVehicleId(v.id))return null;
 const plate=typeof v.plate==="string"&&validPlate(v.plate)?normalisePlate(v.plate):"";
 const tankLitres=validNum(v.tankLitres,5,300)?v.tankLitres:null;
 const usual=Number.isInteger(v.usualLitres)&&validNum(v.usualLitres,5,100)?v.usualLitres:d.litres;
 return {id:v.id,name:cleanName(v.name),plate,state:validState(v.state)?v.state:"QLD",details:cleanVehicleDetails(v.details),
  source:plate&&v.source==="lookup"?"lookup":"manual",grade:isFuel(v.grade)?v.grade:d.grade,
  usualLitres:tankLitres===null?usual:Math.min(usual,Math.floor(tankLitres)),
  tankLitres,
  manualConsumption:validNum(v.manualConsumption,1,100)?v.manualConsumption:null,refillDays:normalizeRefillInterval(v.refillDays),archived:v.archived===true};
}
export function loadGarage(raw:string|null,legacy:string|null,defaults:Defaults):Garage{
 try{
  const g=raw?JSON.parse(raw):null;
  if(g&&Array.isArray(g.vehicles)){
   const vehicles:Vehicle[]=[],seen=new Set<string>();
   for(const item of g.vehicles){const v=cleanVehicle(item,defaults);if(v&&!seen.has(v.id)){vehicles.push(v);seen.add(v.id)}}
   // Keep all valid historic vehicle IDs, including archived ones. Never truncate on read.
   if(vehicles.length){
    let active=vehicles.find(v=>v.id===g.activeId&&!v.archived)??vehicles.find(v=>!v.archived);
    if(!active){active={...vehicles[0],archived:false};vehicles[0]=active}
    return {activeId:active.id,vehicles};
   }
  }
 }catch{/* fall back without touching old storage */}
 const profile=loadVehicleProfile(legacy),base=newVehicle(LEGACY_VEHICLE_ID,defaults);
 const v=profile?{...base,...profile,name:[profile.details.make,profile.details.model].filter(Boolean).join(" ").slice(0,40)||"My car"}:base;
 return {activeId:v.id,vehicles:[v]};
}
export const activeVehicle=(g:Garage)=>g.vehicles.find(v=>v.id===g.activeId)!;
export function selectGarageVehicle(g:Garage,id:string):Garage{if(!g.vehicles.some(v=>v.id===id&&!v.archived))throw Error("Choose an active vehicle.");return {...g,activeId:id}}
export function saveGarageVehicle(g:Garage,v:Vehicle):Garage {
 const clean=cleanVehicle(v,{grade:v.grade,litres:v.usualLitres});
 if(!clean||!clean.name||!isFuel(v.grade)||!Number.isInteger(v.usualLitres)||!validNum(v.usualLitres,5,100)||
    v.plate!==""&&!validPlate(v.plate)||!validState(v.state)||
    v.tankLitres!==null&&!validNum(v.tankLitres,5,300)||v.manualConsumption!==null&&!validNum(v.manualConsumption,1,100))
  throw Error("Check the vehicle name, fuel and optional specifications.");
 if(v.tankLitres!==null&&v.usualLitres>v.tankLitres)throw Error("Usual fill cannot exceed the entered tank capacity.");
 const duplicate=clean.plate&&g.vehicles.some(x=>x.id!==v.id&&x.plate===clean.plate&&x.state===clean.state);
 if(duplicate)throw Error("That registration is already saved. Restore the archived vehicle if needed.");
 const exists=g.vehicles.some(x=>x.id===v.id);
 if(!exists&&g.vehicles.length>=MAX_VEHICLES)throw Error("Vehicle limit reached.");
 const saved={...clean,archived:false};
 return {activeId:saved.id,vehicles:exists?g.vehicles.map(x=>x.id===saved.id?saved:x):[...g.vehicles,saved]};
}
export function archiveGarageVehicle(g:Garage,id:string):Garage {
 if(!g.vehicles.some(v=>v.id===id&&!v.archived))throw Error("Vehicle not found.");
 if(g.vehicles.filter(v=>!v.archived).length<2)throw Error("Keep at least one active vehicle.");
 const vehicles=g.vehicles.map(v=>v.id===id?{...v,archived:true}:v);
 return {vehicles,activeId:g.activeId===id?vehicles.find(v=>!v.archived)!.id:g.activeId};
}
export function restoreGarageVehicle(g:Garage,id:string):Garage{
 if(!g.vehicles.some(v=>v.id===id&&v.archived))throw Error("Archived vehicle not found.");
 return {activeId:id,vehicles:g.vehicles.map(v=>v.id===id?{...v,archived:false}:v)};
}
export function patchGaragePreferences(g:Garage,patch:{grade?:Fuel;litres?:number}):Garage {
 const current=activeVehicle(g),grade=isFuel(patch.grade)?patch.grade:current.grade;
 const litres=Number.isInteger(patch.litres)&&validNum(patch.litres,5,100)?patch.litres:current.usualLitres;
 const usualLitres=current.tankLitres!==null?Math.min(litres,Math.floor(current.tankLitres)):litres;
 if(grade===current.grade&&usualLitres===current.usualLitres)return g;
 return {...g,vehicles:g.vehicles.map(v=>v.id===g.activeId?{...v,grade,usualLitres}:v)};
}
// Preserve all other vehicles, including archived or orphaned records.
export function replaceVehicleFills(all:readonly Fill[],vehicleId:string,rows:readonly Fill[]):Fill[]{
 if(!realVehicleId(vehicleId)||rows.some(f=>f.vehicleId!==vehicleId))throw Error("Vehicle history does not match.");
 const other=all.filter(f=>f.vehicleId!==vehicleId);
 const ids=new Set(other.map(f=>f.id));if(rows.some(f=>ids.has(f.id)))throw Error("Duplicate fuel-up ID.");
 return [...other,...rows].sort((a,b)=>Date.parse(a.at)-Date.parse(b.at));
}
