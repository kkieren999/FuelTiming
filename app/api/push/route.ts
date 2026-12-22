import { database, mode } from "../../../server/config";
import { preference, remove, save, stationName, testPush } from "../../../server/push-store";
import { publicKey, sender, subscription } from "../../../server/web-push";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function reply(data: object, status = 200) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, noarchive" },
  });
}

const disabled = () => reply({ error: "disabled" }, 404);
const unavailable = () => reply({ error: "unavailable" }, 503);
const invalid = () => reply({ error: "invalid" }, 400);

export function GET() {
  try {
    return mode() === "demo" ? reply({ publicKey: publicKey() }) : disabled();
  } catch {
    return unavailable();
  }
}

function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  if (!origin || (site && site !== "same-origin")) return false;
  try {
    const url = new URL(origin);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    return (
      origin === url.origin &&
      url.host === (request.headers.get("host") ?? new URL(request.url).host) &&
      (url.protocol === "https:" || (local && url.protocol === "http:"))
    );
  } catch {
    return false;
  }
}

// Bound streamed bodies as well as requests that declare a length.
async function readJson(request: Request) {
  if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  const bytes = Buffer.alloc(4096);
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(bytes.toString("utf8", 0, size));
      if (size + value.length > bytes.length) {
        await reader.cancel();
        return null;
      }
      bytes.set(value, size);
      size += value.length;
    }
  } catch {
    return null;
  }
}

// The caller must supply its full browser subscription, including the auth
// secret, on each operation. No device listing, raw URL or free-text sends.
export async function POST(request: Request) {
  try {
    if (mode() !== "demo") return disabled();
    if (!sameOrigin(request)) return reply({ error: "forbidden" }, 403);
    const body = await readJson(request);
    const sub = subscription(body?.subscription);
    if (!sub) return invalid();
    const file = database("demo");
    switch (body.action) {
      case "remove":
        remove(file, sub);
        return reply({ preference: null });
      case "test": {
        const result = await testPush(file, sub, sender());
        const status = { accepted: 200, missing: 404, limited: 429, failed: 502 }[result];
        return reply({ result }, status);
      }
      case "save": {
        const { station, grade, watch } = body.preference ?? {};
        if (
          typeof station !== "string" ||
          !/^\d{1,15}$/.test(station) ||
          (grade !== "E10" && grade !== "U91") ||
          typeof watch !== "boolean"
        )
          return invalid();
        if (!save(file, sub, { station, grade, watch }))
          return reply({ error: "unavailable" }, 409);
        break;
      }
      case "status":
        break;
      default:
        return invalid();
    }
    const pref = preference(file, sub);
    return reply({
      preference: pref && { ...pref, name: stationName(file, pref.station) ?? "Saved station" },
    });
  } catch {
    return unavailable();
  }
}
