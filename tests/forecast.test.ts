import { strict as assert } from "node:assert";
import { test } from "node:test";
import { analyse } from "../lib/forecast";
import type { Market } from "../lib/types";

function date(day: number) {
  return new Date(Date.UTC(2025, 0, 1 + day)).toISOString().slice(0, 10);
}

function market(days = 110, sites = 20): Market {
  return {
    start: date(0),
    end: date(days - 1),
    stations: Array.from({ length: sites }, (_, i) => ({
      id: String(i),
      name: "Station " + i,
      brand: "Test",
      suburb: "Example",
      address: "",
      postcode: "",
      lat: 0,
      lng: 0,
      prices: { E10: Array(days).fill(154.9), U91: Array(days).fill(156.9) },
    })),
  };
}

function cycles(days = 200) {
  const data = market(days);
  data.stations.forEach(({ prices }, i) => {
    // First three movers, then five followers, nine late movers, three holdouts.
    if (i >= 17) return;
    const lag = i < 3 ? 0 : i < 8 ? 2 : 4;
    for (let wave = 10; wave < days; wave += 28) {
      prices.E10.fill(189.9, wave + lag, wave + 9);
    }
  });
  return data;
}

test("no future price or role leakage, even after rewinding from the end", () => {
  const complete = analyse(cycles(), "E10");
  complete.backtest("6", 199);
  for (const day of [0, 7, 10, 12, 24, 25, 40, 52, 53, 65, 66, 69, 122, 152, 196]) {
    const prefix = analyse(cycles(day + 1), "E10");
    assert.deepEqual(complete.market.slice(0, day + 1), prefix.market);
    for (const id of ["0", "6", "15", "19"]) {
      assert.deepEqual(complete.forecast(id, day), prefix.forecast(id, day));
      assert.deepEqual(complete.backtest(id, day), prefix.backtest(id, day));
    }
  }
});

test("prior wave participation identifies early movers, followers and holdouts", () => {
  const engine = analyse(cycles(), "E10");
  assert.equal(engine.forecast("6", 10)?.role, "Unclassified");
  assert.equal(engine.forecast("6", 10)?.action, "Buy");
  assert.equal(engine.forecast("6", 10)?.risk, null);
  assert.equal(engine.forecast("6", 66)?.action, "Monitor");
  assert.equal(engine.forecast("6", 66)?.role, "Follower");
  assert.deepEqual(engine.forecast("6", 66)?.leaderIds, ["0", "1", "2"]);
  assert.equal(engine.forecast("0", 66)?.role, "Early mover");
  assert.equal(engine.forecast("10", 66)?.role, "Late mover");
  assert.equal(engine.forecast("19", 66)?.role, "Infrequent");
  assert.equal(engine.forecast("19", 69)?.action, "Monitor");
  assert.equal(engine.forecast("6", 77)?.action, "Wait");
  assert.equal(engine.forecast("6", 77)?.phase, "Falling");
  assert.equal(analyse(cycles(), "U91").forecast("6", 66)?.phase, "Steady");
});

test("empirical frequencies require eight matured comparable rows", () => {
  const engine = analyse(cycles(), "E10");
  assert.equal(engine.forecast("6", 94)?.samples, 6);
  assert.equal(engine.forecast("6", 94)?.risk, null);
  assert.equal(engine.forecast("6", 122)?.samples, 8);
  // Before each previous jump, four of eight rows had one day of warning.
  assert.deepEqual(engine.forecast("6", 122)?.risk, [0.5, 1, 1]);
});

test("three-day outcomes are withheld until known, exact threshold counts", () => {
  const data = market(14);
  data.stations.slice(0, 3).forEach((s) => s.prices.E10.fill(164.9, 10));
  const target = data.stations[3].prices.E10;
  target[11] = 164.8;
  target[12] = 164.9;
  target[13] = 150.9;
  const engine = analyse(data, "E10");
  assert.equal(engine.backtest("3", 12).model.alerts, 0);
  const { model, baseline } = engine.backtest("3", 13);
  assert.equal(model.alerts, 1);
  assert.equal(model.hits, 1);
  assert.equal(model.events, 1);
  assert.equal(model.missed, 0);
  assert.equal(model.leadDays, 2);
  assert.equal(model.savingsCpl, -4);
  assert.deepEqual(model, baseline);
});

test("alert cooldown and signed wait comparisons include false alarms", () => {
  const data = market(17);
  data.stations.slice(0, 3).forEach((s) => s.prices.E10.fill(180.9, 10));
  data.stations.slice(3, 6).forEach((s) => s.prices.E10.fill(180.9, 12));
  data.stations[6].prices.E10.fill(149.9, 13);
  const { model } = analyse(data, "E10").backtest("6", 16);
  assert.deepEqual(
    model.entries.map((e) => e.day),
    [10, 13],
  );
  assert.equal(model.falseAlerts, 2);
  assert.equal(model.savingsCpl, -2.5);
  assert.equal(model.precision, 0);
  assert.equal(model.recall, null);
});

test("data gaps and low coverage cannot produce spurious hits or alerts", () => {
  const data = cycles();
  data.stations[6].prices.E10[11] = null;
  const engine = analyse(data, "E10");
  assert.equal(engine.forecast("6", 11), null);
  assert.equal(engine.forecast("6", 12)?.action, "Monitor");
  assert.equal(engine.backtest("6", 13).model.alerts, 0);
  assert.equal(engine.forecast("missing", 10), null);
  assert.equal(engine.forecast("6", 500), null);
  assert.equal(engine.backtest("missing", 15).model.savingsCpl, null);
  const sparse = market(20, 6);
  sparse.stations.slice(0, 3).forEach((s) => s.prices.E10.fill(194.9, 10));
  const thin = analyse(sparse, "E10");
  assert.equal(thin.forecast("4", 10)?.phase, "Unknown");
  assert.equal(thin.backtest("4", 19).model.days, 0);
});

test("scoring a later interval preserves earlier training and cooldown", () => {
  const engine = analyse(cycles(), "E10");
  const full = engine.backtest("6", 199);
  const later = engine.backtest("6", 199, 39);
  assert.deepEqual(
    later.model.entries,
    full.model.entries.filter((e) => e.day >= 39),
  );
  assert.deepEqual(
    later.baseline.entries,
    full.baseline.entries.filter((e) => e.day >= 39),
  );
  assert.equal(later.model.hits + later.model.missed, later.model.events);
  assert.equal(later.model.events, later.baseline.events);
});
