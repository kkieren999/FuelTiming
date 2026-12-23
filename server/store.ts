import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { ledgerSchema, track } from "./ledger";
import type { Catalogue, Feed, Quote, Snapshot, Source } from "./feed";

// Keep five-minute workers in step despite small variations in scheduling.
const RESERVATION = 290_000;
const MIN_PRICE_INTERVAL = 60_000;
const CATALOGUE_INTERVAL = 24 * 60 * 60_000 - 15_000;

// A catalogue can succeed independently of a price download. Keep that cache
// separate from the complete snapshot a reader can see in a single SELECT.
const schema = `
  PRAGMA busy_timeout = 5000;
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS sync_state (
    source TEXT PRIMARY KEY CHECK (source IN ('qld', 'demo')),
    owner TEXT NOT NULL,
    reserved_until INTEGER NOT NULL,
    catalogue_at INTEGER,
    catalogue TEXT,
    snapshot TEXT
  ) STRICT;
  CREATE TABLE IF NOT EXISTS price_events (
    source TEXT NOT NULL REFERENCES sync_state(source),
    site_id TEXT NOT NULL,
    grade TEXT NOT NULL,
    reported_at INTEGER NOT NULL,
    tenths INTEGER,
    observed_at INTEGER NOT NULL,
    PRIMARY KEY (source, site_id, grade, reported_at)
  ) STRICT, WITHOUT ROWID;
`;

export function readSnapshot(file: string, source: Source): Snapshot | null {
  if (!existsSync(file)) return null;
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    db.exec("PRAGMA busy_timeout = 5000");
    // A first-time writer may still be creating the schema.
    if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'sync_state'").get()) return null;
    const row = db.prepare("SELECT snapshot FROM sync_state WHERE source = ?").get(source);
    return typeof row?.snapshot === "string" ? JSON.parse(row.snapshot) : null;
  } finally {
    db.close();
  }
}

// New sites must not mask a truncated download. Require at least 90% of
// previous IDs for the catalogue and 90% of previous sites for each grade.
function checkCoverage(previous: string[], current: Set<string>) {
  const retained = previous.filter((id) => current.has(id)).length;
  if (retained * 10 < previous.length * 9) throw new Error("Fuel feed coverage dropped");
}

function validateCatalogue(catalogue: Catalogue, previous?: Catalogue) {
  const ids = new Set(catalogue.sites.map((s) => s.id));
  const grades = new Set(Object.values(catalogue.fuels));
  if (!ids.size || ids.size !== catalogue.sites.length || ids.has("") || !grades.size) {
    throw new Error("Invalid fuel catalogue");
  }
  if (previous) {
    checkCoverage(
      previous.sites.map((s) => s.id),
      ids,
    );
    checkCoverage([...new Set(Object.values(previous.fuels))], grades);
  }
}

function currentQuotes(catalogue: Catalogue, batch: Quote[], previous?: Snapshot) {
  const sites = new Set(catalogue.sites.map((s) => s.id));
  const grades = new Set(Object.values(catalogue.fuels));
  const latest = new Map<string, Quote>();
  if (!batch.length) throw new Error("Empty fuel price batch");
  for (const quote of batch) {
    const { grade, siteId, tenths, reportedAt } = quote;
    if (
      !sites.has(siteId) ||
      !grades.has(grade) ||
      !Number.isSafeInteger(reportedAt) ||
      reportedAt < 0 ||
      (tenths !== null && (!Number.isSafeInteger(tenths) || tenths < 500 || tenths > 5000))
    ) {
      throw new Error("Invalid fuel price report");
    }
    const key = grade + ":" + siteId;
    const prior = latest.get(key);
    if (!prior || reportedAt > prior.reportedAt) latest.set(key, quote);
  }
  // Omitted prices disappear rather than inheriting a previous price. A null
  // quote is an explicit stock-out, which counts towards reporting coverage.
  const quotes = [...latest.values()];
  if (previous) {
    for (const grade of new Set(previous.quotes.map((q) => q.grade))) {
      const ids = (rows: Quote[]) => rows.filter((q) => q.grade === grade).map((q) => q.siteId);
      checkCoverage(ids(previous.quotes), new Set(ids(quotes)));
    }
  }
  return quotes;
}

