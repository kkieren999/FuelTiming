import type { Grade } from "../lib/types";

// Start the demo partway through a third upswing, after two training cycles.
export const DEMO_DAY = 79;
const PERIOD = 33;

/** Synthetic price in tenths of a cent per litre, or null for a stock-out.
 * Numeric station IDs seed the pattern so restarts and replays agree.
 */
export function cyclePrice(id: string, grade: Grade, day: number): number | null {
  const site = Number(id);
  if (!Number.isSafeInteger(site) || site < 0 || !Number.isSafeInteger(day) || day < 0) return null;

  // Occasional one- or two-day gaps, staggered across stations and grades.
  const stockDay = (site + day + (grade === "U91" ? 2 : 0)) % 97;
  if (stockDay < (site % 4 === 0 ? 2 : 1)) return null;

  // The first wave starts on day 9. Eleven groups move on successive days.
  const lag = site % 11;
  const shifted = day + PERIOD - 9 - lag;
  const cycle = Math.floor(shifted / PERIOD);
  const age = shifted % PERIOD;

  // Some low-cost sites hold steady. Others sit out an occasional wave.
  const discount = site % 13 < 2 ? 12 : 0;
  const gradeGap = grade === "U91" ? 2 + (site % 3) : 0;
  const floor = 157 + (site % 9) - discount + gradeGap;
  const variation = Math.floor(site / 11) + 3 * cycle;
  const smallRise = site % 13 === 0 || variation % 11 === 0;
  const rise = smallRise ? 6 : 36 + (variation % 13);

  // Cut prices every one to three days after the jump. Keep pump endings at .9¢.
  const interval = 1 + Math.floor((site % 7) / 3);
  const lastCut = age - (age % interval);
  const price = floor + Math.floor((rise * (PERIOD - lastCut)) / PERIOD);
  return 10 * price + 9;
}
