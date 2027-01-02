import type { Board, MapSite, PriceRow } from "./board";
import { fillQuote, type Preferences } from "./demo-preferences";
import { cost, distance } from "./replay";

export type Detour = { extraKm: number | null; extraMinutes: number | null };
export type TripPreferences = {
  following: string[];
  minimum: number | null;
  maxMinutes: number | null;
  consumption: number | null;
  /** Extra travel is relative to a specific usual stop, never the map centre. */
  detours: Record<string, Detour>;
};

export const defaultTrip: TripPreferences = {
  following: [], minimum: null, maxMinutes: null, consumption: null, detours: {},
};

export function loadTrip(raw: string | null): TripPreferences {
  if (!raw) return defaultTrip;
  const valid = (n: unknown, max: number, min = 0) =>
    typeof n === "number" && n >= min && n <= max ? n : null;
  try {
    const value = JSON.parse(raw);
    if (!value || typeof value !== "object") return defaultTrip;
    const ids = Array.isArray(value.following) ? value.following : [];
    const detours: TripPreferences["detours"] = {};
    for (const [key, entry] of Object.entries(value.detours ?? {})) {
      if (!/^\d{1,15}:\d{1,15}$/.test(key) || !entry || typeof entry !== "object") continue;
      const extraKm = valid("extraKm" in entry ? entry.extraKm : null, 1000);
      const extraMinutes = valid("extraMinutes" in entry ? entry.extraMinutes : null, 1440);
      if (extraKm !== null || extraMinutes !== null) detours[key] = { extraKm, extraMinutes };
    }
    return {
      following: [...new Set<string>(ids.filter((id: unknown) => typeof id === "string" && /^\d{1,15}$/.test(id)))],
      minimum: valid(value.minimum, 100),
      maxMinutes: valid(value.maxMinutes, 1440),
      consumption: valid(value.consumption, 100, 0.1),
      detours,
    };
  } catch {
    return defaultTrip;
  }
}

export type ComparedStop = Detour & {
  site: MapSite;
  price: number;
  total: number;
  saving: number | null;
  discount: number;
  best: boolean;
};

export function travelCost(stop: Pick<ComparedStop, "price" | "extraKm">, trip: TripPreferences) {
  if (stop.extraKm === 0) return 0;
  if (stop.extraKm === null || trip.consumption === null) return null;
  return cost(stop.price, stop.extraKm * trip.consumption / 100);
}

export function compareStop(
  site: MapSite,
  base: PriceRow | null,
  prefs: Preferences,
  date: string,
  trip: TripPreferences,
): ComparedStop | null {
  const deal = fillQuote(site, prefs, date);
  if (!deal) return null;
  const baseline = base && fillQuote(base, prefs, date);
  const entry = base && trip.detours[base.id + ":" + site.id];
  const own = base?.id === site.id;
  const extraKm = own ? 0 : entry?.extraKm ?? null;
  const extraMinutes = own ? 0 : entry?.extraMinutes ?? null;
  const extra = travelCost({ price: deal.price, extraKm }, trip);
  const saving = baseline
    ? Math.round((baseline.total - deal.total - (extra ?? 0)) * 100) / 100
    : null;
  return {
    site, price: deal.price, total: deal.total, discount: deal.discount,
    extraKm, extraMinutes, saving, best: false,
  };
}

export function meetsLimits(stop: ComparedStop, trip: TripPreferences, prefs: Preferences) {
  return stop.saving !== null && stop.saving > 0 &&
    stop.saving >= (trip.minimum ?? prefs.minimum) &&
    (trip.maxMinutes === null || (stop.extraMinutes !== null && stop.extraMinutes <= trip.maxMinutes)) &&
    !(stop.extraKm && trip.consumption === null);
}

/** Sort on cents, keeping estimates that miss explicit limits below the baseline. */
export function valueOrder(a: ComparedStop, b: ComparedStop, baseId: string | undefined,
  trip: TripPreferences, prefs: Preferences) {
  const tier = (s: ComparedStop) =>
    meetsLimits(s, trip, prefs) ? 0 : s.site.id === baseId ? 1 : 2;
  const cents = (s: ComparedStop) => Math.round((s.total + (travelCost(s, trip) ?? 0)) * 100);
  return tier(a) - tier(b) || cents(a) - cents(b);
}

/** Stay local by default. Straight-line distance is never a substitute for a detour. */
export function bestStops(board: Board, prefs: Preferences, date: string, trip: TripPreferences): ComparedStop[] {
  const base = board.selected;
  if (!base || !board.sites || prefs.grade !== board.grade) return [];
  const origin = board.sites.find(s => s.id === base.id);
  const stops: ComparedStop[] = [];
  for (const site of board.sites) {
    const km = origin ? distance(origin, site) : site.km;
    if (site.id !== base.id && (km === null || km > 5) && !trip.detours[base.id + ":" + site.id]) continue;
    const stop = compareStop(site, base, prefs, date, trip);
    if (stop) stops.push(stop);
  }
  stops.sort((a, b) =>
    valueOrder(a, b, base.id, trip, prefs) ||
    (a.site.km ?? Infinity) - (b.site.km ?? Infinity) ||
    a.site.name.localeCompare(b.site.name) || a.site.id.localeCompare(b.site.id),
  );
  const current = stops.find(s => s.site.id === base.id);
  const result = stops.slice(0, 3);
  if (current && !result.includes(current)) result[2] = current;
  if (result[0] && current) result[0].best = true;
  return result;
}
