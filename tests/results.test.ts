import { strict as assert } from "node:assert";
import { test } from "node:test";
import type { Quote } from "../server/feed";
import { settle, summarise } from "../server/results";
import type { Decision, Frame } from "../server/series";

const day = 20_500;
const fill: Decision = {
  day,
  siteId: "61401545",
  grade: "E10",
  tenths: 1699,
  action: "Fill up",
  reason: "Near the low",
  phase: "Rising",
  rising: 8,
  observed: 77,
};

function quote(tenths: number | null, overrides: Partial<Quote> = {}): Quote {
  return { siteId: fill.siteId, grade: fill.grade, tenths, reportedAt: 1, ...overrides };
}

function closes(...prices: (number | null)[]): Frame[] {
  return prices.map((p, i) => ({ day: day + i + 1, quotes: [quote(p)] }));
}

test("an early rise stays pending through day six, even with later frames in memory", () => {
  const frames = closes(1799, 1800, 1700, 1699, 1698, 1697, 1678);
  // The replacement close for the alert date must never overwrite the logged price.
  frames.push({ day, quotes: [quote(1800)] });
  const decisions: Decision[] = [
    { ...fill, action: "Wait" },
    fill,
    { ...fill, action: "Monitor" },
    { ...fill, action: "Watch", day: day + 8 },
  ];
  const pending = [{ ...fill, status: "Pending", leadDays: null, change: null }];
  assert.deepEqual(settle(decisions, frames, day - 1), []);
  assert.deepEqual(settle(decisions, frames, day), pending);
  assert.deepEqual(settle(decisions, frames, day + 7), [
    { ...fill, status: "Hit", leadDays: 1, change: -21 },
  ]);
  assert.deepEqual(settle(decisions, frames, day + 6), pending);
});

test("missing dates, missing reports and stock-outs invalidate even an early hit", () => {
  const frames = closes(1801, 1699, 1699, 1699, 1699, 1699, 1699, 1802);
  for (const quotes of [undefined, [], [quote(null)], [quote(1900, { grade: "U91" })]]) {
    const gap = frames.filter((f) => f.day !== day + 5);
    if (quotes) gap.push({ day: day + 5, quotes });
    assert.equal(settle([fill], gap, day + 6)[0].status, "Pending");
    assert.deepEqual(settle([fill], gap, day + 8), [
      { ...fill, status: "Incomplete", leadDays: null, change: null },
    ]);
  }
  assert.equal(settle([fill], frames.slice(0, 6), day + 7)[0].status, "Incomplete");
});

test("site and grade stay separate at the 9.9¢ and 10¢ boundaries", () => {
  const watch: Decision = { ...fill, action: "Watch", grade: "U91" };
  const other = { ...fill, siteId: "2" };
  const frames = closes(1700, 1798, 1700, 1798, 1699, 1699, 1798, 1799);
  for (const frame of frames) {
    frame.quotes.push(
      quote(frame.day === day + 7 ? 1799 : 1699, { grade: "U91" }),
      quote(frame.day === day + 3 ? 1801 : 1650, { siteId: "2" }),
    );
  }
  const rows = settle([watch, other, fill], frames.reverse(), day + 8);
  assert.deepEqual(rows, [
    { ...watch, status: "Hit", leadDays: 7, change: 100 },
    { ...other, status: "Hit", leadDays: 3, change: -49 },
    { ...fill, status: "Miss", leadDays: null, change: 99 },
  ]);
  assert.deepEqual(summarise(rows), {
    total: 3,
    pending: 0,
    incomplete: 0,
    fill: { hits: 1, scored: 2 },
    watch: { hits: 1, scored: 1 },
    retention: 0.5,
  });
  assert.equal(summarise([rows[0]]).retention, 0);
  assert.equal(summarise([rows[2]]).retention, null);
});

test("overlapping alerts retain their own leads and only complete alerts count towards scores", () => {
  const frames = closes(1699, 1699, 1699, 1799, 1699, 1699, 1699, 1700, 1700, 1700);
  const watch: Decision = { ...fill, day: day + 3, action: "Watch" };
  const rows = settle(
    [watch, fill, { ...fill, day: day + 6 }, { ...watch, siteId: "3" }, { ...fill, siteId: "4" }],
    frames,
    day + 10,
  );
  assert.deepEqual(
    rows.map((r) => r.leadDays),
    [1, 4, null, null, null],
  );
  assert.deepEqual(summarise(rows), {
    total: 5,
    pending: 1,
    incomplete: 2,
    fill: { hits: 1, scored: 1 },
    watch: { hits: 1, scored: 1 },
    retention: 0.5,
  });
  assert.equal(summarise([]).retention, null);
});
