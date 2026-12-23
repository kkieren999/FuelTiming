import { strict as assert } from "node:assert";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { GET } from "../app/api/prices/route";
import { defaultStation } from "../lib/board";
import { fuels } from "../lib/fuels";
import { parseFilters, project } from "../server/board";
import { loadCatalogue } from "../server/catalogue";
import { dataPath, database, mode } from "../server/config";
import { demoFeed } from "../server/demo";
import type { Feed, Snapshot } from "../server/feed";
import { readSnapshot, sync } from "../server/store";

const start = Date.UTC(2025, 4, 12);
const snapshot: Snapshot = {
  checkedAt: start,
  catalogueAt: start,
  sites: ["Home", "Near", "Unavailable", "Low", "Distant", "No matching grade"].map((name, i) => ({
    id: String(i + 1),
    name,
    address: i + 1 + " Example Street",
    brand: "Indie",
    suburb: i === 4 ? "Remote" : "Here",
    postcode: i === 4 ? "4220" : "4122",
    lat: -27.5 + (i === 4 ? 1 : i / 100),
    lng: 153,
  })),
  quotes: [
    ...[1759, 1769, null, 1699, 1509].map((tenths, i) => ({
      siteId: String(i + 1),
      grade: "E10" as const,
      tenths,
      reportedAt: start - 86_400_000,
    })),
    { siteId: "1", grade: "U91", tenths: 1809, reportedAt: start },
  ],
};
const filter = parseFilters(new URLSearchParams("station=1"))!;
const feed: Feed = {
  catalogue: async () => ({ sites: snapshot.sites, fuels: { 2: "U91", 12: "E10" } }),
  prices: async () => snapshot.quotes,
};

test("prices use the selected grade and straight-line radius, excluding stock-outs from the median", () => {
  const board = project(snapshot, "demo", filter, start, "");
  assert.ok(board.state === "ready");
  assert.deepEqual(board.area, { count: 3, low: 1699, median: 1759, high: 1769 });
  assert.equal(board.selected?.name, "Home");
  assert.equal(board.selected?.reportedAt, start - 86_400_000);
  assert.deepEqual(
    board.rows.map((r) => r.name),
    ["Low", "Near", "Unavailable"],
  );
  assert.equal(board.rows[2].tenths, null);
  const local = project(snapshot, "demo", { ...filter, radius: 2 }, start, "");
  assert.ok(local.state === "ready");
  assert.equal(local.area?.median, 1764);
  assert.equal(local.rows.length, 1);
  const other = project(snapshot, "demo", { ...filter, grade: "U91" }, start, "");
  assert.ok(other.state === "ready");
  assert.equal(other.selected?.tenths, 1809);
  assert.equal(other.matches, 0);
  assert.equal(other.area?.count, 1);
});

test("search can find a distant station, recover a missing station and distinguish absent grades", () => {
  for (const q of ["4220", "remote", "5 example", "INDIE dist"]) {
    const search = project(snapshot, "demo", { ...filter, station: "99", q }, start, "");
    assert.ok(search.state === "ready");
    assert.equal(search.selected, null);
    assert.equal(search.area, null);
    assert.equal(search.rows[0].name, "Distant");
    assert.equal(search.rows[0].km, null);
  }
  const absent = project(
    snapshot,
    "demo",
    { ...filter, station: "6", sort: "distance" },
    start,
    "",
  );
  assert.ok(absent.state === "ready");
  assert.equal(absent.selected?.reportedAt, null);
  assert.deepEqual(
    absent.rows.map((r) => r.id),
    ["4", "3", "2"],
  );
  const search = project(snapshot, "demo", { ...filter, q: "Here" }, start, "");
  assert.ok(search.state === "ready");
  assert.ok(search.rows.some((r) => r.name === "Unavailable"));
  assert.ok(!search.rows.some((r) => r.name === "No matching grade"));
});

test("old or future polls and expired catalogues never expose price data", () => {
  for (const stale of [
    { checkedAt: start - 30 * 60_000 },
    { checkedAt: start + 1 },
    { catalogueAt: start - 86_400_000 },
  ]) {
    const view = project({ ...snapshot, ...stale }, "qld", filter, start, "Test notice");
    assert.equal(view.state, "stale");
    assert.ok(!("rows" in view) && !("selected" in view));
  }
  const almost = project(
    { ...snapshot, catalogueAt: start - 86_399_900 },
    "qld",
    filter,
    start,
    "Test",
  );
  assert.ok(almost.state === "ready");
  assert.equal(almost.validForMs, 100);
});

