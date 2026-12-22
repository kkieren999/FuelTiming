import { strict as assert } from "node:assert";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test, type TestContext } from "node:test";
import { demoFeed } from "../server/demo";
import { dispatch, preference, remove, save, stationName, testPush } from "../server/push-store";
import type { Payload, Preference, Send, Subscription } from "../server/push-types";
import { sync } from "../server/store";

const start = Date.UTC(2025, 0, 1);
const fill: Preference = { station: "61401545", grade: "E10", watch: false };
const watch: Preference = { station: "61401150", grade: "E10", watch: true };
const sub: Subscription = {
  endpoint: "https://push.invalid/test",
  keys: { auth: "secret", p256dh: "public" },
};

async function demo(t: TestContext, fast = true) {
  const dir = mkdtempSync(".fuel-push-test-");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "demo.sqlite");
  assert.equal(save(file, sub, fill, start), false);
  assert.equal(
    await sync(
      file,
      "demo",
      demoFeed(() => start, fast),
      start,
    ),
    "updated",
  );
  return file;
}

function transport(...statuses: number[]) {
  const calls: { payload: Payload; ttl: number }[] = [];
  const send: Send = async (_, payload, ttl) => {
    calls.push({ payload, ttl });
    return statuses.shift() ?? 201;
  };
  return { calls, send };
}

test("only the owning endpoint and both keys can inspect, change, test or delete a preference", async (t) => {
  const file = await demo(t);
  assert.equal(save(file, sub, { ...fill, station: "missing" }, start), false);
  assert.equal(save(file, sub, { ...fill, station: "61401106" }, start), false); // No E10.
  assert.equal(save(file, sub, fill, start), true);
  assert.equal(stationName(file, fill.station), "Freedom Fuels Mt Gravatt");
  assert.equal(stationName(file, "missing"), null);
  const { calls, send } = transport();
  for (const field of ["p256dh", "auth"]) {
    const other = { ...sub, keys: { ...sub.keys, [field]: "different" } };
    assert.equal(preference(file, other), null);
    assert.equal(save(file, other, watch, start), false);
    assert.equal(await testPush(file, other, send, start), "missing");
    remove(file, other);
    assert.deepEqual(preference(file, sub), fill);
  }
  assert.equal(calls.length, 0);
  assert.equal(save(file, sub, watch, start), true);
  assert.deepEqual(preference(file, sub), watch);
  const db = new DatabaseSync(file);
  db.exec(`WITH RECURSIVE extra(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM extra WHERE n<499)
    INSERT INTO push_subscriptions(endpoint,p256dh,auth,station,grade,watch)
    SELECT 'https://push.invalid/' || n,'key','auth','61401545','E10',0 FROM extra`);
  db.close();
  assert.equal(save(file, { ...sub, endpoint: sub.endpoint + "new" }, fill, start), false);
  assert.equal(save(file, sub, fill, start), true);
  remove(file, sub);
  assert.equal(preference(file, sub), null);
});

test("current-day signup, consent and deduplication survive overlapping dispatchers and changes", async (t) => {
  const file = await demo(t);
  const { calls, send } = transport();
  const run = () => dispatch(file, send, start + 2000);
  save(file, sub, { ...watch, watch: false }, start);
  await run();
  assert.equal(calls.length, 0);
  save(file, sub, watch, start);
  await Promise.all([run(), run()]);
  assert.equal(calls.length, 1);
  assert.match(calls[0].payload.title, /Demo.*Watch/);
  assert.match(calls[0].payload.body, /BP Tingalpa/);
  save(file, sub, fill, start);
  await run();
  assert.equal(calls[1].ttl, 8);
  assert.match(calls[1].payload.title, /Demo.*Fill up/);
  assert.match(calls[1].payload.body, /Freedom Fuels Mt Gravatt.*E10.*169\.9¢\/L.*Day 80/);
  save(file, sub, { ...fill, grade: "U91" }, start);
  await run();
  assert.equal(calls[2].payload.grade, "U91");
  remove(file, sub);
  save(file, sub, { ...fill, watch: true }, start);
  await run();
  assert.equal(calls.length, 3);
  const later = start + 10_000;
  await sync(
    file,
    "demo",
    demoFeed(() => later, true),
    later,
  );
  await dispatch(file, send, later);
  assert.equal(calls.length, 3); // Monitor today. No push for yesterday's pending alert.
});

