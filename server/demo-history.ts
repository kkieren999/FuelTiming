import type { CycleHistory } from "../lib/board";
import type { Fuel } from "../lib/fuels";
import { cyclePrice } from "./cycle";
import type { Quote, Site } from "./feed";
import { chartStart } from "./series";

// One price per reporting station. The phone Worker precomputes these medians
// once, while the local demo can regenerate any window from the same clock.
export function marketPrices(ids: string[], grade: Fuel, first: number, day: number) {
  return Array.from({ length: day - first + 1 }, (_, n) => {
    const prices = ids
      .map((id) => cyclePrice(id, grade, first + n))
      .filter((price): price is number => price !== null)
      .sort((a, b) => a - b);
    const len = prices.length;
    return len ? (prices[Math.floor((len - 1) / 2)] + prices[Math.floor(len / 2)]) / 2 : null;
  });
}

export function stationHistory(
  market: CycleHistory["market"],
  day: number,
  station: string,
  grade: Fuel,
  offered: boolean,
): CycleHistory {
  const first = day + 1 - market.length;
  return {
    day,
    market,
    station: market.map((_, i) => (offered ? cyclePrice(station, grade, first + i) : null)),
  };
}

export function demoHistory(
  sites: Site[],
  quotes: Quote[],
  day: number,
  station: string,
  grade: Fuel,
): CycleHistory {
  const offered = new Set(quotes.filter((q) => q.grade === grade).map((q) => q.siteId));
  const ids = sites.map((s) => s.id).filter((id) => offered.has(id));
  const market = marketPrices(ids, grade, chartStart(day), day);
  return stationHistory(market, day, station, grade, offered.has(station));
}
