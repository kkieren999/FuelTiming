import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import {
  byDistance,
  byPrice,
  compareStations,
  cost,
  dateAt,
  defaults,
  indexOfDate,
  restore,
  toggle,
} from "../lib/replay";
import type { Market } from "../lib/types";

const data = readFileSync("data/brisbane.json.gz");
const market: Market = JSON.parse(gunzipSync(data).toString("utf8"));
const freedom = market.stations.find((s) => s.id === "61401545")!;

test("the packaged Brisbane archive has a complete daily axis for both grades", () => {
  assert.equal(market.start, "2025-01-01");
  assert.equal(market.end, "2026-11-30");
  assert.equal(indexOfDate(market.start, market.end), 698);
  assert.equal(dateAt(market.start, 365), "2026-01-01");
  assert.equal(market.stations.length, 228);
  assert.equal(new Set(market.stations.map((s) => s.id)).size, 228);
  for (const site of market.stations) {
    for (const grade of ["E10", "U91"] as const) {
      const prices = site.prices[grade];
      assert.equal(prices.length, 699);
      assert.ok(prices.every((p) => p === null || (Number.isFinite(p) && p >= 90 && p <= 350)));
    }
  }
});

test("Freedom Mt Gravatt replay shows a real E10 price rise and no quotes before coverage", () => {
  const settings = defaults(market);
  assert.equal(settings.station, freedom.id);
  assert.equal(freedom.name, "Freedom Fuels Mt Gravatt");
  const rows = (date: string) => compareStations(market, { ...settings, date }, freedom);
  const here = (date: string) => rows(date).sort(byDistance)[0];
  assert.equal(here(market.start).station.id, freedom.id);
  assert.equal(here(market.start).pump, null);
  assert.equal(here(market.start).deal, null);
  assert.equal(here("2025-06-30").pump, 167.9);
  assert.equal(here("2025-07-01").pump, 197.9);
  assert.equal(here(market.end).pump, 197.5);
  const cheapest = rows(market.end).sort(byPrice);
  assert.ok(cheapest[0].deal);
  assert.equal(cheapest.at(-1)?.deal, null);
});

test("restored vehicle and membership preferences change the quote without altering pump prices", () => {
  const base = defaults(market);
  const prefs = {
    ...base,
    vehicles: [...base.vehicles, { name: "Van", capacity: 70, litres: 50, grade: "U91" }],
    active: 1,
    enabled: toggle(base.enabled, "freedom"),
    lock: { grade: "E10", price: 150, start: "2026-11-29" },
  };
  const settings = restore(market, JSON.stringify(prefs));
  assert.deepEqual(settings, prefs);
  const row = compareStations(market, settings, freedom).find((r) => r.station.id === freedom.id)!;
  assert.equal(row.pump, 199.5);
  assert.equal(row.deal?.price, 191.5);
  assert.equal(cost(row.deal!.price, settings.vehicles[settings.active].litres), 95.75);
  assert.equal(freedom.prices.U91.at(-1), 199.5);
  assert.deepEqual(toggle(settings.enabled, "freedom"), base.enabled);
});

test("invalid stored settings recover and obsolete station and offer IDs are dropped", () => {
  const base = defaults(market);
  for (const raw of [null, "{", JSON.stringify({ ...base, active: 99 })]) {
    assert.deepEqual(restore(market, raw), base);
  }
  const old = {
    ...base,
    station: "removed",
    favourite: [freedom.id, "removed"],
    enabled: ["linkt", "expired"],
    date: "2026-02-30",
  };
  assert.deepEqual(restore(market, JSON.stringify(old)), { ...base, enabled: ["linkt"] });
});
