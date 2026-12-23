// Exercise the packaged module in process, without listening on a port or
// making any external requests. Browser API tests use the separate test suite.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import worker from "../dist/server/index.js";

const origin = "https://example.test";
const get = path => worker.fetch(new Request(origin+path), {}, {});
const home = await get("/");
const html = await home.text();
assert.equal(home.status, 200);
assert.equal(home.headers.get("referrer-policy"), "strict-origin");
assert.match(html, /client\.js/);
assert.match(home.headers.get("set-cookie"), /fuel_demo=/);
for (const path of ["/prices","/prices?tab=cycle","/prices?tab=stations","/replay","/client.js","/client.css","/manifest.webmanifest","/sw.js","/inter.woff2","/manrope.woff2","/icon.svg","/icon-192.png","/icon-512.png"]) {
  const r = await get(path);
  assert.equal(r.status,200,path);
  assert.ok((await r.arrayBuffer()).byteLength>100,path);
}
for (const name of readdirSync("public/brands").filter(file => /\.(svg|png)$/.test(file))) {
  const path = "/brands/" + name;
  const logo = await get(path);
  assert.equal(logo.status, 200, path);
  assert.equal(logo.headers.get("content-type"), name.endsWith(".svg") ? "image/svg+xml" : "image/png");
  assert.deepEqual(Buffer.from(await logo.arrayBuffer()), readFileSync("public" + path));
}
const dash = await (await get("/api/prices?dashboard=1")).json();
assert.ok(dash.sites.length > 150);
assert.equal(dash.history.market.length, 80);
assert.equal(dash.history.station.at(-1), dash.selected.tenths);
const script = await (await get("/client.js")).text();
const chunks = [...script.matchAll(/import\("\.\/([^"]+\.js)"\)/g)];
assert.ok(chunks.length, "MapLibre should load only on demand");
for(const [, chunk] of chunks) assert.equal((await get("/" + chunk)).status, 200);
const demo = await (await get("/api/prices")).json();
assert.equal(demo.source,"demo");
assert.equal(demo.timing.current.action,"Fill up");
assert.equal(demo.selected.name,"Freedom Fuels Mt Gravatt");
const liberty = await (await get("/api/prices?grade=E10&q=Liberty+Oil+Annerley")).json();
assert.equal(liberty.source,"demo");
assert.equal(liberty.matches,1);
assert.equal(liberty.rows[0].id,"61477691");
assert.equal(liberty.rows[0].name,"Liberty Annerley");
assert.equal((await (await get("/api/prices?station=61401150")).json()).timing.current.action, "Watch");
const replay = await (await get("/market.json")).json();
assert.equal(replay.stations.length,228);
assert.equal((await get("/api/prices?grade=other")).status,400);
assert.equal((await get("/api/push")).status,503);
console.log("Verified hosted demo routes, assets, opening forecasts, archive and missing secret guard.");
