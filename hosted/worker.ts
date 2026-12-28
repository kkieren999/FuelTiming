import { demoBoard, type Tape } from "./board";
import { playbackAt, handleBackground } from "./smart-push";
import { handlePush, type Context, type Environment } from "./push";
import { handleShadow, scheduledShadow } from "./shadow";
import { handleVehicleLookup } from "../server/vehicle-lookup";

declare const BUNDLED_ASSETS: Record<string, [string, string, boolean]>;
declare const SIMULATION_DATA: Tape;

const assets = BUNDLED_ASSETS;
const tape = SIMULATION_DATA;


// Each browser starts with Freedom's simulated Fill up opportunity. The
// timestamp cookie is only a playback position and grants no permissions.
function clock(request: Request, now: number) {
  const stored = Number(
    request.headers.get("cookie")?.match(/(?:^|;\s*)fuel_demo=(\d{13})(?:;|$)/)?.[1],
  );
  const fresh = !Number.isSafeInteger(stored) || stored<=0 || stored>now;
  const start = fresh ? now : stored;
  const {index,checkedAt}=playbackAt(start,now)!;
  return {
    index,
    checkedAt,
    cookie: fresh
      ? `fuel_demo=${start}; Max-Age=604800; Path=/; HttpOnly; Secure; SameSite=Lax`
      : null,
  };
}

async function serve(request: Request, env: Environment, ctx: Context): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/$/, "") || "/";
  const now = Date.now();
  const { index, checkedAt, cookie } = clock(request, now);
  if (path === "/api/vehicle") return handleVehicleLookup(request,env.PLATEAPI_KEY);
  if (path === "/api/push/background") {
    const response=await handleBackground(request,env,tape);
    // Reuse the authenticated hourly job, independently of alert delivery.
    // An intake problem never changes the notification response or state.
    if(request.method==="POST"&&response.ok&&ctx?.waitUntil)ctx.waitUntil(scheduledShadow(env,tape,now).catch(()=>{}));
    return response;
  }
  if(path==="/api/validation")return handleShadow(request,env,tape);
  if (path === "/api/push") return handlePush(request, env, ctx, tape, index, checkedAt);
  if (!["GET", "HEAD"].includes(request.method)) return new Response(null, { status: 405 });
  const headers = new Headers({
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    // Site-restricted map keys need the referring origin. Never send a
    // station, grade or other URL parameters to a tile provider.
    "Referrer-Policy": "strict-origin",
  });
  if (path === "/api/prices") {
    const board = demoBoard(tape, index, checkedAt, now, url.searchParams);
    if (cookie) headers.set("Set-Cookie", cookie);
    return Response.json(board ?? { state: "invalid" }, { status: board ? 200 : 400, headers });
  }
  const home = ["/", "/prices", "/replay", "/validation"].includes(path);
  const asset = assets[home ? "/" : path];
  if (!asset) return new Response("Not found", { status: 404, headers });
  const [type, value, binary] = asset;
  headers.set("Content-Type", type);
  if (home && cookie) headers.set("Set-Cookie", cookie);
  if (path === "/sw.js") {
    headers.set("Service-Worker-Allowed", "/");
    headers.set("Content-Security-Policy", "default-src 'self'; script-src 'self'");
  }
  if (request.method === "HEAD") return new Response(null, { headers });
  if (!binary) return new Response(value, { headers });
  const bytes = Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
  if (path === "/market.json")
    return new Response(new Response(bytes).body!.pipeThrough(new DecompressionStream("gzip")), {
      headers,
    });
  return new Response(bytes, { headers });
}

export default {
  async fetch(request: Request, env: Environment, ctx: Context) {
    try {
      return await serve(request, env, ctx);
    } catch {
      return Response.json(
        { state: "unavailable" },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }
  },
};
