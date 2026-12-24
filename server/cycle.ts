import type { Fuel } from "../lib/fuels";

// Start the demo partway through a third upswing, after two training cycles.
export const DEMO_DAY = 79;
const PERIOD = 33;

/** Synthetic price in tenths of a cent per litre, or null for a stock-out.
 * Numeric station IDs seed the pattern so restarts and replays agree.
 */
export function cyclePrice(id: string, grade: Fuel, day: number): number | null {
  if (day < 0) return null;
  return syntheticClose(id, grade, day);
}

// Extend the very same generator backwards for causal research-feature warmup.
// Public demo quote/history functions still reject negative days.
export function syntheticClose(id: string, grade: Fuel, day: number): number | null {
  const site = Number(id);
  if (!Number.isSafeInteger(site) || site < 0 || !Number.isSafeInteger(day)) return null;
  const mod = (n: number, d: number) => ((n % d) + d) % d;

  // Occasional one- or two-day gaps, staggered across stations and grades.
  const stockDay = mod(site + day + stockOffset[grade], 97);
  if (stockDay < (site % 4 === 0 ? 2 : 1)) return null;

  // Flatter test series for non-petrol products. These are synthetic examples,
  // never forecasts or estimates of a regional price differential.
  if (grade === "Diesel" || grade === "PremiumDiesel" || grade === "LPG") {
    const base = grade === "LPG" ? 97 : grade === "Diesel" ? 181 : 189;
    const drift = Math.round(4 * Math.sin((day + (site % 13)) / 10));
    return 10 * (base + (site % 17) + drift) + 9;
  }

  // The first wave starts on day 9. Eleven groups move on successive days.
  const lag = site % 11;
  const shifted = day + PERIOD - 9 - lag;
  const cycle = Math.floor(shifted / PERIOD);
  const age = mod(shifted, PERIOD);

  // Some low-cost sites hold steady. Others sit out an occasional wave.
  const discount = site % 13 < 2 ? 12 : 0;
  const gradeGap = { E10: 0, U91: 2 + (site % 3), P95: 16, P98: 25, E85: -13, Opal: 9 }[grade];
  const floor = 157 + (site % 9) - discount + gradeGap;
  const variation = Math.floor(site / 11) + 3 * cycle;
  const smallRise = site % 13 === 0 || variation % 11 === 0;
  const rise = smallRise ? 6 : 36 + mod(variation, 13);

  // Cut prices every one to three days after the jump. Keep pump endings at .9¢.
  const interval = 1 + Math.floor((site % 7) / 3);
  const lastCut = age - (age % interval);
  const price = floor + Math.floor((rise * (PERIOD - lastCut)) / PERIOD);
  return 10 * price + 9;
}

const stockOffset: Record<Fuel, number> = {
  E10: 0,
  U91: 2,
  P95: 4,
  P98: 6,
  Diesel: 8,
  PremiumDiesel: 10,
  LPG: 12,
  E85: 14,
  Opal: 16,
};
