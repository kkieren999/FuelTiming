import { ALERT_DAYS, scoreAlerts } from "../lib/alerts";
import type { Outcome, Scorecard } from "../lib/predictions";
import type { Decision, Frame } from "./series";

type Result = Decision & Outcome;
type Alert = Decision & { action: "Fill up" | "Watch" };

// Only index the seven closes needed by each mature alert. Overlapping
// windows share lookups, and a missing day always leaves a gap.
function indexCloses(alerts: Alert[], frames: Frame[], through: number) {
  const closes = new Map<number, Map<string, number | null>>();
  for (const { day, grade, siteId } of alerts) {
    if (day + ALERT_DAYS > through) continue;
    const key = grade + ":" + siteId;
    for (let d = day + 1; d <= day + ALERT_DAYS; d++) {
      if (!closes.has(d)) closes.set(d, new Map());
      closes.get(d)!.set(key, null);
    }
  }
  for (const frame of frames) {
    const prices = closes.get(frame.day);
    if (!prices) continue;
    for (const { siteId, grade, tenths } of frame.quotes) {
      const key = grade + ":" + siteId;
      if (prices.has(key)) prices.set(key, tenths == null ? null : tenths / 10);
    }
  }
  return closes;
}

export function settle(decisions: Decision[], frames: Frame[], through: number): Result[] {
  const alerts = decisions.filter(
    (d): d is Alert => d.day <= through && (d.action === "Fill up" || d.action === "Watch"),
  );
  const closes = indexCloses(alerts, frames, through);
  return alerts.map((alert): Result => {
    const { day, siteId, grade, action, reason, tenths } = alert;
    if (day + ALERT_DAYS > through) {
      return { ...alert, status: "Pending", leadDays: null, change: null };
    }

    // Rebase to day zero so each call uses its own logged price, even when
    // a later correction to this close is visible in another alert's window.
    const prices: (number | null)[] = [tenths / 10];
    const key = grade + ":" + siteId;
    for (let d = day + 1; d <= day + ALERT_DAYS; d++) {
      prices.push(closes.get(d)!.get(key) ?? null);
    }
    const schedule = [{ day: 0, alert: { kind: action, reason } }];
    const [entry] = scoreAlerts(siteId, prices, schedule, ALERT_DAYS).entries;
    if (!entry) return { ...alert, status: "Incomplete", leadDays: null, change: null };
    return {
      ...alert,
      status: entry.hit ? "Hit" : "Miss",
      leadDays: entry.leadDays,
      change: Math.round(entry.savingsCpl * 10),
    };
  });
}

export function summarise(rows: Result[]): Scorecard {
  const fill = { hits: 0, scored: 0 };
  const watch = { hits: 0, scored: 0 };
  let pending = 0,
    incomplete = 0;
  for (const { action, status } of rows) {
    if (action !== "Fill up" && action !== "Watch") continue;
    if (status === "Pending") pending++;
    else if (status === "Incomplete") incomplete++;
    else {
      const tier = action === "Fill up" ? fill : watch;
      tier.scored++;
      if (status === "Hit") tier.hits++;
    }
  }
  const hits = fill.hits + watch.hits;
  return {
    total: pending + incomplete + fill.scored + watch.scored,
    pending,
    incomplete,
    fill,
    watch,
    retention: hits ? fill.hits / hits : null,
  };
}
