import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { Grade, Market } from "../lib/types";
import { cyclePrice, DEMO_DAY } from "../server/cycle";
import { settle } from "../server/results";
import { medianClose } from "../server/series";
import { derive, inBrisbane } from "../server/signals";
import { CYCLE_DAYS, type Tape } from "./board";

export type { Tape } from "./board";

/** Generate once at build time from the same site coverage and synthetic cycle as demoFeed. */
export function buildTape(): Tape {
  const archive: Market = JSON.parse(gunzipSync(readFileSync("data/brisbane.json.gz")).toString());
  const stations = archive.stations.filter(inBrisbane);
  const sites = stations.map(({ prices: _, ...site }) => site);
  const indices = new Map(sites.map((site, i) => [site.id, i]));
  const last = DEMO_DAY + CYCLE_DAYS - 1;
  const signals: Tape["signals"] = [];
  const keys = new Map<string, number>();

  function buildGrade(grade: Grade): Tape[Grade] {
    const offered = stations.flatMap((s, i) =>
      s.prices[grade].some((p) => p !== null) ? [i] : [],
    );
    const frames = Array.from({ length: last + 1 }, (_, day) => ({
      day,
      quotes: offered.map((i) => ({
        siteId: sites[i].id,
        grade,
        tenths: cyclePrice(sites[i].id, grade, day),
        reportedAt: day * 300_000,
      })),
    }));
    const decisions = derive(sites, frames, 0);
    const signalIndex = (d: (typeof decisions)[number]) => {
      const { action, reason, phase, rising, observed } = d;
      const signal = { action, reason, phase, rising, observed };
      const key = JSON.stringify(signal);
      const found = keys.get(key);
      if (found !== undefined) return found;
      const id = signals.push(signal) - 1;
      keys.set(key, id);
      return id;
    };
    const days = Array.from({ length: CYCLE_DAYS }, () =>
      Array<number | null>(sites.length).fill(null),
    );
    for (const d of decisions) {
      if (d.day >= DEMO_DAY) days[d.day - DEMO_DAY][indices.get(d.siteId)!] = signalIndex(d);
    }
    const alerts: Tape[Grade]["alerts"] = settle(decisions, frames, last)
      .sort((a, b) => b.day - a.day || a.siteId.localeCompare(b.siteId))
      .map((d) => [
        d.day,
        indices.get(d.siteId)!,
        signalIndex(d),
        { status: d.status, leadDays: d.leadDays, change: d.change },
      ]);
    return {
      offered,
      days,
      alerts,
      market: frames.map((frame) => medianClose(frame.quotes, grade)),
    };
  }

  return { sites, signals, E10: buildGrade("E10"), U91: buildGrade("U91") };
}
