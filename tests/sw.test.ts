import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import manifest from "../app/manifest";
import config from "../next.config";

const script = readFileSync("public/sw.js", "utf8");
const origin = "https://fuel.example";
const station = "61401545";
const target = `${origin}/prices?station=${station}&grade=E10`;
const message = {
  title: "FuelTiming demo · Simulated Fill up",
  body: "Freedom Fuels Mt Gravatt · E10",
  tag: "demo-79",
  station,
  grade: "E10",
};

// Exercise the actual script with only the browser interfaces used by push.
function worker(windows: { url: string; focus(): void; navigate?(url: string): unknown }[] = []) {
  const listeners = new Map<string, (event: object) => void>();
  const calls: string[] = [];
  const notifications: { title: string; options: NotificationOptions }[] = [];
  const self = {
    location: { origin },
    addEventListener: listeners.set.bind(listeners),
    skipWaiting: async () => calls.push("install"),
    registration: {
      showNotification: async (title: string, options: NotificationOptions) =>
        notifications.push({ title, options: structuredClone(options) }),
    },
    clients: {
      claim: async () => calls.push("claim"),
      matchAll: async () => windows,
      openWindow: async (url: string) => calls.push(url),
    },
  };
  runInNewContext(script, { self, URL });
  async function fire(type: string, props = {}) {
    let done: Promise<unknown> | undefined;
    listeners.get(type)!({
      ...props,
      waitUntil: (work: Promise<unknown>) => {
        done = work;
      },
    });
    assert.ok(done, `${type} must extend the worker lifetime`);
    await done;
  }
  const push = (value?: string) =>
    fire("push", { data: value === undefined ? null : { json: () => JSON.parse(value) } });
  const click = (data: unknown) =>
    fire("notificationclick", { notification: { data, close: () => calls.push("close") } });
  return { listeners, calls, notifications, fire, push, click };
}

test("the push worker activates immediately and never intercepts page or price requests", async () => {
  const sw = worker();
  await sw.fire("install");
  await sw.fire("activate");
  assert.deepEqual(sw.calls, ["install", "claim"]);
  assert.equal(sw.listeners.has("fetch"), false);
});

test("a push preserves the simulation label and tag, and stores only station and grade", async () => {
  const sw = worker();
  await sw.push(
    JSON.stringify({ ...message, url: "https://other.example", icon: "//other.example" }),
  );
  assert.deepEqual(sw.notifications, [
    {
      title: message.title,
      options: {
        body: message.body,
        tag: message.tag,
        icon: "/icon-192.png",
        data: { station, grade: "E10" },
      },
    },
  ]);
  await sw.click(sw.notifications[0].options.data);
  assert.deepEqual(sw.calls, ["close", target]);
});

test("unreadable pushes and unsafe stored targets fall back to the local board", async () => {
  const invalid = { ...message, grade: "E10&next=//other.example" };
  for (const raw of [undefined, "{", "null", "{}", JSON.stringify(invalid)]) {
    const sw = worker();
    await sw.push(raw);
    assert.equal(sw.notifications[0].title, "FuelTiming");
    assert.equal(sw.notifications[0].options.data, null);
    await sw.click(null);
    assert.deepEqual(sw.calls, ["close", origin + "/prices"]);
  }
  const sw = worker();
  await sw.click(invalid);
  await sw.click({ ...message, station: "//other.example", url: "https://other.example" });
  assert.deepEqual(sw.calls, ["close", origin + "/prices", "close", origin + "/prices"]);
});

test("clicks prefer an exact match, reuse a board for another grade and leave other pages alone", async () => {
  const calls: string[] = [];
  const focus = () => calls.push("focus");
  const board = {
    url: origin + "/prices",
    focus,
    navigate: async (url: string) => {
      calls.push(url);
      return { focus };
    },
  };
  const sw = worker([
    { url: "https://other.example/prices", focus },
    { url: origin + "/", focus },
    board,
    { url: target, focus },
  ]);
  await sw.click(message);
  await sw.click({ station, grade: "U91" });
  assert.deepEqual(calls, ["focus", target.replace("E10", "U91"), "focus"]);
  assert.deepEqual(sw.calls, ["close", "close"]);
  const closed = worker([
    {
      url: target,
      focus: () => {
        throw Error("Tab closed");
      },
    },
  ]);
  await closed.click(message);
  assert.deepEqual(closed.calls, ["close", target]);
});

test("the install manifest starts at home with both PNG sizes and worker updates bypass caches", async () => {
  const app = manifest();
  assert.equal(app.scope, "/");
  assert.equal(app.start_url, "/");
  assert.equal(app.display, "standalone");
  for (const size of [192, 512]) {
    const icon = app.icons?.find((i) => i.sizes === `${size}x${size}`);
    assert.ok(icon);
    const png = readFileSync("public" + icon.src);
    assert.equal(png.toString("ascii", 1, 4), "PNG");
    assert.equal(png.readUInt32BE(16), size);
    assert.equal(png.readUInt32BE(20), size);
  }
  const headers = (await config.headers!()).find((rule) => rule.source === "/sw.js")!.headers;
  assert.match(headers.find((h) => h.key === "Cache-Control")!.value, /no-store/);
});
