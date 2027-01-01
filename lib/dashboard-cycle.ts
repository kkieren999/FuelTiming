// Descriptive gauge only. This is a range over observed station closes,
// not a forecast of a future cycle trough or a model confidence score.
import type { Board } from "./board";
import { currentForecast } from "./dashboard-personal";
import { isModelGrade } from "./fuels";

export const DIAL_DAYS = 60;
const price = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v > 0;
export type PriceRange = {
  low: number;
  high: number;
  gap: number;
  position: number | null;
  label: "Near bottom" | "Mid-cycle" | "Near peak" | "Near recent low" | "Mid-range" | "Near recent high" | "Stable price" | "Below observed low" | "Above observed high";
  days: number;
  observed: number;
  cyclical: boolean;
  liveWindow?: {first:number;last:number;missing:number};
};

export function recentPriceRange(board: Board, now=board.checkedAt): PriceRange | null {
  const p = board.selected?.tenths;
  if(board.source==="qld"){
    const h=board.combinedHistory??board.history, report=board.selected?.reportedAt;
    const day=Math.floor((board.checkedAt+36_000_000)/86_400_000)-1;
    if(!h||!price(p)||p<500||p>5000||!Number.isFinite(board.checkedAt)||!Number.isFinite(now)||now<board.checkedAt||now-board.checkedAt>=30*60_000||
       !Number.isFinite(board.validForMs)||board.validForMs<=0||typeof report!=="number"||!Number.isFinite(report)||report>board.checkedAt||board.checkedAt-report>30*86_400_000||
       h.day!==day||h.station.length!==h.market.length||!h.station.length||h.station.length>90)return null;
    const closes=h.station.flatMap((v,i)=>price(v)&&v>=500&&v<=5000?[{price:v,day:h.day-h.station.length+1+i}]:[]).slice(-DIAL_DAYS);
    if(closes.length<30||day-closes.at(-1)!.day>45)return null;
    const low=Math.min(...closes.map(x=>x.price)),high=Math.max(...closes.map(x=>x.price));
    const position=high===low?(p===low?null:p<low?0:1):Math.max(0,Math.min(1,(p-low)/(high-low)));
    const cyclical=isModelGrade(board.grade)&&!!board.combinedHistory;
    const label=p<low?"Below observed low":p>high?"Above observed high":position===null?"Stable price":
      position<=.2?(cyclical?"Near bottom":"Near recent low"):position>=.8?(cyclical?"Near peak":"Near recent high"):(cyclical?"Mid-cycle":"Mid-range");
    const first=closes[0].day,last=closes.at(-1)!.day;
    return {low,high,gap:p-low,position,label,days:day-first+1,observed:closes.length,cyclical,liveWindow:{first,last,missing:day-first+1-closes.length}};
  }
  const h = board.history;
  if (board.source !== "demo" || !h || !price(p) || !Number.isInteger(h.day) ||
      h.day < 0 || h.station.length !== h.market.length || h.station.length > h.day + 1 ||
      h.station.at(-1) !== p || (board.timing && board.timing.day !== h.day)) return null;
  const window = h.station.slice(-DIAL_DAYS);
  if (window.some(n => n !== null && !price(n))) return null;
  const closes = window.filter(price);
  // A thin range would misleadingly imply a known trough; require at least
  // 30 days of history and 80% reported closes. Stockouts are not zero prices.
  if (window.length < 30 || closes.length < Math.ceil(window.length * .8)) return null;
  const low = Math.min(...closes), high = Math.max(...closes);
  const position = high === low ? null : (p - low) / (high - low);
  const cyclical = isModelGrade(board.grade) && !!board.timing;
  const label = position === null ? "Stable price" :
    position <= .2 ? (cyclical ? "Near bottom" : "Near recent low") :
    position >= .8 ? (cyclical ? "Near peak" : "Near recent high") :
    (cyclical ? "Mid-cycle" : "Mid-range");
  return { low, high, gap: p - low, position, label, days: window.length, observed: closes.length, cyclical };
}

export type PriceRadar = {
  horizon: number;
  rise: number;
  saving: number;
  consistentlyCheap: boolean;
};

export function priceRadar(board: Board, now: number, decisionHorizon: number | null): PriceRadar | null {
  const forecast = board.source === "qld" ? board.livePrediction : board.phase6;
  // Exactly the same identity/freshness checks as the decision policy.
  if (!forecast || !currentForecast(board, now)) return null;
  // Without a confirmed positive horizon (including a fill-now deadline),
  // the next 24 hours is informational, not a recommendation to delay.
  const horizon = decisionHorizon === null || decisionHorizon === 0 ? 1 : decisionHorizon;
  if (!Number.isInteger(horizon) || horizon < 1 || horizon > 5) return null;
  const valid = (p: readonly number[]) => Array.isArray(p) && p.length === 5 &&
    p.every((v, i) => Number.isFinite(v) && v >= 0 && v <= 1 && (i === 0 || v >= p[i - 1]));
  if (!valid(forecast.riseProbability) || !valid(forecast.savingProbability)) return null;
  return { horizon, rise: forecast.riseProbability[horizon - 1], saving: forecast.savingProbability[horizon - 1], consistentlyCheap: "consistentlyCheap" in forecast ? forecast.consistentlyCheap : false };
}

// Phase 6 event heads estimate price changes of at least 3¢/L down or
// 10¢/L up. Convert these same thresholds to cents per typical fill;
// do not multiply by the probabilities or pass them off as expected savings.
export const SAVING_THRESHOLD_CPL = 3;
export const RISE_THRESHOLD_CPL = 10;
export type FillOutlook = PriceRadar & {
  litres: number;
  minimumSavingCents: number;
  minimumExtraCostCents: number;
};

export function fillOutlook(board: Board, now: number, decisionHorizon: number | null, litres: number): FillOutlook | null {
  const radar = priceRadar(board, now, decisionHorizon);
  // Match the saved typical-fill preference's bounds; never invent a volume.
  if (!radar || !Number.isInteger(litres) || litres < 5 || litres > 100) return null;
  return { ...radar, litres,
    minimumSavingCents: SAVING_THRESHOLD_CPL * litres,
    minimumExtraCostCents: RISE_THRESHOLD_CPL * litres };
}

export function probabilityLabel(p: number): string {
  if (p > 0 && p < .01) return "<1%";
  if (p > .99 && p < 1) return ">99%";
  return Math.round(p * 100) + "%";
}