test("HTTP route is read-only, restricts output and requires public notices for QLD", async (t) => {
  const dir = mkdtempSync(".fuel-route-test-");
  const original = process.env;
  process.env = {
    ...original,
    FUELTIMING_DIR: dir,
    FUELTIMING_MODE: "off",
    QLD_FUEL_TOKEN: "private-test-value",
  };
  t.after(() => {
    process.env = original;
    rmSync(dir, { recursive: true, force: true });
  });
  const run = async (status: number, query = "") => {
    const res = GET(new Request("https://example.test/api/prices?" + query));
    assert.equal(res.status, status);
    assert.equal(res.headers.get("cache-control"), "private, no-store");
    const payload = await res.text();
    for (const forbidden of [
      "private-test-value",
      "TransactionDateUtc",
      "sqlite",
      "catalogueAt",
      '"lat"',
      '"lng"',
    ]) {
      assert.ok(!payload.includes(forbidden));
    }
    return JSON.parse(payload);
  };
  assert.equal((await run(200)).state, "off");
  for (const query of [
    "radius=888",
    "grade=Unknown",
    "grade=__proto__",
    "sort=all",
    "station=../",
    "q=" + "x".repeat(81),
  ]) {
    assert.equal((await run(400, query)).state, "invalid");
  }
  process.env.FUELTIMING_MODE = "demo";
  assert.equal((await run(503)).state, "waiting");
  await sync(database("demo"), "demo", demoFeed());
  const demo = await run(200, "radius=25");
  assert.equal(demo.selected.id, defaultStation);
  assert.equal(demo.source, "demo");
  assert.equal(demo.rows.length, 15);
  assert.ok(demo.matches > 15);
  const dashboardResponse = GET(
    new Request("https://example.test/api/prices?dashboard=1&radius=25"),
  );
  assert.equal(dashboardResponse.status, 200);
  const dashboard = await dashboardResponse.json();
  const catalogue = loadCatalogue();
  assert.equal(dashboard.sites.length, catalogue.filter((s) => s.fuels.includes("E10")).length);
  assert.deepEqual(dashboard.rows, demo.rows);
  assert.equal(dashboard.history.day, demo.timing.day);
  assert.equal(dashboard.history.station.at(-1), demo.selected.tenths);
  assert.equal(dashboard.history.market.length, 80);
  const snapshot = readSnapshot(database("demo"), "demo")!;
  const station = snapshot.sites.find((s) => s.id === defaultStation)!;
  const marker = dashboard.sites.find((s: { id: string }) => s.id === defaultStation);
  assert.equal(marker.lat, station.lat);
  assert.equal(marker.lng, station.lng);
  assert.equal(marker.tenths, demo.selected.tenths);
  assert.equal((await run(200)).checkedAt, demo.checkedAt);
  for (const grade of fuels) {
    const sellers = catalogue.filter((s) => s.fuels.includes(grade));
    const regional = sellers.find((s) => s.lat > -25);
    assert.ok(regional, grade);
    const params = new URLSearchParams({ dashboard: "1", grade, station: regional.id });
    const response = GET(new Request("https://example.test/api/prices?" + params));
    assert.equal(response.status, 200);
    const area = await response.json();
    assert.equal(area.grade, grade);
    assert.equal(area.selected.id, regional.id);
    assert.equal(area.timing, undefined, "no Brisbane forecast outside the validated area");
    assert.equal(area.history.station.at(-1), area.selected.tenths);
    assert.ok(area.history.market.some(Number.isFinite));
    assert.deepEqual(
      area.sites.map((s: { id: string }) => s.id),
      sellers.map((s) => s.id),
    );
  }
  assert.equal((await run(200, "grade=Diesel")).timing, undefined);
  process.env.FUELTIMING_MODE = "qld";
  assert.equal((await run(503)).state, "waiting");
  await sync(database("qld"), "qld", feed);
  assert.equal((await run(503)).state, "unavailable");
  writeFileSync(dataPath("qld-notices.txt"), "  ");
  assert.equal((await run(503)).state, "unavailable");
  writeFileSync(dataPath("qld-notices.txt"), "Fixture notice only");
  const qld = await run(200, "station=1");
  assert.equal(qld.notice, "Fixture notice only");
  assert.equal(qld.source, "qld");
  assert.equal(qld.selected.name, "Home");
  assert.equal(qld.selected.tenths, 1759);
  const qldDashboard = await run(200, "station=1&dashboard=1");
  assert.equal(qldDashboard.sites, undefined);
  assert.equal(qldDashboard.history, undefined);
  assert.equal(qldDashboard.selected.tenths, 1759);
  process.env.FUELTIMING_DIR = "public/nested";
  assert.throws(() => database("qld"));
  process.env.FUELTIMING_MODE = "something-else";
  assert.throws(mode);
  assert.equal((await run(503)).state, "unavailable");
});

test("demo uses the wire-format decoder, persists and changes over a five-minute tick", async (t) => {
  const dir = mkdtempSync(".fuel-demo-test-");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "demo.sqlite");
  const catalogue = loadCatalogue();
  assert.ok(catalogue.length > 1500);
  const expectedPairs = catalogue.flatMap((s) => s.fuels.map((grade) => [s.id, grade]));
  const observations = [];
  for (const now of [start, start + 300_000]) {
    assert.equal(
      await sync(
        file,
        "demo",
        demoFeed(() => now),
        now,
      ),
      "updated",
    );
    const stored = readSnapshot(file, "demo")!;
    assert.equal(stored.sites.length, catalogue.length);
    assert.deepEqual(
      stored.quotes.map((q) => [q.siteId, q.grade]),
      expectedPairs,
    );
    const home = stored.quotes.find((q) => q.siteId === defaultStation && q.grade === "E10")!;
    assert.equal(home.reportedAt, now);
    observations.push(home.tenths);
  }
  assert.notEqual(observations[0], observations[1]);
});
