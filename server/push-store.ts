import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { DEMO_DAY } from "./cycle";
import type { Snapshot } from "./feed";
import { inBrisbane } from "./signals";
import type { Payload, Preference, Send, Subscription } from "./push-types";

// This store shares the demo worker's private file. A delivery key survives
// preference changes and opt-out, without retaining the endpoint itself.
const schema = `
  CREATE TABLE IF NOT EXISTS push_subscriptions (
    id INTEGER PRIMARY KEY AUTOINCREMENT, endpoint TEXT NOT NULL UNIQUE,
    p256dh TEXT NOT NULL, auth TEXT NOT NULL, station TEXT NOT NULL,
    grade TEXT NOT NULL, watch INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS push_deliveries (
    message TEXT PRIMARY KEY, expires INTEGER NOT NULL,
    attempts INTEGER NOT NULL, retry_at INTEGER
  ) STRICT;
  CREATE INDEX IF NOT EXISTS push_expiry ON push_deliveries(expires);
`;
const owner = "endpoint=? AND p256dh=? AND auth=?";
const identity = (s: Subscription) => [s.endpoint, s.keys.p256dh, s.keys.auth];
const message = (endpoint: string, tag: string) =>
  createHash("sha256")
    .update(JSON.stringify([endpoint, tag]))
    .digest("hex");

