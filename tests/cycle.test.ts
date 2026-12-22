import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { analyse } from "../lib/forecast";
import type { Market } from "../lib/types";
import { cyclePrice, DEMO_DAY } from "../server/cycle";

const freedom = "61401545";

function simulated(through: number): Market {
  // Use the demo feed's station and grade coverage, replacing all observed prices.
  const { stations }: Market = JSON.parse(
    gunzipSync(readFileSync("data/brisbane.json.gz")).toString("utf8"),
  );
  for (const site of stations) {
    for (const grade of ["E10", "U91"] as const) {
      const sold = site.prices[grade].some((price) => price != null);
      site.prices[grade] = Array.from({ length: through + 1 }, (_, day) => {
        const price = sold ? cyclePrice(site.id, grade, day) : null;
        return price === null ? null : price / 10;
      });
    }
  }
  return {
    start: "2025-01-01",
    end: new Date(Date.UTC(2025, 0, 1 + through)).toISOString().slice(0, 10),
    stations,
  };
}

test("synthetic quotes are deterministic, include restocks and change through the demo", () => {
  const days = Array.from({ length: 365 }, (_, day) => day);
  const prices = days.map((d) => cyclePrice(freedom, "E10", d));
  assert.deepEqual(
    days
      .slice()
      .reverse()
      .map((d) => cyclePrice(freedom, "E10", d))
      .reverse(),
    prices,
  );
  assert.ok(prices.every((p) => p === null || (Number.isInteger(p) && p >= 500 && p <= 5000)));
  assert.ok(prices.some((p, d) => p === null && prices[d + 1] != null));
  const opening = prices.slice(DEMO_DAY, DEMO_DAY + 6);
  assert.ok(!opening.includes(null));
  assert.equal(new Set(opening).size, opening.length);
});

test("both grades generate actionable signals and mixed seven-day outcomes from prices alone", () => {
  const initial = simulated(DEMO_DAY);
  const later = simulated(DEMO_DAY + 7);
  for (const grade of ["E10", "U91"] as const) {
    const engine = analyse(initial, grade);
    const current = engine.forecast(freedom, DEMO_DAY);
    assert.equal(current?.alert?.kind, "Fill up");
    assert.ok(
      initial.stations.some(({ id }) => engine.forecast(id, DEMO_DAY)?.alert?.kind === "Watch"),
    );

    const { fill, watch } = engine.sampleAlerts(DEMO_DAY);
    for (const tier of [fill, watch]) {
      assert.ok(tier.hits > 0);
      assert.ok(tier.misses > 0);
    }

    // Advancing the clock resolves a seven-day outcome without changing the signal.
    const advanced = analyse(later, grade);
    assert.deepEqual(advanced.forecast(freedom, DEMO_DAY), current);
    assert.equal(advanced.alerts(freedom, DEMO_DAY + 6, DEMO_DAY).entries.length, 0);
    const [resolved] = advanced.alerts(freedom, DEMO_DAY + 7, DEMO_DAY).entries;
    assert.equal(resolved.day, DEMO_DAY);
    assert.ok(resolved.hit);
  }
});
