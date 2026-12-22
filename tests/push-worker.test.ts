import { strict as assert } from "node:assert";
import { randomBytes } from "node:crypto";
import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import https, { type RequestOptions } from "node:https";
import { Socket } from "node:net";
import { test } from "node:test";
import { generateVAPIDKeys } from "web-push";
import { database } from "../server/config";
import { demoFeed } from "../server/demo";
import { dispatch, save } from "../server/push-store";
import { sync } from "../server/store";
import { publicKey, sender } from "../server/web-push";

test("the worker sends one encrypted Web Push request for the Day 80 demo alert", async (t) => {
  const dir = mkdtempSync(".fuel-push-test-");
  const env = process.env;
  t.after(() => {
    process.env = env;
    rmSync(dir, { recursive: true, force: true });
  });
  process.env = {
    ...env,
    FUELTIMING_MODE: "demo",
    FUELTIMING_DEMO_FAST: "1",
    FUELTIMING_DIR: dir,
    FUELTIMING_PUSH_SUBJECT: "mailto:test@example.invalid",
  };

  // Exercise the actual web-push encoder. Block sockets even if its transport changes.
  const connect = t.mock.method(Socket.prototype, "connect", () =>
    assert.fail("Unexpected network"),
  );
  const chunks: Buffer[] = [];
  const request = t.mock.method(
    https,
    "request",
    (_: RequestOptions, reply: (r: EventEmitter) => void) =>
      Object.assign(new EventEmitter(), {
        write(chunk: Buffer) {
          chunks.push(chunk);
        },
        end() {
          const response = Object.assign(new EventEmitter(), { statusCode: 201, headers: {} });
          reply(response);
          response.emit("end");
        },
      }),
  );

  const now = Date.now();
  const file = database("demo");
  assert.equal(
    await sync(
      file,
      "demo",
      demoFeed(() => now, true),
      now,
    ),
    "updated",
  );
  const sub = {
    endpoint: "https://fcm.googleapis.com/fcm/send/fake-browser",
    keys: { p256dh: generateVAPIDKeys().publicKey, auth: randomBytes(16).toString("base64url") },
  };
  assert.ok(save(file, sub, { station: "61401545", grade: "E10", watch: false }, now));

  const send = t.mock.fn(sender());
  await dispatch(file, send, now);
  assert.equal(request.mock.callCount(), 1);
  const call = send.mock.calls[0];
  assert.equal(await call.result, 201);
  const options = request.mock.calls[0].arguments[0] as RequestOptions;
  assert.equal(options.method, "POST");
  assert.equal("https://" + options.hostname + options.path, sub.endpoint);
  const headers = options.headers as Record<string, string | number>;
  assert.equal(headers.TTL, 10); // Expire when the fast demo advances to Day 81.
  assert.match(String(headers.Authorization), /^vapid t=.+, k=/);
  assert.ok(String(headers.Authorization).endsWith(", k=" + publicKey()));
  assert.equal(headers["Content-Encoding"], "aes128gcm");
  assert.equal(headers["Content-Type"], "application/octet-stream");
  const body = Buffer.concat(chunks);
  assert.equal(body.length, headers["Content-Length"]);
  const payload = call.arguments[1];
  assert.match(payload.title, /Fill up/);
  assert.match(payload.body, /Freedom Fuels Mt Gravatt.*E10.*Day 80/);
  assert.ok(body.length > Buffer.byteLength(JSON.stringify(payload)));
  assert.ok(!body.includes(payload.title) && !body.includes(payload.body));

  await dispatch(file, send, now + 3_000);
  assert.equal(send.mock.callCount(), 1);
  assert.equal(request.mock.callCount(), 1);
  assert.equal(connect.mock.callCount(), 0);
});