function publish(
  db: DatabaseSync,
  source: Source,
  owner: string,
  snapshot: Snapshot,
  batch: Quote[],
  previous: Snapshot | undefined,
  fast: boolean,
) {
  db.exec("BEGIN IMMEDIATE");
  try {
    // A slow response cannot overwrite a replacement worker's result.
    const written = db
      .prepare(
        `UPDATE sync_state SET snapshot = ?
      WHERE source = ? AND owner = ? AND reserved_until > ?`,
      )
      .run(JSON.stringify(snapshot), source, owner, snapshot.checkedAt);
    if (written.changes) {
      const existing = db.prepare(`SELECT tenths FROM price_events
        WHERE source = ? AND site_id = ? AND grade = ? AND reported_at = ?`);
      const insert = db.prepare(`INSERT INTO price_events
        (source, site_id, grade, reported_at, tenths, observed_at) VALUES (?, ?, ?, ?, ?, ?)`);
      // Save every distinct report, including multiple changes in one batch.
      // The first time we observed each report is preserved for later replay.
      for (const q of batch) {
        const prior = existing.get(source, q.siteId, q.grade, q.reportedAt);
        if (prior) {
          if (prior.tenths !== q.tenths) throw new Error("Fuel price history conflict");
          continue;
        }
        insert.run(source, q.siteId, q.grade, q.reportedAt, q.tenths, snapshot.checkedAt);
      }
      // This also catches a stale quote for a site omitted in intervening polls.
      const newer = db.prepare(`SELECT 1 FROM price_events
        WHERE source = ? AND site_id = ? AND grade = ? AND reported_at > ? LIMIT 1`);
      for (const q of snapshot.quotes) {
        if (newer.get(source, q.siteId, q.grade, q.reportedAt)) {
          throw new Error("Fuel price timestamp regressed");
        }
      }
      track(db, source, snapshot, previous, fast);
    }
    db.exec("COMMIT");
    return written.changes ? "updated" : "skipped";
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export async function sync(
  file: string,
  source: Source,
  feed: Feed,
  now?: number,
): Promise<"updated" | "skipped"> {
  const clock = () => now ?? Date.now();
  if (source !== "demo" && feed.simulation)
    throw Error("Fuel simulation is restricted to demo storage");
  const fast = source === "demo" && feed.simulation?.fast === true;
  mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  try {
    db.exec(schema + ledgerSchema);
    const owner = randomUUID();
    const started = clock();
    // One atomic claim across processes. Leave the reservation in place even
    // after failure, so restarting a worker can't hammer the upstream API.
    const claim = db
      .prepare(
        `
      INSERT INTO sync_state (source, owner, reserved_until) VALUES (?, ?, ?)
      ON CONFLICT(source) DO UPDATE SET owner = excluded.owner, reserved_until = excluded.reserved_until
      WHERE sync_state.reserved_until <= ?
      RETURNING catalogue_at, catalogue, snapshot
    `,
      )
      .get(source, owner, started + (fast ? 9500 : RESERVATION), started);
    if (!claim) return "skipped";

    let catalogue: Catalogue | undefined =
      typeof claim.catalogue === "string" ? JSON.parse(claim.catalogue) : undefined;
    let catalogueAt = Number(claim.catalogue_at);
    // An offline fixture can gain products or sites between app releases.
    // Always read its bundled catalogue. Live upstream requests remain daily.
    if (!catalogue || feed.simulation || started - catalogueAt >= CATALOGUE_INTERVAL) {
      const fresh = await feed.catalogue();
      validateCatalogue(fresh, catalogue);
      catalogue = fresh;
      catalogueAt = clock();
      const saved = db
        .prepare(
          `UPDATE sync_state SET catalogue = ?, catalogue_at = ?
        WHERE source = ? AND owner = ?`,
        )
        .run(JSON.stringify(catalogue), catalogueAt, source, owner);
      if (!saved.changes) return "skipped";
    }

    // A slow catalogue request can use most of the reservation. Fence the
    // actual price request as well. No transaction spans a network call.
    const startPrices = clock();
    const held = db
      .prepare(
        `UPDATE sync_state SET reserved_until = max(reserved_until, ?)
      WHERE source = ? AND owner = ? AND reserved_until > ?`,
      )
      .run(startPrices + (fast ? 1000 : MIN_PRICE_INTERVAL), source, owner, startPrices);
    if (!held.changes) return "skipped";
    const previous = typeof claim.snapshot === "string" ? JSON.parse(claim.snapshot) : undefined;
    const simDay = feed.simulation
      ? previous?.simDay == null
        ? feed.simulation.firstDay
        : previous.simDay + 1
      : undefined;
    const batch = await feed.prices(catalogue, simDay);
    const quotes = currentQuotes(catalogue, batch, previous);
    const snapshot = { simDay, catalogueAt, checkedAt: clock(), sites: catalogue.sites, quotes };
    return publish(db, source, owner, snapshot, batch, previous, fast);
  } finally {
    db.close();
  }
}
