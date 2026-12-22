import type { Grade, Market, Station } from "./types";
import { quote, offers, isLockActive, type FuelLock } from "./discounts";

export type Vehicle = { name: string; capacity: number; litres: number; grade: Grade };
export type Settings = {
  date: string;
  station: string;
  favourite: string[];
  enabled: string[];
  lock: FuelLock | null;
  vehicles: Vehicle[];
  active: number;
};
export const storageKey = "fueltiming.v1";
const dayMs = 86_400_000;
export function dateAt(start: string, day: number) {
  return new Date(Date.parse(start) + day * dayMs).toISOString().slice(0, 10);
}
export function indexOfDate(start: string, date: string) {
  return Math.round((Date.parse(date) - Date.parse(start)) / dayMs);
}
export function formatDate(iso: string, year = true) {
  return new Date(iso).toLocaleDateString("en-AU", {
    day: "numeric",
    month: "short",
    year: year ? "numeric" : undefined,
    timeZone: "UTC",
  });
}
export function money(amount: number) {
  return amount.toLocaleString("en-AU", { style: "currency", currency: "AUD" });
}
export function cost(price: number, litres: number) {
  return Math.round((Math.round(price * 10) * litres) / 10) / 100;
}
export function toggle(list: string[], value: string) {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}
export function defaults(m: Market): Settings {
  const station = m.stations.find((s) => s.id === "61401545") ?? m.stations[0];
  return {
    date: m.end,
    station: station.id,
    favourite: [station.id],
    enabled: [],
    lock: null,
    vehicles: [{ name: "My car", capacity: 55, litres: 45, grade: "E10" }],
    active: 0,
  };
}
export function restore(m: Market, raw: string | null): Settings {
  const base = defaults(m);
  if (!raw) return base;
  try {
    const saved = JSON.parse(raw) as Settings;
    const grade = (value: unknown) => value === "E10" || value === "U91";
    const ids = new Set(m.stations.map((s) => s.id));
    if (
      !Number.isInteger(saved.active) ||
      !Array.isArray(saved.vehicles) ||
      !saved.vehicles[saved.active] ||
      !saved.vehicles.every(
        (v) =>
          typeof v.name === "string" &&
          v.name.trim().length > 0 &&
          grade(v.grade) &&
          Number.isInteger(v.capacity) &&
          v.capacity <= 100 &&
          v.capacity >= 5 &&
          Number.isInteger(v.litres) &&
          v.litres <= v.capacity &&
          v.litres >= 5,
      )
    )
      return base;
    const lock = saved.lock;
    return {
      vehicles: saved.vehicles,
      active: saved.active,
      station: ids.has(saved.station) ? saved.station : base.station,
      favourite: saved.favourite.filter((id) => ids.has(id)),
      date:
        saved.date >= m.start &&
        saved.date <= m.end &&
        dateAt(m.start, indexOfDate(m.start, saved.date)) === saved.date
          ? saved.date
          : m.end,
      lock:
        lock && grade(lock.grade) && isLockActive(lock, lock.grade, lock.start) && lock.price <= 350
          ? lock
          : null,
      enabled: saved.enabled.filter((id) => offers.some((o) => o.id === id)),
    };
  } catch {
    return base;
  }
}
type Point = Pick<Station, "lat" | "lng">;
export function distance(a: Point, b: Point) {
  const r = Math.PI / 180;
  const h =
    Math.sin(((a.lat - b.lat) * r) / 2) ** 2 +
    Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((a.lng - b.lng) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}
export function compareStations(m: Market, settings: Settings, center: Station) {
  const v = settings.vehicles[settings.active];
  const index = indexOfDate(m.start, settings.date);
  return m.stations.map((station) => {
    const pump = station.prices[v.grade][index];
    const deal =
      pump == null
        ? null
        : quote(station, v.grade, pump, v.litres, settings.date, settings.enabled, settings.lock);
    return { station, pump, deal, km: distance(center, station) };
  });
}
export type Row = ReturnType<typeof compareStations>[number];
export const byPrice = (a: Row, b: Row) =>
  (a.deal?.price ?? Infinity) - (b.deal?.price ?? Infinity) || a.km - b.km;
export const byDistance = (a: Row, b: Row) =>
  a.km - b.km || a.station.name.localeCompare(b.station.name);
