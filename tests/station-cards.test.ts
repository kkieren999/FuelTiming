import { strict as assert } from "node:assert";
import { existsSync } from "node:fs";
import { test } from "node:test";
import type { MapSite } from "../lib/board";
import { initialPreferences, fillQuote, loadPreferences } from "../lib/demo-preferences";
import {
  brandLogo,
  cardPrice,
  offerName,
  stationCards,
  stationInitials,
  stationTitle,
} from "../lib/station-cards";

const date = "2026-12-23";
const prefs = { ...initialPreferences, primary: "1", enabled: ["freedom", "racq", "linkt"] };
function site(id: string, brand: string, name: string, tenths: number | null): MapSite {
  return {
    id,
    brand,
    name,
    tenths,
    reportedAt: 123,
    km: 0,
    address: "Test",
    suburb: "Brisbane",
    postcode: "4000",
    lat: -27.5,
    lng: 153 + Number(id) * 0.01,
  };
}
const sample = [
  site("1", "Freedom Fuels", "Freedom Fuels Mt Gravatt", 1779),
  site("2", "7 Eleven", "7-Eleven Mansfield", 1769),
  site("3", "Caltex", "Caltex Mt Gravatt", 1759),
  site("4", "Liberty", "Liberty Annerley", 1725),
];

test("stations automatically rank by the single Wallet price without rewriting simulated pump data", () => {
  const rows = stationCards(sample, prefs, date);
  assert.deepEqual(rows.map(cardPrice), ["169.9¢", "170.9¢", "171.9¢", "172.5¢"]);
  assert.deepEqual(
    rows.map((s) => s.deal?.offer),
    ["Friends of Freedom", "Linkt Rewards", "RACQ", null],
  );
  for (const s of rows) assert.deepEqual(s.deal, fillQuote(s, prefs, date));
  assert.equal(rows[0].deal?.total, 76.46);
  assert.equal(rows[0].tenths, 1779);
  assert.deepEqual(stationCards(sample, initialPreferences, date).map(cardPrice), [
    "172.5¢",
    "175.9¢",
    "176.9¢",
    "177.9¢",
  ]);
  assert.deepEqual(stationTitle(rows[0]), { name: "Freedom Fuels", location: "Mt Gravatt" });
  assert.equal(offerName("Friends of Freedom"), "Freedom");
  assert.equal(offerName("Linkt Rewards"), "Linkt");
});

test("a better lock overtakes Linkt only while valid and for its own grade", () => {
  const lock = { price: 169.5, grade: "E10" as const, start: date };
  const withLock = { ...prefs, lock };
  const best = stationCards(sample, withLock, date)[0];
  assert.equal(best.id, "2");
  assert.equal(best.deal?.price, 169.5);
  assert.equal(best.deal?.discount, 7.4);
  assert.equal(best.deal?.offer, "7-Eleven Fuel Lock");
  assert.equal(
    stationCards(sample, withLock, "2026-12-30", "7 Eleven")[0].deal?.offer,
    "Linkt Rewards",
  );
  assert.equal(
    stationCards(sample, { ...withLock, grade: "U91" }, date, "7 Eleven")[0].deal?.offer,
    "Linkt Rewards",
  );
});

test("unavailable fuel stays last and carries no discount, including map display", () => {
  const off = site("5", "Caltex", "Caltex West", null);
  const none = { ...off, id: "6", reportedAt: null };
  const rows = stationCards([none, off, ...sample], prefs, date);
  assert.equal(rows.at(-1)?.deal, null);
  assert.deepEqual(rows.slice(-2).map(cardPrice), ["Out of stock", "No report"]);
});

test("search and distance stay anchored to the primary station when a different card is inspected", () => {
  const result = stationCards(sample, prefs, date, "Liberty Oil Annerley");
  assert.equal(result.length, 1);
  assert.ok(result[0].fromPrimary! > 2);
  assert.equal(
    result[0].fromPrimary,
    stationCards(
      sample.map((s) => ({ ...s, km: 55 })),
      prefs,
      date,
      "Liberty",
    )[0].fromPrimary,
  );
  assert.equal(stationCards(sample.slice(1), prefs, date, "Liberty")[0].fromPrimary, null);
  const previous = loadPreferences(JSON.stringify({ ...prefs, favourites: ["2", "3"] }));
  assert.deepEqual(previous, { ...prefs, enabled: ["freedom", "linkt", "racq"] });
});

test("changing the favourite updates card distances without changing discounted prices", () => {
  const saved = stationCards(sample, { ...prefs, primary: "4" }, date);
  const cleared = stationCards(sample, { ...prefs, primary: null }, date);
  assert.equal(saved.find((s) => s.id === "4")?.fromPrimary, 0);
  assert.ok(saved[0].fromPrimary! > 0);
  assert.ok(cleared.every((s) => s.fromPrimary === null));
  assert.deepEqual(saved.map(cardPrice), cleared.map(cardPrice));
  assert.equal(cleared[0].deal?.offer, "Friends of Freedom");
});

test("logos are local, including known aliases, and uncertain retailers have no logo", () => {
  for (const s of [
    ...sample,
    site("6", "Unknown", "EG Ampol Mount Ommaney", 1879),
    site("7", "Pacific Fuel Solutio", "Pacific Fuel Solutions Rocklea", 1789),
  ]) {
    const url = brandLogo(s);
    assert.ok(url && url.startsWith("/brands/") && existsSync("public" + url));
  }
  assert.equal(brandLogo({ name: "Unknown shop", brand: "Independent" }), null);
  assert.equal(brandLogo({ name: "Unrelated", brand: "../../test.png" }), null);
});

test("map and card initials use the business name without a trailing suburb", () => {
  assert.equal(stationInitials({ name: "Mega Fuels Rocklea", suburb: "ROCKLEA" }), "MF");
  assert.equal(stationInitials({ name: "Metco Coopers Plains", suburb: "Coopers Plains" }), "M");
  assert.equal(stationInitials({ name: "Quill Petroleum", suburb: "Hawthorne" }), "QP");
});
