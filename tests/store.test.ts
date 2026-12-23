import { strict as assert } from "node:assert";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test, type TestContext } from "node:test";
import type { Catalogue, Feed, Quote } from "../server/feed";
import { readSnapshot, sync } from "../server/store";

const start = Date.UTC(2026, 0, 1);
const poll = 300_000;
const day = 86_400_000;
const catalogue: Catalogue = {
  sites: Array.from({ length: 10 }, (_, i) => ({
    id: String(i),
    name: "Site " + i,
    brand: "Test",
    address: "1 Road",
    suburb: "Brisbane",
    postcode: "4000",
    lat: -27.5,
    lng: 153,
  })),
  fuels: { "1": "E10", "2": "U91" },
};
const prices: Quote[] = catalogue.sites.map(({ id }) => ({
  siteId: id,
  grade: "E10",
  tenths: 1659,
  reportedAt: start - 1,
}));

function database(t: TestContext) {
  const dir = mkdtempSync(".fuel-store-test-");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return join(dir, "nested", "prices.sqlite");
}

function feed(batch: Quote[] = prices): Feed {
  return { catalogue: async () => catalogue, prices: async () => batch };
}

function eventCount(file: string) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    assert.equal(db.prepare("PRAGMA journal_mode").get()?.journal_mode, "wal");
    return db.prepare("SELECT count(*) AS n FROM price_events").get()?.n;
  } finally {
    db.close();
  }
}

test("reads do not initialise the store and demo and QLD never mix", async (t) => {
  const file = database(t);
  assert.equal(readSnapshot(file, "qld"), null);
  assert.equal(existsSync(file), false);
  assert.equal(await sync(file, "demo", feed(), start), "updated");
  assert.equal(readSnapshot(file, "qld"), null);
  const other = prices.map((q) => ({ ...q, tenths: 1879 }));
  assert.equal(await sync(file, "qld", feed(other), start), "updated");
  assert.deepEqual(readSnapshot(file, "demo")?.quotes, prices);
  assert.deepEqual(readSnapshot(file, "qld")?.quotes, other);
  assert.equal(eventCount(file), 20);
});

test("a busy or restarted worker cannot repeat calls and an expired owner cannot publish", async (t) => {
  const file = database(t);
  let resume!: (quotes: Quote[]) => void;
  const slow = new Promise<Quote[]>((resolve) => {
    resume = resolve;
  });
  let calls = 0;
  const worker: Feed = {
    catalogue: async () => catalogue,
    prices: async () => (++calls === 1 ? slow : prices),
  };
  const first = sync(file, "qld", worker, start);
  assert.equal(await sync(file, "qld", worker, start), "skipped");
  assert.equal(calls, 1);
  assert.equal(readSnapshot(file, "qld"), null);
  assert.equal(await sync(file, "qld", worker, start + 289_999), "skipped");
  assert.equal(await sync(file, "qld", worker, start + 290_000), "updated");
  resume(prices.map((q) => ({ ...q, tenths: 1779, reportedAt: start })));
  assert.equal(await first, "skipped");
  assert.equal(calls, 2);
  assert.deepEqual(readSnapshot(file, "qld")?.quotes, prices);
  assert.equal(eventCount(file), 10);
});

test("even after a slow catalogue, price calls stay at least one minute apart", async (t) => {
  const file = database(t);
  t.mock.timers.enable({ apis: ["Date"], now: start });
  const worker = feed();
  worker.catalogue = async () => {
    t.mock.timers.tick(270_000);
    return catalogue;
  };
  assert.equal(await sync(file, "qld", worker), "updated");
  t.mock.timers.tick(59_999);
  assert.equal(await sync(file, "qld", worker), "skipped");
  t.mock.timers.tick(1);
  assert.equal(await sync(file, "qld", worker), "updated");
});

test("a missing regional product cannot silently disappear in a partial refresh", async (t) => {
  const file = database(t);
  const worker: Feed = {
    catalogue: async () => ({ ...catalogue, fuels: { ...catalogue.fuels, "7": "Opal" } }),
    prices: async () => [...prices, { ...prices[0], grade: "Opal" }],
  };
  await sync(file, "qld", worker, start);
  const original = readSnapshot(file, "qld");
  await assert.rejects(sync(file, "qld", feed(), start + poll), /coverage/);
  assert.deepEqual(readSnapshot(file, "qld"), original);
});

