import assert from "node:assert/strict";
import { test } from "node:test";
import type { Board, MapSite } from "../lib/board";
import { initialPreferences } from "../lib/demo-preferences";
import { bestStops, compareStop, defaultTrip, loadTrip, travelCost } from "../lib/stop-comparison";

const date = "2026-12-23";
const prefs = { ...initialPreferences, primary: "1", litres: 40, minimum: 2 };
function site(id: string, tenths: number | null, brand = "Shell", km = 1): MapSite {
  return { id, name: brand + " " + id, brand, lat: -27.5 + km / 111, lng: 153, km,
    address: "", postcode: "", suburb: "", tenths, reportedAt: 123 };
}
const base = site("1", 1900, "Shell", 0);
function board(sites: MapSite[], selected = base): Board {
  return {
    state: "ready", source: "qld", grade: prefs.grade, checkedAt: 123, validForMs: 60000,
    selected, area: null, matches: sites.length, rows: sites, sites, notice: "",
  };
}
const cheap = site("2", 1800);
const other = site("3", 1820, "Caltex");
const trip = { ...defaultTrip, consumption: 8, detours: { "1:2": { extraKm: 10, extraMinutes: 11 } } };

test("uses a single eligible offer for each stop and keeps pump and travel amounts separate", () => {
  const ranked = bestStops(board([base, cheap, other]), { ...prefs, enabled: ["racq"] }, date, trip);
  assert.deepEqual(ranked.map(s => s.site.id), ["3", "2", "1"]);
  assert.equal(ranked[0].best, true);
  assert.equal(ranked[0].price, 178);
  assert.equal(ranked[0].discount, 4);
  assert.equal(ranked[0].total, 71.2);
  assert.equal(ranked[0].saving, 4.8);
  assert.equal(ranked[0].extraKm, null);
  assert.equal(travelCost(ranked[0], trip), null);
  assert.equal(ranked[1].total, 72);
  assert.equal(travelCost(ranked[1], trip), 1.44);
  assert.equal(ranked[1].saving, 2.56);
  assert.equal(other.tenths, 1820);
});

test("respects explicit saving and time limits, including zero and unknown minutes", () => {
  const b = board([base, cheap, other]);
  assert.equal(bestStops(b, prefs, date, { ...trip, minimum: 4 })[0].site.id, "1");
  assert.equal(bestStops(b, prefs, date, { ...trip, maxMinutes: 0 })[0].site.id, "1");
  assert.equal(bestStops(b, prefs, date, { ...trip, maxMinutes: 11 })[0].site.id, "2");
  assert.equal(bestStops(b, prefs, date, { ...trip, maxMinutes: 11, consumption: null })[0].site.id, "1");
  const zero = { ...defaultTrip, maxMinutes: 0, detours: { "1:2": { extraKm: 0, extraMinutes: 0 } } };
  assert.equal(bestStops(b, prefs, date, zero)[0].site.id, "2");
});

test("limits Today to three priced stops, includes the baseline and skips distant or unavailable grades", () => {
  const far = site("7", 1500, "BP", 12);
  const b = board([base, cheap, other, site("4", 1720), site("5", null), site("6", 1670), far]);
  const ranked = bestStops(b, prefs, date, defaultTrip);
  assert.deepEqual(ranked.map(s => s.site.id), ["6", "4", "1"]);
  assert.equal(ranked.filter(s => s.best).length, 1);
  assert.equal(ranked[2].saving, 0);
  const configured = { ...trip, detours: { "1:7": { extraKm: 1, extraMinutes: 4 } } };
  assert.equal(bestStops(b, prefs, date, configured)[0].site.id, "7");
  assert.deepEqual(bestStops({ ...b, selected: null }, prefs, date, defaultTrip), []);
  assert.deepEqual(bestStops({ ...b, grade: "P98" }, prefs, date, defaultTrip), []);
});

test("detour inputs never carry over to another baseline or use straight-line kilometres", () => {
  assert.equal(compareStop(cheap, other, prefs, date, trip)?.extraKm, null);
  assert.equal(compareStop(cheap, base, prefs, date, defaultTrip)?.saving, 4);
  assert.equal(compareStop(cheap, site("1", null), prefs, date, trip)?.saving, null);
  assert.equal(compareStop(site("2", null), base, prefs, date, trip), null);
  assert.equal(compareStop(base, cheap, prefs, date, trip)?.saving, -4);
});

test("loads only valid, independent follows, limits and detour amounts from storage", () => {
  assert.deepEqual(loadTrip(null), defaultTrip);
  assert.deepEqual(loadTrip("{broken"), defaultTrip);
  assert.deepEqual(loadTrip(JSON.stringify(trip)), trip);
  assert.deepEqual(loadTrip(JSON.stringify({
    following: ["1", "1", "two", 2, "3"], maxMinutes: -1, minimum: 0, consumption: "7",
    detours: { "1:2": { extraKm: 0, extraMinutes: -2 }, "3:4": null, "junk": { extraKm: 3 } },
  })), {
    ...defaultTrip, following: ["1", "3"], minimum: 0,
    detours: { "1:2": { extraKm: 0, extraMinutes: null } },
  });
});
