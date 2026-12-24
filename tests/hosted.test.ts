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
import { demoHistory } from "../server/demo-history";
import { phase6At } from "../lib/phase6";
import { loadPhase6Replay } from "../server/phase6-replay";
import { fuels, isModelGrade } from "../lib/fuels";
import { loadCatalogue } from "../server/catalogue";
import { readSnapshot, sync } from "../server/store";

const checkedAt = Date.UTC(2025, 0, 1, 0, 0, 0, 234);
const json = JSON.stringify(buildTape());
const tape: Tape = JSON.parse(json);

test("the 33-day tape is reproducible, compact and contains no archive price histories", () => {
  assert.equal(CYCLE_DAYS, 33);
  assert.equal(JSON.stringify(buildTape()), json);
  const {phase6,...legacy}=tape;
  assert.ok(gzipSync(JSON.stringify(legacy)).length < 250_000);
  assert.ok(gzipSync(json).length < 1_200_000);
  assert.equal(tape.sites.length, 1825);
  assert.ok(tape.sites.every((site) => !("prices" in site)));
});

test("the phone demo offers all nine recorded products at exactly their reporting sites", () => {
  const catalogue = loadCatalogue();
  assert.equal(fuels.length, 9);
  const served = new Set<string>();
  for (const grade of fuels) {
    const sellers = catalogue.filter((site) => site.fuels.includes(grade));
    const picked = sellers.find((s) => s.lat > -26)!;
    const params = new URLSearchParams({ station: picked.id, grade, dashboard: "1" });
    const board = demoBoard(tape, 0, checkedAt, checkedAt, params);
    assert.equal(board?.state, "ready");
    assert.equal(board.selected?.id, picked.id);
    assert.equal(board.timing, undefined);
    assert.equal(board.history?.station.at(-1), board.selected?.tenths);
    assert.deepEqual(
      board.sites?.map((s) => s.id),
      sellers.map((s) => s.id),
    );
    for (const site of board.sites!) served.add(site.id);
  }
  assert.equal(served.size, catalogue.length);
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
      "station=61470160&grade=Opal&q=Camooweal",
      "station=61401545&grade=Diesel&q=Cairns",
      "station=61401545&grade=PremiumDiesel",
      "station=61401545&grade=P98&q=Gold+Coast",
      `station=${unavailable.siteId}&grade=${unavailable.grade}`,
    ]) {
      const params = new URLSearchParams(query);
      const filter = parseFilters(params)!;
      const now = checkedAt + 1234;
      const expected = project(snapshot, "demo", filter, now, "");
      assert.equal(expected.state, "ready");
      const timing = readTiming(file, "demo", snapshot, filter.station, filter.grade);
      if (timing) expected.timing = timing;
      assert.deepEqual(demoBoard(tape, index, checkedAt, now, params), expected);

      params.set("dashboard", "1");
      const dashboard = demoBoard(tape, index, checkedAt, now, params);
      assert.equal(dashboard?.state, "ready");
      const day = DEMO_DAY + index;
      const history = demoHistory(
        snapshot.sites,
        snapshot.quotes,
        day,
        filter.station,
        filter.grade,
      );
      assert.equal(history.day, day);
      assert.equal(history.market.length, Math.min(90, day + 1));
      assert.equal(history.station.length, history.market.length);
      assert.equal(history.station.at(-1), expected.selected?.tenths);
      const sites = dashboard.sites!;
      assert.equal(sites.length, tape[filter.grade].offered.length);
      const prices = sites
        .flatMap((s) => (s.tenths === null ? [] : [s.tenths]))
        .sort((a, b) => a - b);
      const mid = Math.floor(prices.length / 2);
      assert.equal(
        history.market.at(-1),
        prices.length % 2 ? prices[mid] : (prices[mid - 1] + prices[mid]) / 2,
      );
      const forecast = isModelGrade(filter.grade) && phase6At(loadPhase6Replay(filter.grade),filter.station,day,expected.selected?.tenths??null);
      assert.deepEqual(dashboard, {
        ...project(snapshot, "demo", filter, now, "", true),
        ...(timing && { timing }),
        history,
        ...(forecast && {phase6:forecast}),
      });
    }
  }
});

test("a station without the chosen grade never gets synthetic history or a pin for it", () => {
  const i = tape.sites.findIndex((_, index) => !tape.E10.offered.includes(index));
  const station = tape.sites[i].id;
  const params = new URLSearchParams({ station, dashboard: "1" });
  const board = demoBoard(tape, 0, checkedAt, checkedAt, params);
  assert.equal(board?.state, "ready");
  assert.equal(board.selected?.reportedAt, null);
  assert.equal(
    board.sites!.some((s) => s.id === station),
    false,
  );
  assert.deepEqual(board.history!.station, Array(DEMO_DAY + 1).fill(null));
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
