import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { summariseAlerts } from "../lib/alerts";
import { analyse } from "../lib/forecast";
import type { Market } from "../lib/types";

const data: Market = JSON.parse(gunzipSync(readFileSync("data/brisbane.json.gz")).toString());
const freedom = "61401545"; // Freedom Fuels Mt Gravatt
const day = (date: string) => (Date.parse(date) - Date.parse(data.start)) / 86_400_000;
const end = day("2026-11-30");

// Independent Brisbane replay. Each pair is [alerts, hits]. The full period
// also includes calls from late December that only matured in January.
const expected = {
  E10: {
    full: [
      [3443, 2158],
      [2743, 2075],
      [700, 83],
    ],
    through2025: [
      [2156, 1333],
      [1714, 1286],
      [442, 47],
    ],
    in2026: [
      [1267, 806],
      [1009, 770],
      [258, 36],
    ],
    digest: "c0dd3bdf5f43f19ea76a5e74abd8cc50c1e200633684e6a67286d7f9e7184a23",
  },
  U91: {
    full: [
      [4227, 2592],
      [3405, 2503],
      [822, 89],
    ],
    through2025: [
      [2720, 1638],
      [2180, 1589],
      [540, 49],
    ],
    in2026: [
      [1475, 927],
      [1194, 887],
      [281, 40],
    ],
    digest: "25a06c679a7acc3703d1d7ca06a1c4175efb66381e002bf3f7cd7bb2337f84a4",
  },
} as const;

for (const grade of ["E10", "U91"] as const) {
  test(grade + " preserves scheduled alerts and reproduces both yearly scores", () => {
    const engine = analyse(data, grade);
    const entries = data.stations.flatMap(({ id, prices }) => {
      const series = prices[grade];
      const scored = engine.alerts(id, end).entries;
      const original = engine
        .backtest(id, end)
        .model.entries.filter(
          ({ day }) => day + 7 <= end && series.slice(day + 1, day + 8).every((p) => p != null),
        );
      assert.deepEqual(
        scored.map((e) => e.day),
        original.map((e) => e.day),
        id,
      );
      for (const e of scored) {
        assert.equal(e.stationId, id);
        assert.deepEqual(engine.forecast(id, e.day)?.alert, { kind: e.kind, reason: e.reason });
        const price = Math.round(series[e.day]! * 10);
        const future = series.slice(e.day + 1, e.day + 8).map((p) => Math.round(p! * 10) - price);
        const first = future.findIndex((change) => change >= 100);
        assert.equal(e.hit, first >= 0);
        assert.equal(e.leadDays, first < 0 ? null : first + 1);
        assert.equal(e.savingsCpl, future[6] / 10);
      }
      return scored;
    });
    const periods = {
      full: entries,
      through2025: data.stations.flatMap((s) => engine.alerts(s.id, day("2025-12-31")).entries),
      in2026: data.stations.flatMap((s) => engine.alerts(s.id, end, day("2026-01-01")).entries),
    };
    for (const period of ["full", "through2025", "in2026"] as const) {
      const result = summariseAlerts(periods[period]);
      const counts = [result.original, result.fill, result.watch];
      assert.deepEqual(
        counts.map((s) => [s.alerts, s.hits]),
        expected[grade][period],
        period,
      );
      for (const s of counts) assert.equal(s.precision, s.hits / s.alerts);
      assert.equal(result.retention, result.fill.hits / result.original.hits);
    }
    // Matching totals alone would miss a swap of tiers between stations or dates.
    const keys = entries.map((e) => [e.stationId, e.day, e.kind].join("/")).sort();
    assert.equal(
      createHash("sha256").update(keys.join("\n")).digest("hex"),
      expected[grade].digest,
    );
  });
}

test("Freedom alerts keep their original tier on rewind and only score after seven closes", () => {
  const engine = analyse(data, "E10");
  const full = engine.alerts(freedom, end);
  for (const [date, kind] of [
    ["2026-07-15", "Fill up"], // First hits exactly +10¢/L on day seven.
    ["2026-05-20", "Watch"],
    ["2025-01-30", "Watch"],
  ] as const) {
    const d = day(date);
    const prefix = analyse(
      {
        start: data.start,
        end: date,
        stations: data.stations.map((s) => ({
          ...s,
          prices: { E10: s.prices.E10.slice(0, d + 1), U91: s.prices.U91.slice(0, d + 1) },
        })),
      },
      "E10",
    );
    const alert = prefix.forecast(freedom, d)?.alert;
    assert.equal(alert?.kind, kind);
    if (kind === "Watch") assert.ok(alert.reason.trim());
    assert.deepEqual(engine.forecast(freedom, d)?.alert, alert);
    assert.deepEqual(engine.alerts(freedom, d), prefix.alerts(freedom, d));
    assert.deepEqual(
      engine.alerts(freedom, d).entries,
      full.entries.filter((e) => e.day + 7 <= d),
    );
    const pending = engine.alerts(freedom, d + 6, d);
    assert.equal(pending.original.alerts, 0);
    assert.equal(pending.original.precision, null);
    assert.equal(pending.retention, null);
    const scored = engine.alerts(freedom, d + 7, d);
    assert.equal(scored.original.alerts, 1);
    assert.equal(scored.entries[0].kind, kind);
    if (kind === "Watch") {
      assert.equal(scored.watch.precision, 0);
      assert.equal(scored.fill.precision, null);
      assert.equal(scored.retention, null);
    } else {
      assert.equal(scored.entries[0].leadDays, 7);
      assert.equal(scored.retention, 1);
    }
  }
});

test("an early hit followed by a gap stays in the three-day model only", () => {
  const d = day("2025-02-07");
  const incomplete = structuredClone(data);
  incomplete.stations.find((s) => s.id === freedom)!.prices.E10[d + 4] = null;
  const engine = analyse(incomplete, "E10");
  assert.equal(engine.forecast(freedom, d)?.alert?.kind, "Fill up");
  assert.equal(engine.backtest(freedom, d + 3, d).model.hits, 1);
  assert.deepEqual(engine.alerts(freedom, d + 7, d).entries, []);
});
