import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Board } from "../lib/board";
import { recentPriceRange, priceRadar, probabilityLabel } from "../lib/dashboard-cycle";
import { CycleDial, Phase6Outlook } from "../components/cycle-dial";
import { phase6At } from "../lib/phase6";
import { loadPhase6Replay } from "../server/phase6-replay";
import { cyclePrice } from "../server/cycle";

const now = Date.parse("2026-12-24T13:00:00+10:00");
const stationId = "61477691";
const scores = { total: 0, pending: 0, incomplete: 0, fill: { hits: 0, scored: 0 }, watch: { hits: 0, scored: 0 }, retention: null };

function board(closes: (number | null)[], grade: Board["grade"] = "E10", modelRegion = true): Board {
  const day = 79;
  const selected = { id: stationId, name: "Liberty Annerley", address: "", brand: "Liberty", km: 0, tenths: closes.at(-1) ?? null, reportedAt: now };
  return {
    state: "ready", source: "demo", grade, checkedAt: now, validForMs: 60_000,
    selected, area: null, matches: 1, rows: [selected], notice: "",
    history: { day, station: closes, market: closes.map(() => 1909) },
    ...(modelRegion && { timing: { day, through: day, stepSeconds: 300, current: null, station: { scores, alerts: [] }, sample: { scores, alerts: [] } } }),
  };
}

test("dial uses trailing 60 station closes, not market prices or old outliers", () => {
  const b = board([1209, ...Array(56).fill(2099), 1659, 1699, null, 1699]);
  const r = recentPriceRange(b)!;
  assert.equal(r.days, 60);
  assert.equal(r.observed, 59);
  assert.equal(r.low, 1659);
  assert.equal(r.high, 2099);
  assert.equal(r.gap, 40);
  assert.equal(r.position, 40 / 440);
  assert.equal(r.label, "Near bottom");
});

test("a mid-range or near-peak price gets its corresponding observed-range label", () => {
  assert.equal(recentPriceRange(board([...Array(58).fill(1709), 2109, 1909]))?.label, "Mid-cycle");
  assert.equal(recentPriceRange(board([...Array(58).fill(1709), 2109, 2099]))?.label, "Near peak");
  const unsupported = board([...Array(58).fill(1709), 2109, 1719], "Diesel", false);
  const range = recentPriceRange(unsupported)!;
  assert.equal(range.label, "Near recent low");
  assert.equal(range.cyclical, false);
  assert.equal(priceRadar(unsupported, now, 2), null);
});

test("flat series has no false needle, and insufficient or mismatched observations abstain", () => {
  const flat = board(Array(60).fill(1709));
  assert.equal(recentPriceRange(flat)?.position, null);
  assert.equal(recentPriceRange(flat)?.label, "Stable price");
  const html = renderToStaticMarkup(createElement(CycleDial, { board: flat }));
  assert.match(html, /Stable price/);
  assert.doesNotMatch(html, /<circle|NaN|Infinity/);
  assert.equal(recentPriceRange(board(Array(29).fill(1709))), null);
  assert.equal(recentPriceRange(board([...Array(20).fill(null), ...Array(40).fill(1709)])), null);
  assert.equal(recentPriceRange(board([...Array(59).fill(1709), null])), null);
  const b = board(Array(60).fill(1709));
  assert.equal(recentPriceRange({ ...b, selected: { ...b.selected!, tenths: 1809 } }), null);
  assert.equal(recentPriceRange({ ...b, history: { ...b.history!, day: 78 } }), null);
  assert.equal(recentPriceRange({ ...b, source: "qld" }), null);
});

test("dial markup has current quote, low and high and a finite gauge marker", () => {
  const b = board([...Array(58).fill(2099), 1659, 1699]);
  const html = renderToStaticMarkup(createElement(CycleDial, { board: b }));
  assert.match(html, /Cycle position/);
  assert.match(html, /169\.9/);
  assert.match(html, /165\.9/);
  assert.match(html, /209\.9/);
  assert.match(html, /4\.0¢/);
  assert.match(html, /<circle/);
  assert.doesNotMatch(html, /NaN|Infinity/);
});

test("risk card uses the exact frozen station quote probabilities and effective horizon", () => {
  const b = board(Array.from({ length: 80 }, (_, d) => cyclePrice(stationId, "E10", d)));
  b.phase6 = phase6At(loadPhase6Replay("E10"), stationId, 79, b.selected!.tenths)!;
  const f = b.phase6;
  assert.ok(f);
  assert.deepEqual(priceRadar(b, now, null), { horizon: 1, rise: f.riseProbability[0], saving: f.savingProbability[0], consistentlyCheap: f.consistentlyCheap });
  assert.equal(priceRadar(b, now, 0)?.horizon, 1);
  for (let h = 1; h <= 5; h++) {
    const radar = priceRadar(b, now, h)!;
    assert.equal(radar.horizon, h);
    assert.equal(radar.rise, f.riseProbability[h - 1]);
    assert.equal(radar.saving, f.savingProbability[h - 1]);
  }
  const html = renderToStaticMarkup(createElement(Phase6Outlook, { board: b, now, horizon: 2 }));
  assert.match(html, /Next 2 days/);
  assert.match(html, /Phase 6 · simulated estimates/);
  assert.ok(html.includes(probabilityLabel(f.savingProbability[1])));
  assert.equal(priceRadar({ ...b, phase6: undefined }, now, 2), null);
  assert.equal(priceRadar({ ...b, phase6: { ...f, stationId: "other" } }, now, 2), null);
  assert.equal(priceRadar({ ...b, phase6: { ...f, riseProbability: [0, 1, 0, 1, 1] } }, now, 2), null);
  assert.equal(priceRadar(b, now + 30 * 60_000, 2), null);
  assert.equal(priceRadar(b, now, 6), null);
  assert.equal(renderToStaticMarkup(createElement(Phase6Outlook, { board: { ...b, phase6: undefined }, now, horizon: 2 })), "");
});

test("rounded risk percentages avoid presenting small nonzero probabilities as certainty", () => {
  assert.equal(probabilityLabel(.00152), "<1%");
  assert.equal(probabilityLabel(.998), ">99%");
  assert.equal(probabilityLabel(.143), "14%");
});
