import { strict as assert } from "node:assert";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test, type TestContext } from "node:test";
import { demoFeed } from "../server/demo";
import type { Feed, Site } from "../server/feed";
import { readTiming } from "../server/ledger";
import { readSnapshot, sync } from "../server/store";

function database(t: TestContext) {
  const dir = mkdtempSync(".fuel-ledger-test-");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return join(dir, "prices.sqlite");
}

test("the persisted demo advances per successful poll and settles the original alert exactly once", async (t) => {
  const file = database(t);
  let now = Date.UTC(2026, 0, 1);
  const worker = () => demoFeed(() => now, true);
  const snapshot = () => readSnapshot(file, "demo")!;
  const timing = (id = "61401545") => readTiming(file, "demo", snapshot(), id, "E10")!;
  await assert.rejects(sync(file, "qld", worker(), now), /restricted/);
  assert.equal(await sync(file, "demo", worker(), now), "updated");
  assert.equal(await sync(file, "demo", worker(), now), "skipped");
  const first = snapshot();
  assert.equal(readTiming(file, "qld", first, "61401545", "E10"), undefined);
  const start = timing();
  assert.equal(start.day, 79);
  assert.equal(start.stepSeconds, 10);
  assert.equal(start.current?.action, "Fill up");
  assert.equal(start.current?.tenths, 1699);
  assert.equal(timing("61401150").current?.action, "Watch");
  assert.ok(start.sample.scores.fill.scored > 0 && start.sample.scores.watch.scored > 0);
  const original = start.station.alerts[0];
  assert.equal(original.status, "Pending");
  assert.equal(original.day, 79);
  now += 10_000;
  await assert.rejects(
    sync(
      file,
      "demo",
      {
        ...worker(),
        prices: async () => {
          throw Error("offline");
        },
      },
      now,
    ),
    /offline/,
  );
  assert.deepEqual(timing(), start);

  const db = new DatabaseSync(file);
  t.after(() => db.close());
  // A failure inside the write transaction must roll back prices too.
  db.exec(
    "CREATE TRIGGER reject_close BEFORE INSERT ON forecast_days BEGIN SELECT RAISE(ABORT, 'rejected close'); END",
  );
  now += 10_000;
  await assert.rejects(sync(file, "demo", worker(), now), /rejected close/);
  assert.deepEqual(snapshot(), first);
  assert.deepEqual(timing(), start);
  db.exec("DROP TRIGGER reject_close");
  for (let elapsed = 1; elapsed <= 8; elapsed++) {
    now += 10_000;
    assert.equal(await sync(file, "demo", worker(), now), "updated");
    const board = timing();
    assert.equal(board.day, 79 + elapsed);
    const row = board.station.alerts.find((a) => a.day === 79);
    assert.deepEqual(
      row,
      elapsed < 7 ? original : { ...original, status: "Hit", leadDays: 3, change: 280 },
    );
  }
  assert.equal(readTiming(file, "demo", first, "61401545", "E10"), undefined);
  assert.equal(
    db
      .prepare(
        `SELECT count(*) n FROM (
    SELECT day - lag(day) OVER (PARTITION BY site_id,grade ORDER BY day) gap
    FROM forecast_log WHERE status IS NOT NULL) WHERE gap<3`,
      )
      .get()?.n,
    0,
  );
});

// These fixtures exercise the Brisbane clock with no upstream requests.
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
const dayMs = 86_400_000;
const start = Date.UTC(2025, 0, 1, 13, 55); // 23:55 in Brisbane
const firstDay = Math.floor(start / dayMs);
async function poll(file: string, day: number, offsetMinutes = 0, low = 1609) {
  const at = start + day * dayMs + offsetMinutes * 60_000;
  const feed: Feed = {
    catalogue: async () => ({ sites, fuels: { "12": "E10" } }),
    prices: async () =>
      sites.map(({ id }, i) => ({
        siteId: id,
        grade: "E10",
        reportedAt: at,
        tenths: i === 4 ? 1709 : (day >= 7 && i < 3) || (day >= 8 && i === 3) ? 1759 : low,
      })),
  };
  assert.equal(await sync(file, "qld", feed, at), "updated");
  return readTiming(file, "qld", readSnapshot(file, "qld")!, "3", "E10")!;
}

test("only the final Brisbane preview is recorded and the following poll cannot leak into its price", async (t) => {
  const file = database(t);
  for (let d = 0; d < 7; d++) await poll(file, d);
  const early = await poll(file, 7, -15, 1619);
  assert.equal(early.current?.tenths, 1619);
  const final = await poll(file, 7);
  assert.equal(final.current?.action, "Fill up");
  assert.equal(final.stepSeconds, null);
  assert.equal(final.day, firstDay + 7);
  assert.equal(final.station.alerts.length, 0);
  const next = await poll(file, 8, -(23 * 60 + 55)); // Exactly midnight AEST
  assert.equal(next.day, firstDay + 8);
  const watch = readTiming(file, "qld", readSnapshot(file, "qld")!, "4", "E10")!;
  assert.equal(watch.station.alerts[0].action, "Watch");
  assert.equal(watch.current?.action, "Monitor");
  assert.match(watch.current!.reason, /Watch alert appeared yesterday/);
  assert.equal(next.current?.tenths, 1759);
  const alert = next.station.alerts[0];
  assert.equal(alert.tenths, 1609);
  assert.equal(alert.day, firstDay + 7);
  assert.equal(alert.status, "Pending");
  assert.equal(next.through, alert.day);
  for (let d = 8; d <= 14; d++) {
    const board = await poll(file, d);
    assert.deepEqual(board.station.alerts[0], alert);
  }
  assert.deepEqual((await poll(file, 15)).station.alerts[0], {
    ...alert,
    status: "Hit",
    leadDays: 1,
    change: 150,
  });
});

test("an expired last poll leaves a gap even after the price rose", async (t) => {
  const file = database(t);
  for (let d = 0; d <= 14; d++) await poll(file, d, d === 10 ? -60 : 0);
  const board = await poll(file, 15);
  assert.equal(board.station.alerts[0].status, "Incomplete");
  assert.equal(board.station.scores.incomplete, 1);
  assert.equal(board.station.scores.fill.scored, 0);
  assert.equal(board.station.scores.retention, null);
  assert.equal(board.current?.action, "Monitor");
});