function open(file: string) {
  if (!existsSync(file)) return null;
  const db = new DatabaseSync(file);
  try {
    db.exec("PRAGMA busy_timeout=5000");
    if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE name='forecast_current'").get()) {
      db.close();
      return null;
    }
    db.exec(schema);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

function transaction<T>(db: DatabaseSync, operation: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = operation();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

function access<T>(file: string, operation: (db: DatabaseSync) => T): T | null {
  const db = open(file);
  if (!db) return null;
  try {
    return transaction(db, () => operation(db));
  } finally {
    db.close();
  }
}

function snapshot(db: DatabaseSync): Snapshot | null {
  const data = db.prepare("SELECT snapshot FROM sync_state WHERE source='demo'").get()?.snapshot;
  return typeof data === "string" ? JSON.parse(data) : null;
}

export function stationName(file: string, id: string): string | null {
  return access(file, (db) => snapshot(db)?.sites.find((s) => s.id === id)?.name ?? null);
}

function read(db: DatabaseSync, sub: Subscription) {
  const row = db
    .prepare(`SELECT id,station,grade,watch FROM push_subscriptions WHERE ${owner}`)
    .get(...identity(sub));
  if (!row) return null;
  const pref: Preference = {
    station: String(row.station),
    grade: row.grade as Preference["grade"],
    watch: row.watch === 1,
  };
  return { id: Number(row.id), pref };
}

export function preference(file: string, sub: Subscription): Preference | null {
  return access(file, (db) => read(db, sub)?.pref ?? null);
}

export function save(file: string, sub: Subscription, pref: Preference, now = Date.now()): boolean {
  return (
    access(file, (db) => {
      const { station, grade, watch } = pref;
      const live = snapshot(db);
      if (
        !live ||
        live.simDay == null ||
        live.checkedAt > now ||
        typeof watch !== "boolean" ||
        (grade !== "E10" && grade !== "U91") ||
        !live.sites.some((s) => s.id === station && inBrisbane(s)) ||
        !live.quotes.some((q) => q.siteId === station && q.grade === grade)
      )
        return false;
      if (read(db, sub)) {
        db.prepare(`UPDATE push_subscriptions SET station=?,grade=?,watch=? WHERE ${owner}`).run(
          station,
          grade,
          Number(watch),
          ...identity(sub),
        );
        return true;
      }
      const inserted = db
        .prepare(
          `INSERT INTO push_subscriptions(endpoint,p256dh,auth,station,grade,watch)
      SELECT ?,?,?,?,?,? WHERE (SELECT count(*) FROM push_subscriptions)<500
      ON CONFLICT(endpoint) DO NOTHING`,
        )
        .run(...identity(sub), station, grade, Number(watch));
      return inserted.changes === 1;
    }) ?? false
  );
}

export function remove(file: string, sub: Subscription): void {
  access(file, (db) =>
    db.prepare(`DELETE FROM push_subscriptions WHERE ${owner}`).run(...identity(sub)),
  );
}

// An old in-flight send must not delete a later re-registration.
function retire(db: DatabaseSync, id: number, sub: Subscription) {
  db.prepare(`DELETE FROM push_subscriptions WHERE id=? AND ${owner}`).run(id, ...identity(sub));
}

// Commit before I/O. A claim is final unless a transient failure explicitly
// reopens it. A worker crash cannot blindly replay a possibly accepted push.
function claim(db: DatabaseSync, key: string, now: number, expires: number) {
  const row = db
    .prepare(
      `INSERT INTO push_deliveries(message,expires,attempts) VALUES (?,?,1)
    ON CONFLICT(message) DO UPDATE SET attempts=attempts+1,retry_at=NULL
    WHERE attempts<3 AND retry_at<=? RETURNING attempts`,
    )
    .get(key, expires, now);
  return Number(row?.attempts ?? 0);
}

async function deliver(send: Send, sub: Subscription, payload: Payload, ttl: number) {
  try {
    return await send(sub, payload, ttl);
  } catch {
    return 0; // Transport errors may contain the subscription URL.
  }
}

export async function testPush(
  file: string,
  sub: Subscription,
  send: Send,
  now = Date.now(),
): Promise<"accepted" | "missing" | "limited" | "failed"> {
  const job = access(file, (db) => {
    const record = read(db, sub);
    if (!record) return null;
    const { id, pref } = record;
    const name = snapshot(db)?.sites.find((s) => s.id === pref.station)?.name;
    if (!name) return null;
    db.prepare("DELETE FROM push_deliveries WHERE expires<=?").run(now);
    if (!claim(db, message(sub.endpoint, "test"), now, now + 30_000)) return "limited";
    return { id, name, station: pref.station, grade: pref.grade };
  });
  if (!job) return "missing";
  if (job === "limited") return job;
  const { station, grade, name } = job;
  const status = await deliver(
    send,
    sub,
    {
      title: "FuelTiming Demo · Test",
      body: `${name} · ${grade}. This is a test notification.`,
      tag: "test",
      station,
      grade,
    },
    30,
  );
  if (status === 404 || status === 410) access(file, (db) => retire(db, job.id, sub));
  return status >= 200 && status < 300 ? "accepted" : "failed";
}

export async function dispatch(file: string, send: Send, now?: number): Promise<void> {
  const db = open(file);
  if (!db) return;
  try {
    const clock = () => now ?? Date.now();
    const live = snapshot(db);
    if (!live || live.simDay == null || live.simDay < DEMO_DAY || live.checkedAt > clock()) return;
    const day = live.simDay;
    const names = new Map(live.sites.map((s) => [s.id, s.name]));
    const prices = new Map(live.quotes.map((q) => [q.siteId + "/" + q.grade, q.tenths]));
    db.prepare("DELETE FROM push_deliveries WHERE expires<=?").run(clock());

    // Recheck the current tick and consent as each send is claimed, including
    // when a new worker tick, preference change or unsubscribe occurs mid-batch.
    const eligible =
      db.prepare(`SELECT p.*,c.step_seconds,f.action,json_extract(f.decision,'$.tenths') AS price
      FROM push_subscriptions p JOIN forecast_current c ON c.source='demo'
      JOIN forecast_log f ON f.source=c.source AND f.day=c.day AND f.observed_at=c.checked_at
        AND f.site_id=p.station AND f.grade=p.grade
      WHERE p.id=? AND c.day=? AND c.checked_at=? AND c.step_seconds IN (10,300)
        AND f.status='Pending' AND (f.action='Fill up' OR (f.action='Watch' AND p.watch=1))`);
    const ids = db.prepare("SELECT id FROM push_subscriptions").all();
    const next = (id: number) =>
      transaction(db, () => {
        const row = eligible.get(id, day, live.checkedAt);
        if (!row) return;
        const step = Number(row.step_seconds);
        const expires = live.checkedAt + step * 1000;
        const at = clock();
        const ttl = Math.floor((expires - at) / 1000);
        const station = String(row.station);
        const grade = row.grade as Preference["grade"];
        const name = names.get(station);
        const price = prices.get(station + "/" + grade);
        if (ttl < 1 || ttl > step || !name || price == null || price !== row.price) return;
        const sub = {
          endpoint: String(row.endpoint),
          keys: { p256dh: String(row.p256dh), auth: String(row.auth) },
        };
        const tag = `demo-${station}-${grade}-${day}`;
        const key = message(sub.endpoint, tag);
        const attempt = claim(db, key, at, expires);
        if (!attempt) return;
        const payload: Payload = {
          title: `FuelTiming Demo · ${row.action}`,
          body: `${name} · ${grade} · ${(price / 10).toFixed(1)}¢/L · Day ${day + 1}`,
          tag,
          station,
          grade,
        };
        return { sub, payload, ttl, key, attempt, step };
      });

    const worker = async () => {
      while (ids.length) {
        const id = Number(ids.pop()!.id);
        const job = next(id);
        if (!job) continue;
        const { sub, payload, ttl, key, attempt, step } = job;
        const status = await deliver(send, sub, payload, ttl);
        if (status === 404 || status === 410) {
          retire(db, id, sub);
        } else if (
          attempt < 3 &&
          (status === 0 || status === 408 || status === 429 || status >= 500)
        ) {
          const retry = clock() + (step === 10 ? 2000 : 15_000) * attempt;
          db.prepare(
            "UPDATE push_deliveries SET retry_at=? WHERE message=? AND attempts=? AND expires>?",
          ).run(retry, key, attempt, retry);
        }
      }
    };
    // Keep the connection open until every in-flight worker has finished.
    const jobs = Array.from({ length: Math.min(ids.length, 8) }, worker);
    const results = await Promise.allSettled(jobs);
    if (results.some((r) => r.status === "rejected")) throw Error("Demo push storage error");
  } finally {
    db.close();
  }
}
