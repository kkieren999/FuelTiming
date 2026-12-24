// Export actual decision-day warnings, not just warnings with future outcomes.
// The phase 1 archive and frozen TypeScript engine are the common comparator.
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { analyse } from "../../lib/forecast";
import type { Grade, Market } from "../../lib/types";
const input = process.argv[2] ?? ".data/phase1/prepared/brisbane-research.json.gz";
const output = process.argv[3] ?? ".data/phase2/schedule.json";
const market: Market = JSON.parse(gunzipSync(readFileSync(input)).toString());
const rows: { grade: Grade; site: string; day: number; tier: string }[] = [];
for (const grade of ["E10", "U91"] as Grade[]) {
  const engine = analyse(market, grade);
  const last = (Date.parse(market.end) - Date.parse(market.start)) / 86400000;
  engine.forEachForecast(0, last, (site, day, outlook) => {
    if (outlook.alert) rows.push({ grade, site, day, tier: outlook.alert.kind });
  });
}
writeFileSync(output, JSON.stringify({ start: market.start, end: market.end, rows }));
console.log("Actual scheduled alerts:", rows.length);
