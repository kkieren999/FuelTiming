import { analyse } from "../lib/forecast";
import { isModelGrade } from "../lib/fuels";
import type { Classification } from "../lib/classify";
import type { Market, Station } from "../lib/types";
import type { Site } from "./feed";
import type { Decision, Frame } from "./series";

/** Match the geographic sample used to develop the historical model. */
export function inBrisbane(site: Site): boolean {
  return site.lat >= -27.6 && site.lat <= -27.35 && site.lng >= 152.92 && site.lng <= 153.16;
}

// These integers already label local calendar days, so no timezone offset is needed.
function dateLabel(day: number) {
  return new Date(day * 86_400_000).toISOString().slice(0, 10);
}

/** Replay only this source's observed closes. "from" limits output, never training. */
export function derive(
  sites: Site[],
  frames: Frame[],
  from: number,
  recorded?: Decision[],
): Decision[] {
  if (!frames.length) return [];
  const ordered = frames.slice().sort((a, b) => a.day - b.day);
  const start = ordered[0].day;
  const end = ordered[ordered.length - 1].day;
  if (from > end) return [];

  // Use offsets from the first supplied day. Missing frames, unreported grades
  // and stock-outs must all break consecutive histories in the forecast engine.
  const blank = () => Array<number | null>(end - start + 1).fill(null);
  const byId = new Map<string, Station>();
  for (const site of sites) {
    if (inBrisbane(site)) byId.set(site.id, { ...site, prices: { E10: blank(), U91: blank() } });
  }
  if (!byId.size) return [];
  for (const { day, quotes } of ordered) {
    for (const { siteId, grade, tenths } of quotes) {
      const station = byId.get(siteId);
      if (!station || !isModelGrade(grade) || tenths === null) continue;
      if (!Number.isInteger(tenths) || tenths < 500 || tenths > 5000) continue;
      station.prices[grade][day - start] = tenths / 10;
    }
  }

  const market: Market = {
    start: dateLabel(start),
    end: dateLabel(end),
    stations: [...byId.values()],
  };
  const decisions: Decision[] = [];
  for (const grade of ["E10", "U91"] as const) {
    const recent = recorded && new Map<string, { day: number; alert: Classification }>();
    for (const d of recorded ?? []) {
      if (d.grade !== grade || (d.action !== "Watch" && d.action !== "Fill up")) continue;
      recent!.set(d.siteId, { day: d.day - start, alert: { kind: d.action, reason: d.reason } });
    }
    analyse(market, grade, recent).forEachForecast(
      from - start,
      end - start,
      (id, index, outlook, price) => {
        decisions.push({
          day: start + index,
          siteId: id,
          grade,
          tenths: Math.round(price * 10),
          action: outlook.action === "Buy" ? "Fill up" : outlook.action,
          reason: outlook.reasons.join(" "),
          phase: outlook.phase,
          rising: outlook.rising,
          observed: outlook.observed,
        });
      },
    );
  }
  return decisions.sort((a, b) => a.day - b.day);
}
