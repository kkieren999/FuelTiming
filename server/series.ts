import type { Quote } from "./feed";
import type { Fuel } from "../lib/fuels";

export type { Decision } from "../lib/predictions";
export type Frame = { day: number; quotes: Quote[] };

export const chartStart = (day: number) => Math.max(0, day - 89);

/** Unweighted median of the supplied region and grade, ignoring stock-outs. */
export function medianClose(quotes: Quote[], grade: Fuel): number | null {
  const values = quotes
    .filter((q) => q.grade === grade && q.tenths !== null)
    .map((q) => q.tenths!)
    .sort((a, b) => a - b);
  const n = values.length;
  return n ? (values[Math.floor((n - 1) / 2)] + values[Math.floor(n / 2)]) / 2 : null;
}
