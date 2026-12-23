import { strict as assert } from "node:assert";
import { randomBytes } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { test } from "node:test";
import { generateVAPIDKeys } from "web-push";
import { handlePush } from "../hosted/push";
import { buildTape } from "../hosted/tape";

// Exercise the deployed SQL against the checked-in migrations, entirely in memory.
function database(db: DatabaseSync) {
  for (const file of readdirSync("drizzle")
    .filter((f) => f.endsWith(".sql"))
    .sort()) {
    db.exec(readFileSync("drizzle/" + file, "utf8"));
  }
  return {
    prepare(sql: string) {
      const statement = db.prepare(sql);
      const bind = (...values: SQLInputValue[]) => ({
        first: async <T>() => (statement.get(...values) as T | undefined) ?? null,
        run: async () => statement.run(...values),
      });
      return { bind, ...bind() };
    },
  };
}

test("hosted demo sends once on signup, throttles tests and cancels a queued test on removal", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 201 }));
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const keys = generateVAPIDKeys();
  const env = {
    DB: database(db),
    DEMO_VAPID_PUBLIC_KEY: keys.publicKey,
    DEMO_VAPID_PRIVATE_KEY: keys.privateKey,
  };
  const subscription = {
    endpoint: "https://fcm.googleapis.com/fcm/send/offline-test",
    keys: { auth: randomBytes(16).toString("base64url"), p256dh: generateVAPIDKeys().publicKey },
  };
  const preference = { station: "61401545", grade: "E10", watch: false };
  const tape = buildTape();
  const checkedAt = Date.UTC(2026, 0, 1);
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: checkedAt });
  const tasks: Promise<unknown>[] = [];
  const ctx = {
    waitUntil(task: Promise<unknown>) {
      tasks.push(task);
    },
  };
  const drain = () => Promise.all(tasks.splice(0));
  const origin = "https://demo.example";
  const url = origin + "/api/push";
  const handle = (request: Request) => handlePush(request, env, ctx, tape, 0, checkedAt);
  const post = (action: string) =>
    handle(
      new Request(url, {
        method: "POST",
        headers: { origin, "content-type": "application/json" },
        body: JSON.stringify({
          action,
          subscription,
          preference: action === "save" ? preference : undefined,
        }),
      }),
    );

  const config = await (await handle(new Request(url))).json();
  assert.deepEqual(config, { publicKey: keys.publicKey });
  preference.grade = "Diesel";
  assert.equal((await post("save")).status, 409);
  preference.grade = "U91";
  preference.station = "61451732"; // Mount Isa has U91 but no Brisbane forecast.
  assert.equal((await post("save")).status, 409);
  preference.grade = "E10";
  preference.station = "61401545";
  assert.equal((await post("save")).status, 200);
  assert.ok(tasks.length > 0);
  await drain();
  assert.equal(fetch.mock.callCount(), 1);
  const status = await (await post("status")).json();
  assert.equal(status.preference.station, preference.station);
  await drain();
  assert.equal(fetch.mock.callCount(), 1);

  assert.deepEqual(await (await post("test")).json(), { result: "accepted" });
  await drain();
  assert.equal(fetch.mock.callCount(), 2);
  assert.equal((await post("delay")).status, 429);
  t.mock.timers.tick(31_000);
  assert.equal((await post("delay")).status, 202);
  t.mock.timers.tick(10_000);
  await drain();
  assert.equal(fetch.mock.callCount(), 3);

  t.mock.timers.tick(20_000);
  assert.equal((await post("delay")).status, 202);
  assert.ok(tasks.length > 0);
  assert.equal((await post("remove")).status, 200);
  t.mock.timers.tick(30_000);
  await drain();
  assert.equal(fetch.mock.callCount(), 3);
  assert.equal((await (await post("status")).json()).preference, null);
});