test("no stale, future, seeded or mismatched snapshot can trigger a simulated alert", async (t) => {
  const file = await demo(t);
  save(file, sub, fill, start);
  const { calls, send } = transport();
  await dispatch(file, send, start - 1);
  await dispatch(file, send, start + 10_000);
  const db = new DatabaseSync(file);
  t.after(() => db.close());
  db.exec("UPDATE forecast_current SET checked_at=checked_at+1");
  await dispatch(file, send, start + 1000);
  db.exec("UPDATE forecast_current SET checked_at=checked_at-1, day=47");
  await dispatch(file, send, start + 1000);
  db.exec("UPDATE sync_state SET snapshot=json_set(snapshot,'$.simDay',47)");
  await dispatch(file, send, start + 1000);
  assert.equal(calls.length, 0);
});

test("transient errors retry at most twice, permanent errors stop, and dead endpoints disappear", async (t) => {
  const file = await demo(t, false);
  const { send, calls } = transport(0, 429, 503);
  save(file, sub, fill, start);
  for (const seconds of [0, 14, 15, 44, 45, 90, 299]) {
    await dispatch(file, send, start + seconds * 1000);
  }
  assert.deepEqual(
    calls.map((call) => call.ttl),
    [300, 285, 255],
  );
  for (const status of [400, 404, 410]) {
    const other = { ...sub, endpoint: sub.endpoint + status };
    save(file, other, fill, start);
    const fake = transport(status);
    await dispatch(file, fake.send, start + 1000);
    await dispatch(file, fake.send, start + 50_000);
    assert.equal(fake.calls.length, 1);
    assert.deepEqual(preference(file, other), status === 400 ? fill : null);
  }
  const late = { ...sub, endpoint: sub.endpoint + "late" };
  save(file, late, fill, start);
  await dispatch(file, send, start + 300_000);
  assert.equal(calls.length, 3);
});

test("fast retries are rechecked against the current subscription before delivery", async (t) => {
  const file = await demo(t);
  save(file, sub, fill, start);
  const offline: Send = async () => {
    throw new Error(sub.endpoint);
  };
  await dispatch(file, offline, start);
  const { send, calls } = transport();
  await dispatch(file, send, start + 1999);
  assert.equal(calls.length, 0);
  remove(file, sub);
  await dispatch(file, send, start + 2000);
  assert.equal(calls.length, 0);
  save(file, sub, fill, start + 3000);
  await dispatch(file, send, start + 3000);
  await dispatch(file, send, start + 8000);
  assert.equal(calls.length, 1);
});

test("test pushes have fixed text and a per-endpoint cooldown independent of forecast alerts", async (t) => {
  const file = await demo(t, false);
  const { send, calls } = transport(202, 201, 410);
  save(file, sub, fill, start);
  const run = (offset: number) => testPush(file, sub, send, start + offset);
  assert.deepEqual(await Promise.all([run(0), run(0)]), ["accepted", "limited"]);
  assert.match(calls[0].payload.title, /Demo.*Test/);
  assert.match(calls[0].payload.body, /Freedom Fuels Mt Gravatt.*E10/);
  await dispatch(file, send, start);
  assert.equal(calls.length, 2);
  remove(file, sub);
  save(file, sub, watch, start + 2000);
  assert.equal(await run(29_999), "limited");
  assert.equal(await run(30_000), "failed");
  assert.equal(preference(file, sub), null);

  save(file, sub, fill, start + 60_000);
  const oldRequest: Send = async () => {
    remove(file, sub);
    save(file, sub, watch, start + 60_001);
    return 410;
  };
  assert.equal(await testPush(file, sub, oldRequest, start + 60_000), "failed");
  assert.deepEqual(preference(file, sub), watch);
});
