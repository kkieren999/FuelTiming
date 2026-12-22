import type { Timing } from "./predictions";
import type { Grade } from "./types";

// Only the selected station, the local comparison and a short list go to the browser.
export const defaultStation = "61401545";
export const radii = [2, 5, 10, 25];
export type Filters = {
  station: string;
  grade: Grade;
  radius: number;
  sort: "price" | "distance";
  q: string;
};
export type PriceRow = {
  id: string;
  name: string;
  address: string;
  brand: string;
  km: number | null;
  tenths: number | null;
  reportedAt: number | null;
};
export type Board = {
  state: "ready";
  source: "demo" | "qld";
  grade: Grade;
  checkedAt: number;
  validForMs: number;
  selected: PriceRow | null;
  area: { count: number; low: number; median: number; high: number } | null;
  matches: number;
  rows: PriceRow[];
  notice: string;
  timing?: Timing;
};
export type Prices =
  Board | { state: "off" | "waiting" | "unavailable" | "invalid" | "stale"; checkedAt?: number };
