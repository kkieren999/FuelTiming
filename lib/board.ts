import type { LivePrediction, LearningStatus } from "./live-forecast";
import type { Phase6Forecast } from "./phase6";
import type { Timing } from "./predictions";
import type { Fuel } from "./fuels";

// Only the demo dashboard may request the wider sample and price history.
export const defaultStation = "61401545";
export const radii = [2, 5, 10, 25];
export type Filters = {
  station: string;
  grade: Fuel;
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
export type MapSite = PriceRow & {
  lat: number;
  lng: number;
  suburb: string;
  postcode: string;
};
/** Daily closes in tenths of a cent per litre, ending at the current simulated day. */
export type CycleHistory = {
  day: number;
  market: (number | null)[];
  station: (number | null)[];
};
export type Board = {
  state: "ready";
  source: "demo" | "qld";
  grade: Fuel;
  checkedAt: number;
  validForMs: number;
  /** Current prices matched to a temporarily older, validated station directory. */
  catalogueDelayed?: boolean;
  selected: PriceRow | null;
  area: { count: number; low: number; median: number; high: number } | null;
  matches: number;
  rows: PriceRow[];
  notice: string;
  timing?: Timing;
  sites?: MapSite[];
  history?: CycleHistory;
  phase6?: Phase6Forecast;
  /** Browser-computed provisional prediction from current live quotes and real historical closes. */
  livePrediction?: LivePrediction;
  learning?: LearningStatus;
  combinedHistory?: CycleHistory;
};
export type Prices =
  Board | { state: "off" | "waiting" | "unavailable" | "invalid" | "stale"; checkedAt?: number };
