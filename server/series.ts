import type { Quote } from "./feed";
import type { Grade } from "../lib/types";

export type { Decision } from "../lib/predictions";
export type Frame = { day: number; quotes: Quote[] };

export const chartStart = (day: number) => Math.max(0, day - 89);

/** Same unweighted daily median as the forecast, ignoring stock-outs.
 * Both the ledger frames and the hosted tape already cover Brisbane only.
 */
export function medianClose(quotes: Quote[], grade: Grade): number | null {
  const values = quotes
    .filter((q) => q.grade === grade && q.tenths !== null)
    .map((q) => q.tenths!)
    .sort((a, b) => a - b);
  const n = values.length;
  return n ? (values[Math.floor((n - 1) / 2)] + values[Math.floor(n / 2)]) / 2 : null;
}
