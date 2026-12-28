import { cleanVehicleDetails, normalisePlate, validPlate, validState } from "../lib/vehicle-profile";

/** Private-app only, opt-in. The key never reaches the browser. No registry data
 * is retained on the server; only the returned vehicle-description fields leave it.
 * Provider reference: https://plateapi.com.au/docs/ */
function reply(body:object,status=200) {
  return Response.json(body,{status,headers:{"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});
}
async function jsonBody(request:Request):Promise<unknown>{
  if(request.headers.get("content-type")?.split(";")[0]!=="application/json")return null;
  const reader=request.body?.getReader();
  if(!reader)return null;
  try{
    const bytes=new Uint8Array(512);let size=0;
    for(;;){
      const {value,done}=await reader.read();
      if(done) return JSON.parse(new TextDecoder().decode(bytes.subarray(0,size)));
      if(size+value.length>bytes.length){await reader.cancel();return null}
      bytes.set(value,size);size+=value.length;
    }
  }catch{return null}
}
export async function handleVehicleLookup(request:Request,key:string|undefined,fetcher:typeof fetch=fetch){
  const configured=!!key?.trim();
  if(request.method==="GET")return reply({available:configured});
  if(request.method!=="POST")return reply({error:"method"},405);
  if(request.headers.get("origin")!==new URL(request.url).origin||
    (request.headers.get("sec-fetch-site")??"same-origin")!=="same-origin")return reply({error:"origin"},403);
  if(!configured)return reply({error:"not_configured"},503);
  const value=await jsonBody(request);
  const input=value&&typeof value==="object"?value as {plate?:unknown;state?:unknown}:{};
  if(typeof input.plate!=="string"||!validPlate(input.plate)||!validState(input.state))return reply({error:"invalid_registration"},400);
  const url=new URL("https://api.plateapi.com.au/api/v1/lookup");
  url.search=new URLSearchParams({plate:normalisePlate(input.plate),state:input.state}).toString();
  try{
    const res=await fetcher(url,{headers:{"X-API-Key":key!,"Accept":"application/json"},redirect:"error",signal:AbortSignal.timeout(15000)});
    if(res.status===429)return reply({error:"lookup_limit"},429);
    if(res.status===401||res.status===403)return reply({error:"provider_configuration"},503);
    if(!res.ok)return reply({error:res.status===404?"not_found":"provider_unavailable"},res.status===404?404:503);
    const data=await res.json();
    if(data?.success!==true||!data.vehicle)return reply({error:"not_found"},404);
    if(data.sandbox===true)return reply({error:"sandbox_plate"},400);
    const v=data.vehicle;
    const details=cleanVehicleDetails({make:v.make,model:v.model,yearRange:v.year_range,engine:v.engine,body:v.body});
    if(!details.make||!details.model)return reply({error:"not_found"},404);
    return reply({details,exact:data.match==="exact"});
  }catch{return reply({error:"provider_unavailable"},503)}
}
