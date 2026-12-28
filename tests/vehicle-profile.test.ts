import test from "node:test";
import assert from "node:assert/strict";
import { registrationStates, normalisePlate, validPlate, parseVehicleProfile, loadVehicleProfile } from "../lib/vehicle-profile";
import { handleVehicleLookup } from "../server/vehicle-lookup";

const origin="https://fueltiming.example.test";
function req(body:unknown,site=origin){
  return new Request(origin+"/api/vehicle",{method:"POST",headers:{"Content-Type":"application/json",origin:site},body:JSON.stringify(body)});
}
const noFetch=(async()=>{throw Error("Never call the provider")}) as typeof fetch;
test("registration profile supports all eight states and normalises alphanumeric plates, without owner data",()=>{
  assert.equal(registrationStates.length,8);
  assert.equal(normalisePlate(" 123- abc "),"123ABC");
  assert.equal(validPlate("1"),true);
  assert.equal(validPlate("123/ABC"),false);
  assert.equal(validPlate(""),false);
  for(const state of registrationStates){
    const profile=parseVehicleProfile({plate:"abc 123",state:state.id,details:{make:" Test ",model:"Car",owner:"do not save"},source:"manual"});
    assert.equal(profile?.plate,"ABC123");assert.equal(profile?.details.make,"Test");
    assert.equal("owner" in profile!.details,false);
    assert.deepEqual(loadVehicleProfile(JSON.stringify(profile)),profile);
  }
  assert.equal(parseVehicleProfile({plate:"ABC123",state:"NZ"}),null);
  assert.equal(loadVehicleProfile("corrupt"),null);
});
test("unconfigured, cross-origin, malformed, and invalid registrations never contact the provider",async()=>{
  const status=await handleVehicleLookup(new Request(origin+"/api/vehicle"),undefined,noFetch);
  assert.deepEqual(await status.json(),{available:false});
  assert.equal((await handleVehicleLookup(req({plate:"ABC123",state:"QLD"}),undefined,noFetch)).status,503);
  assert.equal((await handleVehicleLookup(req({plate:"ABC123",state:"QLD"},"https://other.example"),"test",noFetch)).status,403);
  assert.equal((await handleVehicleLookup(req({plate:"ABC123",state:"XX"}),"test",noFetch)).status,400);
  assert.equal((await handleVehicleLookup(req({plate:"ABC123",state:"QLD",other:"x".repeat(600)}),"test",noFetch)).status,400);
  assert.equal((await handleVehicleLookup(new Request(origin+"/api/vehicle"),"test",noFetch)).headers.get("cache-control"),"private, no-store");
});
test("configured lookup uses only documented provider endpoint, returns whitelisted details and flags ambiguous matches",async()=>{
  const fake=(async(input,init)=>{
    const url=new URL(String(input));assert.equal(url.origin,"https://api.plateapi.com.au");assert.equal(url.pathname,"/api/v1/lookup");
    assert.equal(url.searchParams.get("plate"),"ABC123");assert.equal(url.searchParams.get("state"),"QLD");
    assert.equal(new Headers(init?.headers).get("X-API-Key"),"test-secret");
    assert.equal(init?.redirect,"error");
    return Response.json({success:true,match:"possible",vehicle:{make:"Example",model:"Hatch",year_range:"2020-2022",engine:"2.0L",body:"Hatchback",vin:"private",owner:"private"},alternatives:[]});
  }) as typeof fetch;
  const r=await handleVehicleLookup(req({plate:"abc 123",state:"QLD"}),"test-secret",fake);
  assert.equal(r.status,200);
  const data=await r.json();
  assert.deepEqual(data,{details:{make:"Example",model:"Hatch",yearRange:"2020-2022",engine:"2.0L",body:"Hatchback"},exact:false});
  assert.doesNotMatch(JSON.stringify(data),/test-secret|owner|vin|ABC123/);
});
test("provider sandbox, unavailable and throttled results never become real vehicle details",async()=>{
  const mock=(status:number,value:object)=>(async()=>Response.json(value,{status})) as typeof fetch;
  const input={plate:"TEST123",state:"VIC"};
  assert.equal((await handleVehicleLookup(req(input),"test",mock(200,{success:true,sandbox:true,vehicle:{make:"Example",model:"Test"}}))).status,400);
  assert.equal((await handleVehicleLookup(req(input),"test",mock(200,{success:false}))).status,404);
  assert.equal((await handleVehicleLookup(req(input),"test",mock(429,{}))).status,429);
  assert.equal((await handleVehicleLookup(req(input),"test",mock(401,{}))).status,503);
  assert.equal((await handleVehicleLookup(req(input),"test",noFetch)).status,503);
});
