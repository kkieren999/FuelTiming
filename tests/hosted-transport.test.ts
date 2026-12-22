import { strict as assert } from "node:assert";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { generateVAPIDKeys } from "web-push";
import { parseSubscription, send } from "../hosted/transport";
import type { Payload, Subscription } from "../server/push-types";

const keys = generateVAPIDKeys();
const sub: Subscription = {
  endpoint: "https://fcm.googleapis.com/fcm/send/offline-test",
  keys: { p256dh: generateVAPIDKeys().publicKey, auth: randomBytes(16).toString("base64url") },
};
const payload: Payload = {
  title: "FuelTiming Demo · Test",
  body: "Offline notification fixture",
  tag: "test",
  grade: "E10",
  station: "61401545",
};

test("hosted subscriptions accept supported push services and discard extra fields", async () => {
  for (const endpoint of [
    sub.endpoint,
    "https://fcm.googleapis.com/wp/example",
    "https://updates.push.services.mozilla.com/wpush/v2/example",
    "https://web.push.apple.com/example",
    "https://wns2-par02p.notify.windows.com/w/?token=example",
  ]) {
    const parsed = await parseSubscription({ ...sub, endpoint, extra: "ignore" });
    assert.deepEqual(parsed, { ...sub, endpoint });
  }
});

test("invalid endpoints, encodings and malformed browser keys cannot reach fetch", async (t) => {
  const network = t.mock.method(globalThis, "fetch", async () => new Response(null));
  for (const endpoint of [
    "https://",
    "http://fcm.googleapis.com/fcm/send/test",
    "https://fcm.googleapis.com:444/fcm/send/test",
    "https://fcm.googleapis.com.example.org/fcm/send/test",
    "https://web.push.apple.com@example.org/test",
    "https://fcm.googleapis.com/other",
    "https://localhost/",
    sub.endpoint + "#fragment",
  ]) {
    const invalid = { ...sub, endpoint };
    assert.equal(await parseSubscription(invalid), null);
    assert.equal(await send(invalid, payload, 10, keys), 400);
  }
  const malformed = Buffer.concat([Buffer.from([4]), Buffer.alloc(64)]).toString("base64url");
  for (const bad of [
    null,
    {},
    { ...sub, keys: {} },
    { ...sub, keys: { ...sub.keys, auth: "A".repeat(21) + "B" } },
    { ...sub, keys: { ...sub.keys, p256dh: malformed } },
    { ...sub, keys: { ...sub.keys, p256dh: "?".repeat(87) } },
  ])
    assert.equal(await parseSubscription(bad), null);
  assert.equal(await send(sub, payload, 0, keys), 400);
  assert.equal(network.mock.callCount(), 0);
});

test("the Worker posts the library's signed and encrypted payload with the supplied TTL", async (t) => {
  const requests: Request[] = [];
  t.mock.method(globalThis, "fetch", async (url: RequestInfo | URL, init?: RequestInit) => {
    requests.push(new Request(url, init));
    return new Response(null, { status: 201 });
  });
  assert.equal(await send(sub, payload, 8, keys), 201);
  assert.equal(requests.length, 1);
  const [request] = requests;
  assert.equal(request.url, sub.endpoint);
  assert.equal(request.method, "POST");
  assert.equal(request.redirect, "manual");
  assert.equal(request.headers.get("ttl"), "8");
  assert.equal(request.headers.get("content-encoding"), "aes128gcm");
  assert.equal(request.headers.get("content-type"), "application/octet-stream");
  const authorization = request.headers.get("authorization")!;
  assert.match(authorization, /^vapid t=\S+/);
  assert.ok(authorization.includes("k=" + keys.publicKey));
  assert.ok(!authorization.includes(keys.privateKey));
  const body = await request.arrayBuffer();
  assert.equal(body.byteLength, 4096);
  assert.ok(!new TextDecoder().decode(body).includes(payload.body));
});

test("redirects, provider failures and thrown network errors return only status codes", async (t) => {
  const statuses = [307, 404, 410, 429, 503];
  let count = 0;
  t.mock.method(globalThis, "fetch", async (_url: RequestInfo | URL, init?: RequestInit) => {
    if (init?.redirect !== "manual" || !init.signal) throw Error("Missing request safeguards");
    const status = statuses[count++];
    if (!status) throw Error(sub.endpoint);
    return new Response("provider details", {
      status,
      headers: { location: "https://example.org/" },
    });
  });
  for (const status of statuses) assert.equal(await send(sub, payload, 10, keys), status);
  assert.equal(await send(sub, payload, 10, keys), 0);
  assert.equal(count, statuses.length + 1);
});
