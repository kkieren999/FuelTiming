import { loadPhase6Replay } from "../server/phase6-replay";
import { fuels, isModelGrade, type Fuel } from "../lib/fuels";
import { loadCatalogue } from "../server/catalogue";
import { marketPrices } from "../server/demo-history";
import { cyclePrice, DEMO_DAY } from "../server/cycle";
import { settle } from "../server/results";
import { derive, inBrisbane } from "../server/signals";
import { CYCLE_DAYS, type Tape } from "./board";

export type { Tape } from "./board";

/** Generate once at build time from the same site coverage and synthetic cycle as demoFeed. */
export function buildTape(): Tape {
  const stations = loadCatalogue();
  const sites = stations.map(({ fuels: _, ...site }) => site);
  const indices = new Map(sites.map((site, i) => [site.id, i]));
  const last = DEMO_DAY + CYCLE_DAYS - 1;
  const signals: Tape["signals"] = [];
  const keys = new Map<string, number>();

  function buildGrade(grade: Fuel): Tape[Fuel] {
    const offered = stations.flatMap((s, i) => (s.fuels.includes(grade) ? [i] : []));
    const market = marketPrices(
      offered.map((i) => sites[i].id),
      grade,
      0,
      last,
    );
    if (!isModelGrade(grade)) return { offered, market, days: [], alerts: [] };
    const modelSites = offered.filter((i) => inBrisbane(sites[i]));
    const frames = Array.from({ length: last + 1 }, (_, day) => ({
      day,
      quotes: modelSites.map((i) => ({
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
    const days = Array.from({ length: CYCLE_DAYS }, (): Record<number, number> => ({}));
    for (const d of decisions) {
      if (d.day >= DEMO_DAY) days[d.day - DEMO_DAY][indices.get(d.siteId)!] = signalIndex(d);
    }
    const alerts: Tape[Fuel]["alerts"] = settle(decisions, frames, last)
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
      market,
    };
  }

  const series = Object.fromEntries(fuels.map((grade) => [grade, buildGrade(grade)])) as Record<
    Fuel,
    Tape[Fuel]
  >;
  return { sites, signals, ...series, phase6: { E10: loadPhase6Replay("E10"), U91: loadPhase6Replay("U91") } };
}
