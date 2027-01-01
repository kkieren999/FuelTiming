import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { catalogueIndex, timestamp, inspectPrices, splitPayload, sync } from './worker.mjs';

const now = Date.now();
const when = new Date(now - 5000).toISOString();
const site = { S: 123, N: 'Test station', Lat: -27.5, Lng: 153, G3: 1 };
const fuel = { FuelId: 7, Name: 'Unleaded 91' };
const quote = { SiteId: 123, FuelId: 7, Price: 1699, TransactionDateUtc: when };
const TOKEN = '00000000-0000-4000-8000-000000000000'; // fictional test value

function makeDB() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
  function prepare(sql, params = []) {
    return {
      bind: (...args) => prepare(sql, args),
      run: async () => run(),
      first: async () => db.prepare(sql).get(...params),
      all: async () => ({ results: db.prepare(sql).all(...params) }),
      runSync: run,
    };
    function run() { const r = db.prepare(sql).run(...params); return { meta: { changes: Number(r.changes) } }; }
  }
  return { prepare, async batch(statements) {
    db.exec('BEGIN');
    try { const result = statements.map(s => s.runSync()); db.exec('COMMIT'); return result; }
    catch (e) { db.exec('ROLLBACK'); throw e; }
  }};
}

test('catalogue and quotes are validated; stockouts are not normal prices', () => {
  const c = catalogueIndex([site, { ...site, S: 999, G3: 2 }], [fuel]);
  assert.deepEqual(c, { sites: [123], fuels: [7] });
  const s = inspectPrices([quote, { ...quote, SiteId: 999 }, quote], c, now);
  assert.equal(s.count, 1); assert.equal(s.invalid, 1); assert.equal(s.stockouts, 0);
  assert.equal(inspectPrices([{ ...quote, Price: 9999 }], c, now).stockouts, 1);
  assert.throws(() => inspectPrices([quote, { ...quote, Price: 1800 }], c, now));
  assert.throws(() => inspectPrices([quote], c, now, 5));
  assert.throws(() => inspectPrices([{ ...quote, Price: 1 }], c, now));
});

test('timestamps without timezone are UTC, impossible dates rejected', () => {
  assert.equal(timestamp('2026-12-31 12:00:00'), Date.parse('2026-12-31T12:00:00Z'));
  assert.equal(timestamp('2026-02-30 12:00:00'), NaN);
});

test('split UTF-16 without splitting surrogate pairs', () => {
  const value = 'a'.repeat(249999) + '??' + 'z';
  const chunks = splitPayload(value);
  assert.equal(chunks.join(''), value);
  assert.doesNotMatch(chunks[0], /[\uD800-\uDBFF]$/);
});

test('successful first sync, poll lease and latest snapshot', async () => {
  const db = makeDB(), paths = [];
  const request = async (url, options) => {
    assert.equal(new URL(url).hostname, 'fppdirectapi-prod.fuelpricesqld.com.au');
    assert.equal(options.headers.Authorization, 'FPDAPI SubscriberToken=' + TOKEN);
    const p = new URL(url).pathname; paths.push(p);
    const payloads = {
      '/Subscriber/GetCountryBrands': { Brands: [{ BrandId: 1, Name: 'Test' }] },
      '/Subscriber/GetCountryGeographicRegions': { GeographicRegions: [{ GeoRegionLevel: 1, GeoRegionId: 2, Name: 'Test' }] },
      '/Subscriber/GetCountryFuelTypes': { Fuels: [fuel] },
      '/Subscriber/GetFullSiteDetails': { S: [site] },
      '/Price/GetSitesPrices': { SitePrices: [quote] },
    };
    return Response.json(payloads[p]);
  };
  assert.equal(await sync({ DB: db, QLD_FUEL_TOKEN: TOKEN }, now, request), 'ready');
  assert.equal(paths.length, 5);
  const status = await db.prepare('SELECT * FROM sync_status').first();
  assert.equal(status.state, 'ready'); assert.equal(status.price_count, 1); assert.equal(status.station_count, 1);
  assert.equal(await sync({ DB: db, QLD_FUEL_TOKEN: TOKEN }, now + 100, request), 'skipped');
  assert.equal(await sync({ DB: db, QLD_FUEL_TOKEN: TOKEN }, now + 300000, request), 'ready');
  assert.equal(paths.length, 6);
});

test('authentication failure stops automatic upstream calls', async () => {
  const db = makeDB(); let calls = 0;
  const request = async () => { calls++; return new Response('', { status: 401 }); };
  assert.equal(await sync({ DB: db, QLD_FUEL_TOKEN: TOKEN }, now, request), 'auth_error');
  assert.equal(calls, 4);
  assert.equal(await sync({ DB: db, QLD_FUEL_TOKEN: TOKEN }, now + 300000, request), 'skipped');
  assert.equal((await db.prepare('SELECT error_code FROM sync_status').first()).error_code, 'http_401');
});
