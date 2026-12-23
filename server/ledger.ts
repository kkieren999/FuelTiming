import { DatabaseSync } from "node:sqlite";
import { ALERT_DAYS } from "../lib/alerts";
import type { CycleHistory } from "../lib/board";
import { isModelGrade, type Fuel } from "../lib/fuels";
import type { Decision, LoggedAlert, Outcome, Scorecard, Timing } from "../lib/predictions";
import type { Grade } from "../lib/types";
import { cyclePrice } from "./cycle";
import type { Snapshot, Source } from "./feed";
import { settle, summarise } from "./results";
import { chartStart, medianClose, type Frame } from "./series";
import { derive, inBrisbane } from "./signals";

const DAY = 86_400_000;
const AEST = 10 * 3_600_000;
const dayOf = (time: number) => Math.floor((time + AEST) / DAY);

// Each accepted close and its original decisions are append-only. Only the
// outcome columns of a pending alert can change when day seven closes.
export const ledgerSchema = `
  CREATE TABLE IF NOT EXISTS forecast_days (
    source TEXT NOT NULL, day INTEGER NOT NULL, quotes TEXT NOT NULL,
    PRIMARY KEY(source, day)
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS forecast_log (
    source TEXT NOT NULL, site_id TEXT NOT NULL, grade TEXT NOT NULL, day INTEGER NOT NULL,
    observed_at INTEGER NOT NULL, decision TEXT NOT NULL, action TEXT NOT NULL,
    status TEXT, lead_days INTEGER, change INTEGER, settled_at INTEGER,
    PRIMARY KEY(source, grade, site_id, day)
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS forecast_alerts ON forecast_log(source, grade, action, day DESC)
    WHERE status IS NOT NULL;
  CREATE TABLE IF NOT EXISTS forecast_current (
    source TEXT PRIMARY KEY, checked_at INTEGER NOT NULL, day INTEGER NOT NULL,
    step_seconds INTEGER, signals TEXT NOT NULL, totals TEXT NOT NULL
  ) STRICT;
`;

type Row = Record<string, unknown>;
const decision = (row: Row): Decision => JSON.parse(String(row.decision));
function result(row: Row): Decision & Outcome {
  return {
    ...decision(row),
    status: row.status as Outcome["status"],
    leadDays: row.lead_days as number | null,
    change: row.change as number | null,
  };
}

function frame(snapshot: Snapshot, day: number): Frame {
  const ids = new Set(snapshot.sites.filter(inBrisbane).map((s) => s.id));
  return { day, quotes: snapshot.quotes.filter((q) => ids.has(q.siteId) && isModelGrade(q.grade)) };
}

function record(db: DatabaseSync, source: Source, decisions: Decision[], at: number) {
  const insert = db.prepare(`INSERT INTO forecast_log
    (source,site_id,grade,day,observed_at,decision,action,status) VALUES (?,?,?,?,?,?,?,?)`);
  for (const d of decisions) {
    const alert = d.action === "Fill up" || d.action === "Watch";
    insert.run(
      source,
      d.siteId,
      d.grade,
      d.day,
      at,
      JSON.stringify(d),
      d.action,
      alert ? "Pending" : null,
    );
  }
}

function closeOut(db: DatabaseSync, source: Source, through: number, frames: Frame[], at: number) {
  const pending = db
    .prepare(
      `SELECT decision FROM forecast_log
    WHERE source=? AND status='Pending' AND day<=?`,
    )
    .all(source, through - ALERT_DAYS);
  const update = db.prepare(`UPDATE forecast_log SET status=?, lead_days=?, change=?, settled_at=?
    WHERE source=? AND grade=? AND site_id=? AND day=? AND status='Pending'`);
  for (const d of settle(pending.map(decision), frames, through)) {
    update.run(d.status, d.leadDays, d.change, at, source, d.grade, d.siteId, d.day);
  }
}

function totals(db: DatabaseSync, source: Source) {
  const rows = db.prepare(`SELECT decision,status,lead_days,change FROM forecast_log
    WHERE source=? AND grade=? AND status IS NOT NULL`);
  const forGrade = (grade: Grade) => summarise(rows.all(source, grade).map(result));
  return JSON.stringify({ E10: forGrade("E10"), U91: forGrade("U91") });
}

