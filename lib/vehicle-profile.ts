export const VEHICLE_PROFILE_KEY = "fueltiming.vehicle-profile.v1";

export const registrationStates = [
  {id:"QLD",name:"Queensland",check:"https://www.qld.gov.au/transport/registration/check-rego"},
  {id:"NSW",name:"New South Wales",check:"https://www.service.nsw.gov.au/transaction/check-a-vehicle-registration"},
  {id:"VIC",name:"Victoria",check:"https://www.vicroads.vic.gov.au/registration/buy-sell-or-transfer-a-vehicle/check-vehicle-registration/vehicle-registration-enquiry-"},
  {id:"WA",name:"Western Australia",check:"https://online.transport.wa.gov.au/webExternal/registration/?0="},
  {id:"SA",name:"South Australia",check:"https://www.sa.gov.au/topics/driving-and-transport/registration/vehicle-registration/transfers/check-registration-expiry"},
  {id:"TAS",name:"Tasmania",check:"https://www.transport.tas.gov.au/rego-status/search"},
  {id:"ACT",name:"Australian Capital Territory",check:"https://www.accesscanberra.act.gov.au/driving-transport-and-parking/registration/vehicle-registration-records"},
  {id:"NT",name:"Northern Territory",check:"https://nt.gov.au/driving/rego/existing-nt-registration/rego-check"},
] as const;
export type RegoState = typeof registrationStates[number]["id"];
export type VehicleDetails = {make:string;model:string;yearRange:string;engine:string;body:string};
export type VehicleProfile = {plate:string;state:RegoState;details:VehicleDetails;source:"manual"|"lookup"};

export const emptyVehicleDetails = (): VehicleDetails => ({make:"",model:"",yearRange:"",engine:"",body:""});
export const normalisePlate = (s:string) => s.trim().toUpperCase().replace(/[ -]/g,"");
export const validPlate = (s:string) => /^[A-Z0-9]{1,10}$/.test(normalisePlate(s));
export function validState(v:unknown): v is RegoState {
  return registrationStates.some(s=>s.id===v);
}
function clean(value:unknown,max=90) {
  return typeof value==="string" ? value.replace(/[\u0000-\u001f\u007f]/g,"").trim().slice(0,max) : "";
}
export function cleanVehicleDetails(value:unknown): VehicleDetails {
  const d=value && typeof value==="object" ? value as Partial<VehicleDetails> : {};
  return {make:clean(d.make),model:clean(d.model),yearRange:clean(d.yearRange,24),engine:clean(d.engine,48),body:clean(d.body,48)};
}
export function parseVehicleProfile(value:unknown):VehicleProfile|null {
  if (!value||typeof value!=="object") return null;
  const x=value as Partial<VehicleProfile>;
  if (typeof x.plate!=="string"||!validPlate(x.plate)||!validState(x.state)) return null;
  return {plate:normalisePlate(x.plate),state:x.state,details:cleanVehicleDetails(x.details),source:x.source==="lookup"?"lookup":"manual"};
}
export function loadVehicleProfile(raw:string|null):VehicleProfile|null {
  try{return raw?parseVehicleProfile(JSON.parse(raw)):null}catch{return null}
}
