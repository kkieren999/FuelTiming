import { strict as assert } from "node:assert";
import { test } from "node:test";
import {
  alternative,
  fillQuote,
  initialPreferences,
  loadPreferences,
} from "../lib/demo-preferences";
import type { MapSite } from "../lib/board";
import { fuels } from "../lib/fuels";

const station: MapSite = {
  id: "21",
  name: "Caltex",
  brand: "Caltex",
  address: "Test",
  km: 1,
  tenths: 1719,
  reportedAt: 123,
  lat: -27.5,
  lng: 153.03,
  suburb: "Annerley",
  postcode: "4103",
};
const today = "2026-12-23";
test("all Queensland fuels persist independently of the historical replay", () => {
  for (const grade of fuels) {
    const p = loadPreferences(JSON.stringify({ ...initialPreferences, grade }));
    assert.equal(p.grade, grade);
  }
  const lock = { grade: "PremiumDiesel", price: 173.9, start: today };
  assert.deepEqual(loadPreferences(JSON.stringify({ ...initialPreferences, lock })).lock, lock);
});

test("a dashboard favourite survives reload, replacement and deliberate removal", () => {
  assert.equal(loadPreferences(null).primary, initialPreferences.primary);
  const saved = loadPreferences(JSON.stringify({ ...initialPreferences, primary: "21" }));
  assert.equal(saved.primary, "21");
  const replacement = loadPreferences(JSON.stringify({ ...saved, primary: "42" }));
  assert.equal(replacement.primary, "42");
  const cleared = loadPreferences(JSON.stringify({ ...replacement, primary: null }));
  assert.equal(cleared.primary, null);
  assert.equal(loadPreferences(JSON.stringify({ ...cleared, grade: "U91" })).primary, null);
});

test("demo preferences validate inputs and never restore a map key", () => {
  assert.deepEqual(loadPreferences("{"), initialPreferences);
  const prefs = loadPreferences(
    JSON.stringify({
      ...initialPreferences,
      geoKey: "discard",
      litres: 1000,
      primary: "invalid",
      grade: "U98",
      enabled: ["racq", "bad"],
      favourites: ["21", "21", "abc", null],
      home: "Annerley",
    }),
  );
  assert.deepEqual(prefs, {
    ...initialPreferences,
    enabled: ["racq"],
    home: "Annerley",
  });
});
test("wallet uses pump price, active grade and volume, with stock gaps preserved", () => {
  const prefs = { ...initialPreferences, enabled: ["racq"] };
  assert.equal(fillQuote(station, prefs, today)?.total, 75.56);
  assert.equal(fillQuote({ ...station, tenths: null }, prefs, today), null);
  const lock = { ...prefs, lock: { price: 160, grade: "E10" as const, start: today } };
  const seven = { ...station, brand: "7-Eleven", name: "7-Eleven" };
  assert.equal(fillQuote(seven, lock, today)?.price, 160);
  assert.equal(fillQuote(seven, { ...lock, grade: "U91" }, today)?.price, 171.9);
});
test("flag discounted alternatives within 5 km meeting the per-fill savings threshold", () => {
  const prefs = { ...initialPreferences, enabled: ["racq"] };
  assert.equal(alternative([station], "12", prefs, today, 77.55), null);
  assert.equal(alternative([station], "12", prefs, today, 77.56)?.saving, 2);
  assert.equal(alternative([station], "21", prefs, today, 80), null);
  assert.ok(alternative([{ ...station, km: 5 }], "12", prefs, today, 80));
  for (const km of [5.01, null]) {
    assert.equal(alternative([{ ...station, km }], "12", prefs, today, 80), null);
  }
});

test("forecast period defaults to three days and round-trips only valid day choices", () => {
  assert.equal(loadPreferences(null).forecastDays, 3);
  assert.equal(loadPreferences(JSON.stringify({ grade: "E10" })).forecastDays, 3);
  for (const forecastDays of [1, 2, 3, 4, 5]) {
    const saved = loadPreferences(JSON.stringify({ ...initialPreferences, forecastDays }));
    assert.equal(saved.forecastDays, forecastDays);
    assert.equal(loadPreferences(JSON.stringify({ ...saved, grade: "U91", primary: null })).forecastDays, forecastDays);
  }
  for (const forecastDays of [0, 6, 2.5, "3", null, false, {}, []]) {
    assert.equal(loadPreferences(JSON.stringify({ ...initialPreferences, forecastDays })).forecastDays, 3);
  }
});
