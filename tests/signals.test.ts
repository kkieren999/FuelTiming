import { strict as assert } from "node:assert";
import { test } from "node:test";
import { analyse } from "../lib/forecast";
import type { Market } from "../lib/types";
import type { Site } from "../server/feed";
import type { Frame } from "../server/series";
import { derive, inBrisbane } from "../server/signals";

const sites: Site[] = Array.from({ length: 12 }, (_, i) => ({
  id: String(i),
  name: "Site " + i,
  brand: "Test",
  address: "",
  suburb: "",
  postcode: "",
  lat: -27.5,
  lng: 153 + i / 1000,
}));

// Two waves at other stations. Site 3 is still cheap and site 4 is near the top.
function tenths(i: number, day: number, grade: "E10" | "U91") {
  if (grade === "U91") return day >= 9 ? 1719 : 1809;
  if (i === 4) return 1709;
  return (day >= 7 && i < 3) || (day >= 10 && i >= 5 && i < 8) ? 1759 : 1609;
}

function frames(first = 0): Frame[] {
  return Array.from({ length: 12 }, (_, d) => ({
    day: first + d,
    quotes: sites.flatMap(({ id }, i) =>
      (["E10", "U91"] as const).map((grade) => ({
        siteId: id,
        grade,
        tenths: tenths(i, d, grade),
        reportedAt: (first + d) * 86_400_000,
      })),
    ),
  }));
}

test("only catalogue sites inside the inclusive Brisbane rectangle contribute", () => {
  const site = sites[0];
  assert.ok(inBrisbane({ ...site, lat: -27.6, lng: 152.92 }));
  assert.ok(inBrisbane({ ...site, lat: -27.35, lng: 153.16 }));
  assert.ok(!inBrisbane({ ...site, lat: -27.61 }));
  assert.ok(!inBrisbane({ ...site, lng: 153.17 }));
  const tape = frames();
  const expected = derive(sites, tape, 7);
  for (const { quotes } of tape) {
    quotes.push(
      { ...quotes[0], siteId: "outside" },
      { ...quotes[0], siteId: "unknown" },
      { ...quotes[0], grade: "P95", tenths: 2359 },
      { ...quotes[0], grade: "Diesel", tenths: 1829 },
    );
  }
  const outside = { ...site, id: "outside", lng: 154 };
  assert.deepEqual(derive([...sites, outside], tape, 7), expected);
  assert.deepEqual(derive([outside], tape, 7), []);
  assert.deepEqual(derive(sites, [], 0), []);
  assert.deepEqual(derive(sites, tape, 12), []);
  const invalid = [null, 9999, 100.5, NaN].map((tenths) => ({ ...tape[0].quotes[0], tenths }));
  assert.deepEqual(derive(sites, [{ day: 0, quotes: invalid }], 0), []);
});

test("each observed decision agrees with a separate replay ending that evening", () => {
  const first = 20_300;
  const tape = frames(first);
  const rows = derive(sites, tape.slice().reverse(), first);
  assert.equal(rows.length, tape.length * sites.length * 2);
  for (const { day } of tape) {
    const index = day - first;
    const prefix: Market = {
      start: new Date(first * 86_400_000).toISOString().slice(0, 10),
      end: new Date(day * 86_400_000).toISOString().slice(0, 10),
      stations: sites.map((site, i) => ({
        ...site,
        prices: {
          E10: Array.from({ length: index + 1 }, (_, d) => tenths(i, d, "E10") / 10),
          U91: Array.from({ length: index + 1 }, (_, d) => tenths(i, d, "U91") / 10),
        },
      })),
    };
    for (const grade of ["E10", "U91"] as const) {
      const engine = analyse(prefix, grade);
      const expected = sites.map(({ id }, i) => {
        const f = engine.forecast(id, index)!;
        return {
          day,
          siteId: id,
          grade,
          tenths: tenths(i, index, grade),
          action: f.alert?.kind ?? f.action,
          reason: f.reasons.join(" "),
          phase: f.phase,
          rising: f.rising,
          observed: f.observed,
        };
      });
      assert.deepEqual(
        rows.filter((r) => r.day === day && r.grade === grade),
        expected,
      );
    }
  }
});

test("the output window retains training history and both tiers reserve three days", () => {
  const tape = frames();
  const decisions = derive(sites, tape, 7);
  const e10 = (id: string) =>
    decisions.filter((r) => r.siteId === id && r.grade === "E10").map((r) => r.action);
  assert.deepEqual(e10("3"), ["Fill up", "Monitor", "Monitor", "Fill up", "Monitor"]);
  assert.deepEqual(e10("4"), ["Watch", "Monitor", "Monitor", "Watch", "Monitor"]);
  assert.ok(decisions.some((r) => r.grade === "U91" && r.action === "Wait"));
  assert.deepEqual(
    derive(sites, tape, 8),
    decisions.filter((r) => r.day >= 8),
  );
});

test("the latest decision uses the published schedule when the catalogue changes", () => {
  const tape = frames(400).slice(0, 8);
  const alerts = derive(sites, tape, 407).filter(
    (d) => d.action === "Fill up" || d.action === "Watch",
  );
  assert.ok(alerts.some((d) => d.action === "Watch"));
  assert.ok(alerts.some((d) => d.action === "Fill up"));
  const published = alerts.map((d) => ({ ...d, day: 405 }));
  const today = derive(sites, tape, 407, published);
  for (const d of published) {
    const now = today.find((r) => r.siteId === d.siteId && r.grade === d.grade)!;
    assert.equal(now.action, "Monitor");
    assert.ok(now.reason.includes(d.action + " alert appeared two days ago"));
  }
  // A recomputed alert that was never published must not block a real alert.
  assert.equal(
    derive(sites, frames().slice(0, 9), 8, []).find((d) => d.siteId === "3" && d.grade === "E10")!
      .action,
    "Fill up",
  );
});

test("stock-outs, missing grades and whole missing days interrupt the observed history", () => {
  const tape = frames();
  tape[5].quotes.find((q) => q.siteId === "3" && q.grade === "E10")!.tenths = null;
  tape[5].quotes = tape[5].quotes.filter((q) => q.siteId !== "4" || q.grade !== "E10");
  const rows = derive(sites, tape, 5);
  for (const id of ["3", "4"]) {
    const station = rows.filter((r) => r.siteId === id);
    assert.deepEqual(
      station.filter((r) => r.day === 5).map((r) => r.grade),
      ["U91"],
    );
    const signal = station.find((r) => r.grade === "E10" && r.day === 7)!;
    assert.equal(signal.observed, 10);
    assert.equal(signal.action, "Monitor");
    assert.match(signal.reason, /consecutive/);
  }
  const gap = derive(
    sites,
    tape.filter((f) => f.day !== 6),
    6,
  );
  assert.equal(gap[0].day, 7);
  assert.ok(gap.every((r) => r.action === "Monitor"));
  assert.equal(gap[0].observed, 0);
});
