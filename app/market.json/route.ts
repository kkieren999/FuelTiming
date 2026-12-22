import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { join } from "node:path";

// Serve the archived snapshot as ordinary JSON, pre-rendered once at build time.
export const dynamic = "force-static";
export function GET() {
  const snapshot = readFileSync(join(process.cwd(), "data/brisbane.json.gz"));
  return new Response(gunzipSync(snapshot).toString("utf8"), {
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}
