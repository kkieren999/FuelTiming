import type { Board } from "./board";
import { fillOutlook } from "./dashboard-cycle";
import { brisbaneDate } from "./dashboard-personal";
import { normalizeForecastDays, type Preferences } from "./demo-preferences";
import { type Cadence, type Fill } from "./fuel-card";
import { fuelName, isModelGrade } from "./fuels";
import { refillAdvice } from "./personal-outlook";

export function todayOutlook(
  board: Board,
  prefs: Preferences,
  now: number,
  routine?: { cadence: Cadence; fills: readonly Fill[] },
) {
  const days = normalizeForecastDays(prefs.forecastDays);
  const site = board.selected;
  const forecast = board.source === "qld" && prefs.grade === board.grade &&
    fillOutlook(board, now, days, prefs.litres) ? board.livePrediction : undefined;
  const advice = refillAdvice(routine?.cadence, now, days, forecast);
  const unavailable = !site ? "Select a station to see its price forecast."
    : site.tenths == null ? "There’s no current " + fuelName[board.grade] + " price at this station. Check other stations nearby."
    : !isModelGrade(board.grade) ? "Timing forecasts cover Brisbane E10 and U91. Compare " + fuelName[board.grade] + " prices below."
    : "There isn’t enough current and historical data for a reliable forecast here. Check nearby prices below.";
  const base = { days, unavailable, available: advice.forecastAvailable };
  const today = brisbaneDate(now);
  const logged = routine?.fills.find(f => {
    const time = Date.parse(f.at);
    return time <= now && brisbaneDate(time) === today;
  });
  if (logged) return { ...base, kind: "logged" as const, title: logged.fullTank ? "All filled up" : "Fuel-up recorded",
    message: "Today’s visit is in My Fuel. You can review the details or add a receipt there." };
  if (!advice.forecastAvailable) return { ...base, kind: "unknown" as const, title: site?.tenths == null ? "Check nearby stations" : "Prices only", message: unavailable };
  if (advice.routine?.daysUntilWindow === 0) return { ...base, kind: "due" as const, title: "Check your tank",
    message: "You’re close to your usual refill date. Check your gauge and fill up if you need fuel." };
  if (advice.action === "WAIT") return { ...base, kind: "wait" as const, title: advice.day === 1 ? "Wait until tomorrow" : advice.title,
    message: "Prices may fall at this station. Only wait if you have enough fuel for your trips." };
  if (forecast?.decisions.slice(0, advice.evaluationDays ?? days).includes("FILL UP")) {
    return { ...base, kind: "rise" as const, title: advice.title, message: advice.message };
  }
  return { ...base, kind: "steady" as const, title: "Fill when it suits you",
    message: "There’s no clear price advantage to waiting. If you need fuel, today is a good time to fill up." };
}

/** Completed Brisbane days, plus the current pump price. Keep missing days as gaps. */
export function chartPrices(board: Board, days: number) {
  const h = board.combinedHistory ?? board.history;
  const day = Math.floor((board.checkedAt + 36_000_000) / 86_400_000);
  return Array.from({ length: days }, (_, i) => {
    const d = day - days + 1 + i;
    const v = d === day ? board.selected?.tenths :
      h && board.selected && d <= h.day ? h.station[h.station.length - 1 - (h.day - d)] : null;
    return { day: d, price: v != null && v >= 500 && v <= 5000 ? v / 10 : null };
  });
}
