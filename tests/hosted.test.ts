import { strict as assert } from "node:assert";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { CYCLE_DAYS, demoBoard, type Tape } from "../hosted/board";
import { buildTape } from "../hosted/tape";
import { parseFilters, project } from "../server/board";
import { DEMO_DAY } from "../server/cycle";
import { demoFeed } from "../server/demo";
import { readTiming } from "../server/ledger";
import { readSnapshot, sync } from "../server/store";

const checkedAt = Date.UTC(2025, 0, 1, 0, 0, 0, 234);
const json = JSON.stringify(buildTape());
const tape: Tape = JSON.parse(json);

test("the 33-day tape is reproducible, compact and contains no archive price histories", () => {
  assert.equal(CYCLE_DAYS, 33);
  assert.equal(JSON.stringify(buildTape()), json);
  assert.ok(gzipSync(json).length < 250_000);
  assert.equal(tape.sites.length, 228);
  assert.ok(tape.sites.every((site) => !("prices" in site)));
});

test("phone boards match the SQLite demo across dates, grades, searches and stock-outs", async (t) => {
  const dir = mkdtempSync(".fuel-hosted-test-");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const index of [0, 7, 32]) {
    // Warm the real demo ledger through the date being compared.
    const file = join(dir, index + ".sqlite");
    const feed = demoFeed(() => checkedAt);
    feed.simulation!.firstDay = DEMO_DAY + index;
    await sync(file, "demo", feed, checkedAt);
    const snapshot = readSnapshot(file, "demo")!;
    const unavailable = snapshot.quotes.find((q) => q.tenths === null)!;
    for (const query of [
      "",
      "station=61401150&grade=E10&sort=distance&radius=25",
      "station=61401545&grade=U91&q=Freedom",
      `station=${unavailable.siteId}&grade=${unavailable.grade}`,
    ]) {
      const params = new URLSearchParams(query);
      const filter = parseFilters(params)!;
      const now = checkedAt + 1234;
      const expected = project(snapshot, "demo", filter, now, "");
      assert.equal(expected.state, "ready");
      expected.timing = readTiming(file, "demo", snapshot, filter.station, filter.grade);
      assert.deepEqual(demoBoard(tape, index, checkedAt, now, params), expected);
    }
  }
});

test("no future decisions or outcomes appear before the seventh subsequent close", () => {
  for (let index = 0; index < CYCLE_DAYS; index++) {
    const board = demoBoard(tape, index, checkedAt, checkedAt, new URLSearchParams());
    assert.equal(board?.state, "ready");
    const { day, through, stepSeconds, sample, station } = board.timing!;
    assert.equal(day, 79 + index);
    assert.equal(through, day);
    assert.equal(stepSeconds, 300);
    for (const alert of [...station.alerts, ...sample.alerts]) {
      assert.ok(alert.day <= day);
      if (alert.day + 7 > day) {
        assert.equal(alert.status, "Pending");
        assert.equal(alert.change, null);
        assert.equal(alert.leadDays, null);
      } else {
        assert.notEqual(alert.status, "Pending");
      }
    }
    const first = station.alerts.find((a) => a.day === DEMO_DAY)!;
    assert.equal(first.status, index < 7 ? "Pending" : "Hit");
    assert.equal(first.leadDays, index < 7 ? null : 3);
    assert.equal(first.change, index < 7 ? null : 280);
  }
});

test("invalid input returns null, an unknown site gets no timing and expired data stays stale", () => {
  const get = (i: number, query = "", now = checkedAt) =>
    demoBoard(tape, i, checkedAt, now, new URLSearchParams(query));
  for (const i of [-1, 0.5, 33, NaN]) assert.equal(get(i), null);
  assert.equal(get(0, "grade=invalid"), null);
  const board = get(0, "station=999999999");
  assert.equal(board?.state, "ready");
  assert.equal(board.selected, null);
  assert.equal(board.timing, undefined);
  assert.deepEqual(get(0, "", checkedAt + 1_800_000), { state: "stale", checkedAt });
});
