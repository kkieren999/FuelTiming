import { handleVehicleLookup } from "../../../server/vehicle-lookup";

export const dynamic = "force-dynamic";
export const GET = (request:Request) => handleVehicleLookup(request,process.env.PLATEAPI_KEY);
export const POST = (request:Request) => handleVehicleLookup(request,process.env.PLATEAPI_KEY);
