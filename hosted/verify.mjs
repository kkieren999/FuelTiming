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
for (const path of ["/prices","/prices?tab=cycle","/prices?tab=stations","/replay","/validation","/client.js","/client.css","/manifest.webmanifest","/sw.js","/inter.woff2","/manrope.woff2","/icon.svg","/icon-192.png","/icon-512.png"]) {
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
assert.equal(dash.sites.length, 1016);
const catalogue = JSON.parse(readFileSync("data/queensland.json", "utf8"));
const fuels = new Set(catalogue.flatMap(s => s.fuels));
assert.equal(fuels.size, 9);
for (const grade of fuels) {
  const sellers = catalogue.filter(s => s.fuels.includes(grade));
  const station = sellers.find(s => s.lat > -26).id;
  const response = await get("/api/prices?" + new URLSearchParams({dashboard:"1", station, grade}));
  const board = await response.json();
  assert.equal(board.grade, grade);
  assert.equal(board.selected.id, station);
  assert.equal(board.history.station.at(-1), board.selected.tenths);
  assert.equal(board.timing, undefined);
  assert.equal(board.phase6, undefined);
  assert.deepEqual(board.sites.map(s => s.id), sellers.map(s => s.id));
}
assert.equal(dash.history.market.length, 80);
assert.equal(dash.history.station.at(-1), dash.selected.tenths);
assert.equal(dash.phase6.model,"phase6-short-frozen-2026-11-30");
assert.equal(dash.phase6.stationId,dash.selected.id);
assert.equal(dash.phase6.tenths,dash.selected.tenths);
assert.equal(dash.phase6.day,dash.timing.day);
assert.equal(dash.phase6.waitCostCpl.length,5);
assert.ok(dash.phase6.riseProbability.every((v,i,a)=>v>=0&&v<=1&&(!i||v>=a[i-1])));
const selectedLiberty = await (await get("/api/prices?dashboard=1&station=61477691&grade=E10")).json();
assert.equal(selectedLiberty.phase6.stationId,"61477691");
assert.equal(selectedLiberty.phase6.tenths,selectedLiberty.selected.tenths);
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
const vehicleStatus=await get("/api/vehicle");
assert.equal(vehicleStatus.status,200);
assert.deepEqual(await vehicleStatus.json(),{available:false});
const missingVehicleKey=await worker.fetch(new Request(origin+"/api/vehicle",{method:"POST",headers:{origin,"Content-Type":"application/json"},body:JSON.stringify({plate:"TEST123",state:"QLD"})}),{},{});
assert.equal(missingVehicleKey.status,503);
assert.deepEqual(await missingVehicleKey.json(),{error:"not_configured"});

const validation=await (await get("/api/validation/report")).json();
assert.equal(validation.model,"phase6-short-frozen-2026-11-30");
assert.equal(validation.scope.scenarios,105500);
assert.equal(validation.scope.stations,228);
const overall=validation.slices.find(s=>s.key==="all");
assert.ok(overall.metrics.fueltiming.price<overall.metrics.regular.price);
assert.equal(overall.metrics.weekday.n,7*overall.n);
assert.equal(overall.audit.deadlineViolations,0);
assert.ok(overall.metrics.hybrid.n===overall.n);
assert.equal((await get("/api/validation")).status,503);
console.log("Verified Phase 12 validation route, six-strategy replay and missing shadow database guard.");
const risk=await (await get("/api/validation/risk-report")).json();
assert.equal(risk.version,"phase13-risk-shadow-v1");
assert.equal(risk.promoted,false);
assert.equal(risk.protocol.stressPrefix,true);
assert.equal(risk.datasets[0].groups.all.baseline.n,validation.scope.scenarios);
assert.equal(risk.datasets[0].groups.all.baseline.costlyPct,overall.metrics.fueltiming.costly);
for(const d of risk.datasets)for(const p of Object.values(d.groups.all)){
  assert.equal(p.n,d.groups.all.baseline.n);
  assert.equal(p.violations,0);
  assert.equal(p.fillRetention,100);
}
console.log("Verified Phase 13 paired report, Phase 12 parity and no live promotion.");
const adaptive=await (await get("/api/validation/adaptive-report")).json();
assert.equal(adaptive.version,"phase14-adaptive-shadow-v1");
assert.equal(adaptive.promoted,false);
assert.equal(adaptive.protocol.causalPrefix,true);
assert.equal(adaptive.datasets[0].groups.all.baseline.n,validation.scope.scenarios);
for(const d of adaptive.datasets){
  const base=d.groups.all.baseline;
  for(const p of Object.values(d.groups.all)){
    assert.equal(p.n,base.n);
    assert.equal(p.violations,0);
    assert.equal(p.fillRetention,100);
    assert.ok(p.overrides>=0);
  }
  const prior=risk.datasets.find(v=>v.kind===d.kind);
  if(prior){
    assert.equal(base.waitAccuracy,prior.groups.all.baseline.waitAccuracy);
    assert.equal(d.groups.all.risk.costlyPct,prior.groups.all.combined.costlyPct);
    assert.equal(d.groups.all.risk.waitAccuracy,prior.groups.all.combined.waitAccuracy);
  }
}
console.log("Verified Phase 14 causal adaptive-cycle replay, paired Phase 13 parity and no live promotion.");
