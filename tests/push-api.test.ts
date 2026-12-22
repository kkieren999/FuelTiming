import { strict as assert } from "node:assert";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { generateVAPIDKeys } from "web-push";
import { GET, POST } from "../app/api/push/route";
import { database } from "../server/config";
import { demoFeed } from "../server/demo";
import { sync } from "../server/store";
import { subscription } from "../server/web-push";

const origin = "https://demo.example";
const sub = {
  endpoint: "https://fcm.googleapis.com/fcm/send/browser-subscription",
  keys: { p256dh: generateVAPIDKeys().publicKey, auth: randomBytes(16).toString("base64url") },
};
const pref = { station: "61401545", grade: "E10", watch: false };
function post(action: string, props: object = {}, headers: Record<string, string> = {}) {
  return POST(
    new Request(origin + "/api/push", {
      method: "POST",
      headers: { "Content-Type": "application/json", origin, ...headers },
      body: JSON.stringify({ action, subscription: sub, ...props }),
    }),
  );
}
function setup(t: TestContext) {
  const dir = mkdtempSync(".fuel-push-api-");
  const env = process.env;
  process.env = { ...env, FUELTIMING_MODE: "demo", FUELTIMING_DIR: dir };
  t.after(() => {
    process.env = env;
    rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

test("only demo mode exposes a stable public key, never server credentials", async (t) => {
  const dir = setup(t);
  for (const mode of ["off", "qld"]) {
    process.env.FUELTIMING_MODE = mode;
    assert.equal(GET().status, 404);
    assert.equal((await post("save", { preference: pref })).status, 404);
    assert.deepEqual(readdirSync(dir), []);
  }
  process.env.FUELTIMING_MODE = "demo";
  const response = GET();
  assert.match(response.headers.get("cache-control")!, /no-store/);
  const keys = await response.json();
  assert.deepEqual(Object.keys(keys), ["publicKey"]);
  assert.equal(keys.publicKey.length, 87);
  assert.deepEqual(await GET().json(), keys);
  if (process.platform !== "win32")
    assert.equal(statSync(join(dir, "demo-vapid.json")).mode & 0o777, 0o600);
});

test("only supported browser push endpoints and well formed subscription keys are accepted", () => {
  for (const endpoint of [
    sub.endpoint,
    "https://updates.push.services.mozilla.com/wpush/v2/example",
    "https://web.push.apple.com/example",
    "https://wns2-par02p.notify.windows.com/w/?token=example",
  ])
    assert.deepEqual(subscription({ ...sub, endpoint, extra: true }), { ...sub, endpoint });
  for (const endpoint of [
    "https://example.com/fcm/send/browser",
    "http://fcm.googleapis.com/fcm/send/browser",
    "https://fcm.googleapis.com:444/fcm/send/browser",
    "https://web.push.apple.com@example.com/service",
    "https://fcm.googleapis.com.example.org/fcm/send/browser",
    "https://fcm.googleapis.com/other",
    "https://127.0.0.1/",
    "https://localhost/",
    "https://",
  ])
    assert.equal(subscription({ ...sub, endpoint }), null);
  for (const keys of [{}, { ...sub.keys, auth: "bad" }, { ...sub.keys, p256dh: "A".repeat(87) }])
    assert.equal(subscription({ ...sub, keys }), null);
});

test("same-origin push management requires the complete device secret and a matching grade", async (t) => {
  setup(t);
  await sync(database("demo"), "demo", demoFeed());
  assert.equal((await post("status", {}, { origin: "https://other.example" })).status, 403);
  assert.equal((await post("status", {}, { "sec-fetch-site": "cross-site" })).status, 403);
  assert.equal((await post("status", {}, { "content-type": "text/plain" })).status, 400);
  assert.equal((await post("status", { content: "a".repeat(4097) })).status, 400);
  assert.equal((await post("send")).status, 400);
  assert.equal((await post("save", { preference: { ...pref, watch: 1 } })).status, 400);
  assert.equal((await post("save", { preference: { ...pref, grade: "Diesel" } })).status, 400);
  assert.equal((await post("save", { preference: { ...pref, station: "0" } })).status, 409);
  assert.deepEqual(await (await post("status")).json(), { preference: null });
  const saved = { preference: { ...pref, name: "Freedom Fuels Mt Gravatt" } };
  assert.deepEqual(await (await post("save", { preference: pref })).json(), saved);
  const other = {
    subscription: { ...sub, keys: { ...sub.keys, auth: randomBytes(16).toString("base64url") } },
  };
  assert.deepEqual(await (await post("status", other)).json(), { preference: null });
  assert.equal((await post("save", { ...other, preference: pref })).status, 409);
  await post("remove", other);
  assert.deepEqual(await (await post("status")).json(), saved);
  assert.deepEqual(await (await post("remove")).json(), { preference: null });
  assert.deepEqual(await (await post("status")).json(), { preference: null });
});
