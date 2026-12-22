import type { Classification } from "./classify";

export const ALERT_DAYS = 7;
export const RISE_CPL = 10;

export type AlertEntry = Classification & {
  stationId: string;
  day: number;
  hit: boolean;
  leadDays: number | null;
  savingsCpl: number;
};

type Scheduled = { day: number; alert: Classification };
type Price = number | null;

// Only this scorer can look beyond an alert's close. The schedule and the two
// labels have already been fixed, even where an outcome cannot be evaluated.
export function scoreAlerts(
  stationId: string,
  prices: Price[],
  schedule: Scheduled[],
  through: number,
  from = 0,
) {
  const entries: AlertEntry[] = [];
  for (const { day, alert } of schedule) {
    if (day + ALERT_DAYS > through) break;
    const base = prices[day];
    if (day < from || base == null) continue;
    let leadDays: number | null = null;
    let change: number | null = null;
    for (let lag = 1; lag <= ALERT_DAYS; lag++) {
      const close = prices[day + lag];
      if (close == null) {
        change = null;
        break;
      }
      change = Math.round(close * 10) - Math.round(base * 10);
      if (leadDays === null && change >= RISE_CPL * 10) leadDays = lag;
    }
    if (change != null)
      entries.push({
        stationId,
        day,
        ...alert,
        hit: leadDays !== null,
        leadDays,
        savingsCpl: change / 10,
      });
  }
  return summariseAlerts(entries);
}

function count(entries: AlertEntry[]) {
  const alerts = entries.length;
  const correct = entries.filter((e) => e.hit);
  const hits = correct.length;
  const leads = correct.map((e) => e.leadDays!).sort((a, b) => a - b);
  // Multiple alerts may match the same price change. Count it once per site.
  const rises = new Set(correct.map((e) => `${e.stationId}/${e.day + e.leadDays!}`)).size;
  return {
    alerts,
    hits,
    misses: alerts - hits,
    rises,
    precision: alerts ? hits / alerts : null,
    leadDays: hits ? (leads[Math.floor((hits - 1) / 2)] + leads[Math.floor(hits / 2)]) / 2 : null,
    savingsCpl: alerts
      ? entries.reduce((sum, e) => sum + Math.round(e.savingsCpl * 10), 0) / (10 * alerts)
      : null,
    cheaperMisses: entries.filter((e) => !e.hit && e.savingsCpl < 0).length,
    largeDrops: entries.filter((e) => e.savingsCpl <= -RISE_CPL).length,
  };
}

export function summariseAlerts(entries: AlertEntry[]) {
  const original = count(entries);
  const fill = count(entries.filter((e) => e.kind === "Fill up"));
  const watch = count(entries.filter((e) => e.kind === "Watch"));
  return {
    original,
    fill,
    watch,
    entries,
    retention: original.hits ? fill.hits / original.hits : null,
  };
}
export type AlertReport = ReturnType<typeof summariseAlerts>;
export type AlertCounts = AlertReport["original"];
