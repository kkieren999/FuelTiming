import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { strict as assert } from "node:assert";

const market = JSON.parse(readFileSync(".data/market.json", "utf8"));
const length = 1 + (Date.parse(market.end) - Date.parse(market.start)) / 86400000;
assert(length > 0 && Number.isInteger(length));
const ids = new Set();
for (const station of market.stations) {
  assert(station.id && !ids.has(station.id));
  ids.add(station.id);
  for (const grade of ["E10", "U91"]) {
    const series = station.prices[grade];
    assert.equal(series.length, length);
    assert(series.every((p) => p === null || (Number.isFinite(p) && p > 0 && p < 999)));
  }
}
assert(ids.size > 0);
mkdirSync("data", { recursive: true });
writeFileSync("data/brisbane.json.gz", gzipSync(JSON.stringify(market), { level: 9 }));
console.log("Packed %d stations × %d days (%s to %s)", ids.size, length, market.start, market.end);
