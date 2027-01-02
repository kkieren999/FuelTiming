import { defaultStation, type MapSite } from "./board";
import { isLockActive, offers, quote, type FuelLock } from "./discounts";
import { cost } from "./replay";
import { isFuel, type Fuel } from "./fuels";

// The demo and historical replay have independent choices and clocks.
export const demoKey = "fueltiming.demo.v1";

export const FORECAST_PERIODS = [1, 2, 3, 4, 5] as const;
export type ForecastDays = typeof FORECAST_PERIODS[number];
export const DEFAULT_FORECAST_DAYS: ForecastDays = 3;
export function normalizeForecastDays(value: unknown): ForecastDays {
  return FORECAST_PERIODS.find(day => day === value) ?? DEFAULT_FORECAST_DAYS;
}

export type Preferences = {
  // null means the user explicitly cleared their dashboard favourite.
  primary: string | null;
  grade: Fuel;
  litres: number;
  minimum: number;
  enabled: string[];
  lock: FuelLock | null;
  home: string;
  work: string;
  // Display preference only; never a confirmed safe waiting limit.
  forecastDays?: ForecastDays;
};

export const initialPreferences: Preferences = {
  primary: defaultStation,
  grade: "E10",
  litres: 45,
  minimum: 2,
  enabled: [],
  lock: null,
  home: "",
  work: "",
  forecastDays: DEFAULT_FORECAST_DAYS,
};

export function loadPreferences(raw: string | null): Preferences {
  const fallback = initialPreferences;
  if (!raw) return fallback;
  const id = (v: unknown): v is string => typeof v === "string" && /^\d{1,15}$/.test(v);
  const suburb = (v: unknown) => (typeof v === "string" ? v.slice(0, 60) : "");
  try {
    const p = JSON.parse(raw) as Preferences;
    const lock = p.lock;
    return {
      primary: p.primary === null || id(p.primary) ? p.primary : defaultStation,
      grade: isFuel(p.grade) ? p.grade : "E10",
      litres: Number.isInteger(p.litres) && p.litres >= 5 && p.litres <= 100 ? p.litres : 45,
      minimum: Number.isInteger(p.minimum) && p.minimum >= 0 && p.minimum <= 20 ? p.minimum : 2,
      enabled: offers
        .filter((o) => Array.isArray(p.enabled) && p.enabled.includes(o.id))
        .map((o) => o.id),
      lock:
        lock &&
        isFuel(lock.grade) &&
        isLockActive(lock, lock.grade, lock.start) &&
        lock.price <= 350
          ? lock
          : null,
      home: suburb(p.home),
      work: suburb(p.work),
      forecastDays: normalizeForecastDays(p.forecastDays),
    };
  } catch {
    return fallback;
  }
}

export function fillQuote(
  site: Pick<MapSite, "name" | "brand" | "tenths">,
  p: Preferences,
  date: string,
) {
  if (site.tenths === null) return null;
  const offer = quote(site, p.grade, site.tenths / 10, p.litres, date, p.enabled, p.lock);
  return { ...offer, total: cost(offer.price, p.litres) };
}

export function alternative(
  sites: MapSite[],
  current: string,
  p: Preferences,
  date: string,
  total: number,
) {
  if (!p.enabled.length && !p.lock) return null;
  let best: { site: MapSite; saving: number; offer: string } | null = null;
  for (const site of sites) {
    if (site.id === current || site.km === null || site.km > 5) continue;
    const deal = fillQuote(site, p, date);
    if (!deal?.offer) continue;
    const saving = Math.round((total - deal.total) * 100) / 100;
    if (saving > 0 && saving >= p.minimum && (!best || best.saving < saving)) {
      best = { site, saving, offer: deal.offer };
    }
  }
  return best;
}
