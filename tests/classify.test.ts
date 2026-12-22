import { strict as assert } from "node:assert";
import { test } from "node:test";
import { makeClassifier } from "../lib/classify";
import type { Market } from "../lib/types";

function market(days = 21): Market {
  return {
    start: "2025-01-01",
    end: new Date(Date.UTC(2025, 0, days)).toISOString().slice(0, 10),
    stations: Array.from({ length: 20 }, (_, i) => ({
      id: String(i),
      name: "Station " + i,
      brand: "Test",
      address: "",
      suburb: "",
      postcode: "",
      lat: -27.5,
      lng: 153 + i / 1000,
      prices: { E10: Array(days).fill(160.9), U91: Array(days).fill(170.9) },
    })),
  };
}

function label(data: Market, role = "Follower") {
  return makeClassifier(data, "E10")("0", 20, role);
}

test("a flat price near the market high needs another site at least 10¢ dearer", () => {
  const data = market();
  const remote = data.stations[19].prices.E10;
  remote[20] = 170.8;
  assert.equal(label(data).kind, "Watch");
  assert.ok(label(data).reason);
  remote[20] = 170.9;
  assert.equal(label(data).kind, "Fill up");
  assert.equal(makeClassifier(data, "U91")("0", 20, "Follower").kind, "Watch");
  remote[20] = null;
  data.stations[0].prices.E10[13] = 160.8;
  assert.equal(label(data).kind, "Fill up");
  data.stations[0].prices.E10[13] = null;
  assert.equal(label(data).kind, "Fill up");
});

test("exhaustion counts broad rises, recent reversals and complete four-close rises separately", () => {
  const data = market();
  const prices = data.stations.map((s) => s.prices.E10);
  for (let i = 10; i < 20; i++) prices[i].fill(170.9, i < 17 ? 10 : 20);
  prices[9][19] = 170.9;
  // Half are already up. One decline offsets three new rises at the boundary.
  assert.equal(label(data).kind, "Watch");
  prices[9][19] = 170.8;
  assert.equal(label(data).kind, "Fill up");
  prices[9][19] = 170.9;
  prices[10].fill(170.9, 7);
  assert.equal(label(data).kind, "Fill up");
  prices[10][7] = 160.9;
  prices[10][8] = null;
  assert.equal(label(data).kind, "Watch");
  // The gap changes the breadth denominator from 20 to 19, but the
  // short high still includes the known price on day 19.
  prices[9][18] = null;
  assert.equal(label(data).kind, "Fill up");
  prices[17][18] = null;
  assert.equal(label(data).kind, "Watch");
});

test("the 21-day discount needs all closes and uses the daily interpolated lower quartile", () => {
  const data = market();
  const prices = data.stations.map((s) => s.prices.E10);
  prices[0].fill(154.9, 10);
  for (let i = 1; i < 19; i++) prices[i].fill(i <= 4 ? 160.6 : 161);
  prices[19].fill(170.9);
  // The 25th percentile is 160.9 on each of the 11 low days.
  assert.equal(label(data).kind, "Watch");
  prices[0][10] = 155;
  assert.equal(label(data).kind, "Fill up");
  prices[0][10] = 154.9;
  prices[0][0] = null;
  assert.equal(label(data).kind, "Fill up");
});

test("an unclassified station needs local cuts and a falling market for the early warning", () => {
  const data = market();
  const prices = data.stations.map((s) => s.prices.E10);
  prices.forEach((p) => (p[13] = 163.9));
  prices[1][19] = prices[10][19] = 161;
  prices[19][20] = 170.9;
  assert.equal(label(data, "Unclassified").kind, "Watch");
  assert.equal(label(data, "Follower").kind, "Fill up");
  prices[10][19] = 160.9;
  prices[11][19] = 161;
  assert.equal(label(data, "Unclassified").kind, "Fill up");
  prices[2][20] = null; // Station 11 replaces the missing neighbour.
  assert.equal(label(data, "Unclassified").kind, "Watch");
  prices[2][20] = 160.9;
  prices[10][19] = 161;
  prices[18][20] = 170.9; // Exactly 10% of the market has risen.
  assert.equal(label(data, "Unclassified").kind, "Fill up");
});

test("strong nearby rises override a caution only with three movers and a 10¢ median gap", () => {
  const data = market();
  const prices = data.stations.map((s) => s.prices.E10);
  prices[0].fill(154.9);
  for (let i = 1; i <= 6; i++) prices[i][20] = 164.9;
  for (let i = 1; i <= 3; i++) prices[i][19] = 154.9;
  assert.equal(label(data).kind, "Fill up");
  prices[3][18] = null;
  assert.equal(label(data).kind, "Watch");
  prices[3][18] = 160.9;
  prices[6][20] = 164.8;
  assert.equal(label(data).kind, "Watch");
});

test("rewinding after a future spike gives the same label as a truncated archive", () => {
  const data = market(40);
  data.stations.slice(3).forEach((s) => s.prices.E10.fill(205.9, 21));
  const classify = makeClassifier(data, "E10");
  classify("0", 39, "Follower");
  assert.deepEqual(classify("0", 20, "Follower"), label(market()));
});