// Called inside the very same transaction as the accepted price snapshot. A
// failed refresh cannot advance the simulation, reserve an alert or mature it.
export function track(
  db: DatabaseSync,
  source: Source,
  live: Snapshot,
  previous: Snapshot | undefined,
  fast: boolean,
) {
  const demo = source === "demo";
  if (demo && live.simDay == null) return; // Storage-only fixture, no simulation clock.
  const day = demo ? live.simDay! : dayOf(live.checkedAt);
  const prior = db.prepare("SELECT * FROM forecast_current WHERE source=?").get(source);
  if (prior && day < Number(prior.day)) throw Error("Fuel forecast clock moved backwards");
  const frames: Frame[] = db
    .prepare("SELECT day, quotes FROM forecast_days WHERE source=? ORDER BY day")
    .all(source)
    .map((row) => ({ day: Number(row.day), quotes: JSON.parse(String(row.quotes)) }));
  const save = db.prepare("INSERT INTO forecast_days (source,day,quotes) VALUES (?,?,?)");
  const append = (value: Frame) => {
    save.run(source, value.day, JSON.stringify(value.quotes));
    frames.push(value);
  };
  const current = frame(live, day);
  const crossing = !prior || day > Number(prior.day);
  if (demo) {
    // Warm up only with synthetic closes generated by the same station model.
    // Use the feed's actual decoded quotes for every day after the warm-up.
    if (!prior) {
      for (let i = 0; i < day; i++) {
        append({
          day: i,
          quotes: current.quotes.map((q) => ({
            ...q,
            tenths: cyclePrice(q.siteId, q.grade, i),
            reportedAt: live.checkedAt - (day - i) * (fast ? 10_000 : 300_000),
          })),
        });
      }
    }
    append(current);
  } else if (crossing && prior && previous && previous.checkedAt === prior.checked_at) {
    // Freeze the previous preview, never the first quote of the following day.
    const priorDay = Number(prior.day);
    const midnight = (priorDay + 1) * DAY - AEST;
    if (midnight - previous.checkedAt < 30 * 60_000 && midnight - previous.catalogueAt < DAY) {
      append(frame(previous, priorDay));
      record(db, source, JSON.parse(String(prior.signals)), previous.checkedAt);
    }
  }
  const recorded = prior
    ? db
        .prepare(
          `SELECT decision FROM forecast_log
    WHERE source=? AND status IS NOT NULL AND day>=? AND day<? ORDER BY day`,
        )
        .all(source, day - 2, day)
        .map(decision)
    : undefined;
  const output = derive(
    live.sites,
    demo ? frames : [...frames, current],
    demo && !prior ? 0 : day,
    recorded,
  );
  if (demo) record(db, source, output, live.checkedAt);
  if (crossing) closeOut(db, source, demo ? day : day - 1, frames, live.checkedAt);
  const aggregate = crossing ? totals(db, source) : String(prior.totals);
  db.prepare(
    `INSERT OR REPLACE INTO forecast_current
    (source, checked_at, day, step_seconds, signals, totals) VALUES (?,?,?,?,?,?)`,
  ).run(
    source,
    live.checkedAt,
    day,
    demo ? (fast ? 10 : 300) : null,
    JSON.stringify(output.filter((d) => d.day === day)),
    aggregate,
  );
}

/** Read only committed demo closes up to the snapshot selected by readTiming().
 * Nulls preserve gaps in the chart, including a day when the site was out of stock.
 */
export function readDemoHistory(file: string, day: number, id: string, grade: Grade): CycleHistory {
  const first = chartStart(day);
  const market = Array<number | null>(day - first + 1).fill(null);
  const station = market.slice();
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    db.exec("PRAGMA busy_timeout=2000");
    const frames = db.prepare(
      "SELECT day, quotes FROM forecast_days WHERE source='demo' AND day BETWEEN ? AND ?",
    );
    for (const row of frames.iterate(first, day)) {
      const quotes: Frame["quotes"] = JSON.parse(String(row.quotes));
      const offset = Number(row.day) - first;
      market[offset] = medianClose(quotes, grade);
      station[offset] = quotes.find((q) => q.siteId === id && q.grade === grade)?.tenths ?? null;
    }
    return { day, market, station };
  } finally {
    db.close();
  }
}

export function readTiming(
  file: string,
  source: Source,
  snapshot: Snapshot,
  id: string,
  grade: Fuel,
): Timing | undefined {
  if (!isModelGrade(grade)) return;
  const selected = snapshot.sites.find((s) => s.id === id);
  if (!selected || !inBrisbane(selected)) return;
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    db.exec("PRAGMA busy_timeout=2000; BEGIN");
    if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE name='forecast_current'").get()) return;
    const state = db
      .prepare("SELECT * FROM forecast_current WHERE source=? AND checked_at=?")
      .get(source, snapshot.checkedAt);
    if (!state) return; // e.g. worker updated between the two reads
    const signals: Decision[] = JSON.parse(String(state.signals));
    const day = Number(state.day);
    const names = new Map(snapshot.sites.map((s) => [s.id, s.name]));
    const enrich = (row: Decision & Outcome): LoggedAlert => ({
      ...row,
      name: names.get(row.siteId) ?? "Former station",
    });
    const own = db
      .prepare(
        `SELECT * FROM forecast_log WHERE source=? AND grade=? AND site_id=?
      AND status IS NOT NULL ORDER BY day DESC`,
      )
      .all(source, grade, id)
      .map(result);
    const recent = db.prepare(`SELECT * FROM forecast_log WHERE source=? AND grade=? AND action=?
      AND status IS NOT NULL AND (status='Pending')=? ORDER BY day DESC,site_id LIMIT 4`);
    const alerts = ["Fill up", "Watch"]
      .flatMap((action) =>
        [1, 0].flatMap((pending) =>
          recent.all(source, grade, action, pending).map(result).map(enrich),
        ),
      )
      .sort((a, b) => b.day - a.day);
    const scores: Scorecard = JSON.parse(String(state.totals))[grade];
    return {
      day,
      through: source === "demo" ? day : day - 1,
      stepSeconds: state.step_seconds as number | null,
      current: signals.find((s) => s.grade === grade && s.siteId === id) ?? null,
      station: { scores: summarise(own), alerts: own.slice(0, 12).map(enrich) },
      sample: { scores, alerts },
    };
  } finally {
    db.close();
  }
}