test("an existing demo picks up an expanded bundled catalogue on the next tick", async (t) => {
  const file = database(t);
  const simulation = { firstDay: 0, fast: false };
  await sync(file, "demo", { ...feed(), simulation }, start);
  const expanded: Feed = {
    simulation,
    catalogue: async () => ({
      sites: [...catalogue.sites, { ...catalogue.sites[0], id: "100", lat: -16.9, lng: 145.8 }],
      fuels: { ...catalogue.fuels, "7": "Diesel" },
    }),
    prices: async () => [...prices, { ...prices[0], siteId: "100", grade: "Diesel" }],
  };
  await sync(file, "demo", expanded, start + poll);
  const updated = readSnapshot(file, "demo")!;
  assert.equal(updated.simDay, 1);
  assert.equal(updated.sites.length, catalogue.sites.length + 1);
  assert.equal(updated.quotes.at(-1)?.grade, "Diesel");
});

test("a price failure retains the daily catalogue but never publishes a partial refresh", async (t) => {
  const file = database(t);
  let requests = 0;
  const refresh: Feed = {
    catalogue: async () => {
      requests++;
      return {
        ...catalogue,
        sites: catalogue.sites.map((s) => ({ ...s, name: "Version " + requests })),
      };
    },
    prices: async () => {
      throw new Error("HTTP 401");
    },
  };
  await assert.rejects(sync(file, "qld", refresh, start), /HTTP 401/);
  assert.equal(readSnapshot(file, "qld"), null);
  assert.equal(await sync(file, "qld", refresh, start + 1), "skipped");
  const success = { ...refresh, prices: feed().prices };
  await sync(file, "qld", success, start + poll);
  assert.equal(requests, 1);
  const original = readSnapshot(file, "qld")!;
  assert.equal(original.catalogueAt, start);
  assert.equal(original.checkedAt, start + poll);
  assert.equal(original.sites[0].name, "Version 1");
  await assert.rejects(sync(file, "qld", refresh, start + day), /HTTP 401/);
  assert.deepEqual(readSnapshot(file, "qld"), original);
  await sync(file, "qld", success, start + day + poll);
  assert.equal(requests, 2);
  const updated = readSnapshot(file, "qld")!;
  assert.equal(updated.sites[0].name, "Version 2");
  assert.equal(updated.catalogueAt, start + day);
  assert.equal(eventCount(file), 10);

  const offline: Feed = {
    catalogue: async () => {
      throw new Error("offline");
    },
    prices: async () => assert.fail("expired catalogue must not be used"),
  };
  await assert.rejects(sync(file, "qld", offline, start + 2 * day), /offline/);
  assert.deepEqual(readSnapshot(file, "qld"), updated);
});

test("the latest report wins, unavailable fuel replaces the price and missing keys are omitted", async (t) => {
  const file = database(t);
  await sync(file, "qld", feed(), start);
  const unavailable = { ...prices[0], tenths: null, reportedAt: start + 1 };
  const earlier = { ...prices[0], tenths: 1559, reportedAt: start };
  const batch = [unavailable, earlier, unavailable, ...prices.slice(0, 9)];
  await sync(file, "qld", feed(batch), start + poll);
  assert.deepEqual(readSnapshot(file, "qld")?.quotes, [unavailable, ...prices.slice(1, 9)]);
  assert.equal(eventCount(file), 12);
  await sync(file, "qld", feed(batch), start + 2 * poll);
  assert.equal(eventCount(file), 12);
  const restocked = { ...prices[0], reportedAt: start + 2 };
  await sync(file, "qld", feed([restocked, ...prices.slice(1)]), start + 3 * poll);
  assert.equal(readSnapshot(file, "qld")?.quotes[0].tenths, 1659);
  assert.equal(eventCount(file), 13);
});

test("empty or truncated results and conflicting history leave the snapshot and events intact", async (t) => {
  const file = database(t);
  const both = [...prices, { ...prices[0], grade: "U91" as const }];
  await sync(file, "qld", feed(both), start);
  const original = readSnapshot(file, "qld");
  const next = { ...prices[0], reportedAt: start + 1 };
  const invalid = [
    [],
    both.slice(2),
    prices,
    [...both, { ...prices[0], tenths: 1799 }],
    [...both, { ...next, tenths: 9999 }],
    [...both, { ...next, siteId: "not-in-catalogue" }],
    [...both, { ...next, reportedAt: NaN }],
    [next, { ...prices[1], reportedAt: start - 2 }, ...both.slice(2)],
    [next, { ...prices[1], tenths: null }, ...both.slice(2)],
  ];
  for (const [index, batch] of invalid.entries()) {
    await assert.rejects(sync(file, "qld", feed(batch), start + (index + 1) * poll));
    assert.deepEqual(readSnapshot(file, "qld"), original);
    assert.equal(eventCount(file), both.length);
  }
  const incomplete = {
    ...feed(both),
    catalogue: async () => ({ ...catalogue, sites: catalogue.sites.slice(2) }),
  };
  await assert.rejects(sync(file, "qld", incomplete, start + day), /coverage/);
  assert.deepEqual(readSnapshot(file, "qld"), original);
});
