import { ALERT_DAYS } from "../lib/alerts";
import type { Prices } from "../lib/board";
import type { Decision, LoggedAlert, Outcome } from "../lib/predictions";
import type { Grade } from "../lib/types";
import { parseFilters, project } from "../server/board";
import { cyclePrice, DEMO_DAY } from "../server/cycle";
import type { Site } from "../server/feed";
import { summarise } from "../server/results";
import { chartStart } from "../server/series";

export const CYCLE_DAYS = 33;

type Signal = Pick<Decision, "action" | "reason" | "phase" | "rising" | "observed">;
type Series = {
  offered: number[];
  market: (number | null)[];
  // Each displayed day has one shared signal index per site, or null if unavailable.
  days: (number | null)[][];
  alerts: [day: number, site: number, signal: number, outcome: Outcome][];
};

/** Build-time data for the server only. Send the projected board to the phone. */
export type Tape = { sites: Site[]; signals: Signal[] } & Record<Grade, Series>;

export function demoBoard(
  tape: Tape,
  index: number,
  checkedAt: number,
  now: number,
  params: URLSearchParams,
): Prices | null {
  const filter = parseFilters(params);
  if (!filter || !Number.isInteger(index) || index < 0 || index >= CYCLE_DAYS) return null;

  const { grade, station } = filter;
  const day = DEMO_DAY + index;
  const { sites, signals } = tape;
  const series = tape[grade];
  const quotes = series.offered.map((i) => ({
    siteId: sites[i].id,
    grade,
    tenths: cyclePrice(sites[i].id, grade, day),
    // The demo decoder receives a UTC timestamp at whole-second precision.
    reportedAt: Math.floor(checkedAt / 1000) * 1000,
  }));
  const board = project(
    { sites, quotes, catalogueAt: checkedAt, checkedAt },
    "demo",
    filter,
    now,
    "",
    params.get("dashboard") === "1",
  );
  if (board.state !== "ready" || !board.selected) return board;

  function decision(i: number, d: number, signal: number): Decision {
    const siteId = sites[i].id;
    return { ...signals[signal], day: d, grade, siteId, tenths: cyclePrice(siteId, grade, d)! };
  }

  // Match the SQLite log at this close. Never reveal a lead, outcome or
  // day-seven price difference early, even when a jump has already happened.
  const alerts: LoggedAlert[] = [];
  for (const [d, i, signal, outcome] of series.alerts) {
    if (d > day) continue;
    const visible: Outcome =
      d + ALERT_DAYS <= day ? outcome : { status: "Pending", leadDays: null, change: null };
    alerts.push({ ...decision(i, d, signal), ...visible, name: sites[i].name });
  }
  const own = alerts.filter((a) => a.siteId === station);
  // Four recent examples per tier and settlement state, as in readTiming().
  const recent = ["Fill up", "Watch"].flatMap((action) =>
    [true, false].flatMap((pending) =>
      alerts.filter((a) => a.action === action && (a.status === "Pending") === pending).slice(0, 4),
    ),
  );
  const i = sites.findIndex((s) => s.id === station);
  if (board.sites) {
    const first = chartStart(day);
    const market = series.market.slice(first, day + 1);
    const offered = series.offered.includes(i);
    board.history = {
      day,
      market,
      station: market.map((_, n) => (offered ? cyclePrice(station, grade, first + n) : null)),
    };
  }
  const signal = series.days[index][i];
  board.timing = {
    day,
    through: day,
    stepSeconds: 300,
    current: signal === null ? null : decision(i, day, signal),
    station: { scores: summarise(own), alerts: own.slice(0, 12) },
    sample: { scores: summarise(alerts), alerts: recent.sort((a, b) => b.day - a.day) },
  };
  return board;
}
