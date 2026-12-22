import { makeClassifier, type Classification } from "./classify";
import { scoreAlerts, summariseAlerts, type AlertReport } from "./alerts";
import type { Grade, Market } from "./types";

type Prices = (number | null)[];
type Horizons = [number, number, number];

export type Forecast = {
  action: "Buy" | "Wait" | "Monitor" | "Watch";
  alert: Classification | null;
  phase: "Rising" | "Falling" | "Near low" | "Near peak" | "Steady" | "Unknown";
  role: "Early mover" | "Follower" | "Late mover" | "Infrequent" | "Unclassified";
  reasons: string[];
  /** Observed frequencies for days 1, 1–2 and 1–3, or null for a small sample. */
  risk: Horizons | null;
  samples: number;
  rising: number;
  observed: number;
  low: number;
  high: number;
  leaderIds: string[];
};

export type Entry = {
  day: number;
  hit: boolean;
  leadDays: number | null;
  savingsCpl: number;
};

export type Score = {
  days: number;
  alerts: number;
  hits: number;
  falseAlerts: number;
  missed: number;
  events: number;
  precision: number | null;
  recall: number | null;
  leadDays: number | null;
  savingsCpl: number | null;
  entries: Entry[];
};

export type Backtest = { model: Score; baseline: Score };
export type Analysis = {
  market: Prices;
  forecast(id: string, index: number): Forecast | null;
  /** Visit observed station-days without retaining the whole market's forecasts. */
  forEachForecast(
    from: number,
    through: number,
    visit: (id: string, index: number, outlook: Forecast, price: number) => void,
  ): void;
  sampleAlerts(through: number, from?: number): AlertReport;
  alerts(id: string, through: number, from?: number): AlertReport;
  /** Legacy three-day benchmark. Use alerts() to score the seven-day tiers. */
  backtest(id: string, through: number, from?: number): Backtest;
};

const HORIZON = 3;
const THRESHOLD = 10; // cents per litre
const MIN_SAMPLE = 8;
const WINDOW = 14;
const MIN_MARKET = 10;

function median(values: number[]) {
  if (!values.length) return null;
  const sorted = values.slice().sort((a, b) => a - b);
  const m = Math.floor(values.length / 2);
  return sorted.length % 2 ? sorted[m] : (sorted[m - 1] + sorted[m]) / 2;
}

// Stop at a missing close. In particular, a site coming back online isn't a price jump.
function range(prices: Prices, day: number, width: number) {
  let low = Infinity,
    high = -Infinity,
    count = 0;
  for (let d = day; d > day - width && prices[d] != null; d--) {
    const price = prices[d] as number;
    low = Math.min(low, price);
    high = Math.max(high, price);
    count++;
  }
  return { low, high, count };
}

function rose(price: number, base: number) {
  // Compare integer tenths to avoid floating point errors at the 10¢ boundary.
  return Math.round(10 * price) - Math.round(10 * base) >= 10 * THRESHOLD;
}

type Profile = { role: Forecast["role"]; typicalShare: number | null };
type Wave = {
  observed: number;
  rising: number;
  share: number;
  phase: Forecast["phase"];
  profiles: Map<string, Profile>;
  leaders: string[];
};

function profile(records: (number | null)[]): Profile {
  const active = records.filter((v): v is number => v !== null);
  const typicalShare = median(active);
  if (records.length < 2) return { role: "Unclassified", typicalShare: null };
  if (typicalShare == null || active.length < records.length / 2)
    return { role: "Infrequent", typicalShare: null };
  const role = typicalShare < 0.2 ? "Early mover" : typicalShare < 0.5 ? "Follower" : "Late mover";
  return { role, typicalShare };
}

function phase(market: Prices, day: number, observed: number, rising: number): Forecast["phase"] {
  if (observed < MIN_MARKET) return "Unknown";
  if (rising >= Math.max(3, 0.05 * observed)) return "Rising";
  const { low, high, count } = range(market, day, 30);
  const now = market[day]!;
  if (count >= 8 && now <= market[day - 7]! - 3) return "Falling";
  if (count >= 7 && rose(high, low)) {
    if (now <= low + 3) return "Near low";
    if (now >= high - 3) return "Near peak";
  }
  return "Steady";
}

/** Market profiles update only after the whole observation window has closed. */
function trackMarket(series: Map<string, Prices>, days: number) {
  const market: Prices = [];
  const waves: Wave[] = [];
  const records = new Map<string, (number | null)[]>();
  let profiles = new Map<string, Profile>();
  let leaders: string[] = [];
  let lastRising = -Infinity;
  let start = -Infinity;

  for (let d = 0; d < days; d++) {
    const values: number[] = [];
    let rising = 0,
      raised = 0,
      observed = 0;
    for (const p of series.values()) {
      if (p[d] == null) continue;
      values.push(p[d]!);
      const short = range(p, d, HORIZON + 1);
      if (short.count <= HORIZON) continue;
      observed++;
      if (rose(p[d]!, short.low)) rising++;
      if (rose(p[d]!, range(p, d, WINDOW).low)) raised++;
    }
    market.push(median(values));
    const share = observed ? raised / observed : 0;
    const current = phase(market, d, observed, rising);
    waves.push({ observed, rising, share, phase: current, profiles, leaders });

    if (current === "Rising") {
      if (d - lastRising > WINDOW) start = d;
      lastRising = d;
    }
    if (d - start !== WINDOW) continue;
    // A station's relative timing is the fraction of sites already up when it moved.
    if (waves.slice(start).some((w) => w.phase === "Unknown")) continue;
    profiles = new Map();
    for (const [id, p] of series) {
      if (range(p, d, WINDOW + HORIZON + 1).count === WINDOW + HORIZON + 1) {
        let first: number | null = null;
        for (let i = start; i <= d; i++) {
          if (rose(p[i]!, range(p, i, HORIZON + 1).low)) {
            first = waves[i].share;
            break;
          }
        }
        records.set(id, [...(records.get(id) ?? []), first].slice(-6));
      }
      profiles.set(id, profile(records.get(id) ?? []));
    }
    leaders = [...profiles]
      .filter(([, p]) => p.role === "Early mover")
      .sort(([a, p], [b, q]) => p.typicalShare! - q.typicalShare! || a.localeCompare(b))
      .map(([id]) => id);
    // Profile observations made on this close can first affect tomorrow's decision.
  }
  return { market, waves };
}

type Outcome = { lead: number | null; savings: number };

function outcome(prices: Prices, day: number): Outcome | null {
  const price = prices[day];
  if (price == null) return null;
  let lead: number | null = null;
  let savings = 0;
  for (let h = 1; h <= HORIZON; h++) {
    const next = prices[day + h];
    if (next == null) return null;
    if (lead == null && rose(next, price)) lead = h;
    savings = Math.round((next - price) * 10) / 10;
  }
  return { lead, savings };
}

type Signal = { forecast: Forecast; baseline: boolean; eligible: boolean; group: string };
type History = { count: number; hits: Horizons };

function learn(history: Map<string, History>, signal: Signal | null, result: Outcome | null) {
  if (!signal?.eligible || !result) return;
  const bucket: History = history.get(signal.group) ?? { count: 0, hits: [0, 0, 0] };
  bucket.count++;
  if (result.lead != null) {
    for (let h = result.lead - 1; h < HORIZON; h++) bucket.hits[h]++;
  }
  history.set(signal.group, bucket);
}

function decide(
  id: string,
  prices: Prices,
  day: number,
  wave: Wave,
  history: Map<string, History>,
): Signal | null {
  const price = prices[day];
  if (price == null) return null;
  const { low, high, count } = range(prices, day, 30);
  const { rising, observed, phase, share, profiles, leaders } = wave;
  const { role, typicalShare } = profiles.get(id) ?? profile([]);
  const leaderIds = leaders.filter((other) => other !== id).slice(0, 5);
  const eligible = count >= 7 && phase !== "Unknown";
  const floor = range(prices, day, WINDOW).low;
  const lifted = rose(price, floor);
  const active = phase === "Rising";
  const group = lifted
    ? "raised"
    : active
      ? share < 0.2
        ? "early"
        : share < 0.5
          ? "middle"
          : "late"
      : price <= floor + 3
        ? "quiet-low"
        : "quiet";
  const sample = eligible ? history.get(group) : undefined;
  const samples = sample?.count ?? 0;
  const risk =
    sample && samples >= MIN_SAMPLE ? (sample.hits.map((n) => n / samples) as Horizons) : null;
  const baseline = eligible && active && !lifted;
  const trigger = typicalShare == null ? 0.1 : typicalShare * 0.6;
  const reasons: string[] = [];
  let action: Forecast["action"] = "Monitor";

  if (!eligible) {
    reasons.push(
      count < 7
        ? "Less than a week of consecutive prices here."
        : "Too few stations with comparable recent prices.",
    );
  } else if (active) {
    reasons.push(`${rising} of ${observed} stations are up at least 10¢/L over recent lows.`);
    if (lifted) {
      reasons.push("This station has already risen at least 10¢/L from its recent low.");
    } else if (role === "Infrequent" || (risk && risk[2] < 0.1)) {
      reasons.push("This station rarely follows a rise under similar conditions.");
    } else if (share < trigger) {
      reasons.push("The rise is still too narrow to call a buying window here.");
    } else {
      action = "Buy";
      reasons.push(
        price === floor
          ? "This station is still at its recent low."
          : `This station is only ${(price - floor).toFixed(1)}¢/L above its recent low.`,
      );
    }
  } else if (phase === "Falling" || phase === "Near peak") {
    action = "Wait";
    reasons.push(
      phase === "Falling"
        ? "The Brisbane median has fallen at least 3¢/L this week."
        : "The Brisbane median is close to its recent peak.",
    );
    reasons.push("No widespread rise is underway. Only wait if you have enough fuel.");
  } else {
    reasons.push("No widespread price rise is visible in the last three days.");
    if (price === floor) reasons.push("This station is at its recent low.");
  }

  return {
    eligible,
    baseline,
    group,
    forecast: {
      alert: null,
      action,
      phase,
      role,
      reasons,
      risk,
      samples,
      rising,
      observed,
      low,
      high,
      leaderIds,
    },
  };
}

function summarise(days: number, events: number, entries: Entry[]): Score {
  const leads = entries.flatMap((e) => (e.leadDays == null ? [] : [e.leadDays]));
  const hits = leads.length,
    alerts = entries.length;
  return {
    days,
    events,
    entries,
    alerts,
    hits,
    falseAlerts: alerts - hits,
    missed: events - hits,
    precision: alerts ? hits / alerts : null,
    recall: events ? hits / events : null,
    leadDays: median(leads),
    savingsCpl: alerts ? entries.reduce((sum, e) => sum + e.savingsCpl, 0) / alerts : null,
  };
}

/** Pool station-level outcomes without averaging ratios or medians across sites. */
export function aggregate(scores: Score[]) {
  const { entries: _, ...result } = summarise(
    scores.reduce((sum, s) => sum + s.days, 0),
    scores.reduce((sum, s) => sum + s.events, 0),
    scores.flatMap((s) => s.entries),
  );
  return { stations: scores.filter((s) => s.days > 0).length, ...result };
}

function evaluate(prices: Prices, signals: (Signal | null)[], through: number, from = 0): Backtest {
  const events = new Set<number>();
  const model: Entry[] = [],
    baseline: Entry[] = [];
  let lastBaseline = -Infinity,
    days = 0;
  for (let day = 0; day + HORIZON <= through; day++) {
    const signal = signals[day];
    if (!signal?.eligible) continue;
    const buy = signal.forecast.alert != null;
    const simple = signal.baseline && day - lastBaseline >= HORIZON;
    // Apply cooldown even if future prices are missing. A real user already saw the alert.
    if (simple) lastBaseline = day;
    if (day < from) continue;
    const result = outcome(prices, day);
    if (!result) continue;
    days++;
    if (result.lead != null) events.add(day + result.lead);
    const entry = {
      day,
      hit: result.lead != null,
      leadDays: result.lead,
      savingsCpl: result.savings,
    };
    if (buy) model.push(entry);
    if (simple) baseline.push(entry);
  }
  return {
    model: summarise(days, events.size, model),
    baseline: summarise(days, events.size, baseline),
  };
}

export function analyse(
  data: Market,
  grade: Grade,
  // For the latest day only, honour alerts actually logged even if the
  // catalogue has changed since yesterday. Replays compute their own schedule.
  recorded?: ReadonlyMap<string, { day: number; alert: Classification }>,
): Analysis {
  const series = new Map(data.stations.map((s) => [s.id, s.prices[grade]]));
  const days = Math.max(0, ...Array.from(series.values(), (p) => p.length));
  const { market, waves } = trackMarket(series, days);
  const classify = makeClassifier(data, grade);
  // Lazily replay only as much history as requested for each station.
  const cache = new Map<
    string,
    {
      history: Map<string, History>;
      signals: (Signal | null)[];
      schedule: { day: number; alert: Classification }[];
    }
  >();
  function replay(id: string, end: number) {
    const prices = series.get(id);
    if (!prices || !Number.isInteger(end) || end < 0 || end >= days) return null;
    if (!cache.has(id)) cache.set(id, { history: new Map(), signals: [], schedule: [] });
    const { history, signals, schedule } = cache.get(id)!;
    for (let d = signals.length; d <= end; d++) {
      // Today's close is the last piece of evidence for a three-day-old decision.
      const prior = d - HORIZON;
      if (prior >= 0) learn(history, signals[prior], outcome(prices, prior));
      const signal = decide(id, prices, d, waves[d], history);
      const outlook = signal?.forecast;
      if (outlook?.action === "Buy") {
        // Reserve the original date first. Watch counts just like Fill up, and
        // even an alert with missing future closes still consumes its slot.
        const previous = recorded && d === days - 1 ? recorded.get(id) : schedule.at(-1);
        if (!previous || d - previous.day >= HORIZON) {
          const result = classify(id, d, outlook.role);
          const alert = { ...result, reason: result.reason || outlook.reasons.join(" ") };
          schedule.push({ day: d, alert });
          outlook.alert = alert;
          outlook.reasons = [alert.reason];
          if (alert.kind === "Watch") outlook.action = "Watch";
        } else {
          outlook.action = "Monitor";
          const when = d - previous.day === 1 ? "yesterday" : "two days ago";
          outlook.reasons = [
            `A ${previous.alert.kind} alert appeared ${when}. Alerts for this station are spaced at least three days apart.`,
          ];
        }
      }
      signals.push(signal);
    }
    return { prices, signals, schedule };
  }
  return {
    market,
    forecast: (id, day) => replay(id, day)?.signals[day]?.forecast ?? null,
    forEachForecast(from, through, visit) {
      const end = Math.min(days - 1, through);
      const first = Math.max(0, from);
      if (first > end) return;
      for (const { id } of data.stations) {
        const wasCached = cache.has(id);
        const station = replay(id, end);
        if (!wasCached) cache.delete(id);
        if (!station) continue;
        for (let d = first; d <= end; d++) {
          const outlook = station.signals[d]?.forecast;
          const price = station.prices[d];
          if (outlook && price != null) visit(id, d, outlook, price);
        }
      }
    },
    sampleAlerts(through, from = 0) {
      // Keep the archive in browser memory, but avoid retaining daily histories
      // for hundreds of sites when a user requests the city-wide comparison.
      const end = Math.min(days - 1, through);
      const entries = data.stations.flatMap(({ id }) => {
        const wasCached = cache.has(id);
        const station = replay(id, end);
        if (!wasCached) cache.delete(id);
        if (!station) return [];
        return scoreAlerts(id, station.prices, station.schedule, end, from).entries;
      });
      return summariseAlerts(entries.sort((a, b) => a.day - b.day));
    },
    alerts(id, through, from = 0) {
      const end = Math.min(days - 1, through);
      const station = replay(id, end);
      return scoreAlerts(id, station?.prices ?? [], station?.schedule ?? [], end, from);
    },
    backtest(id, through, from = 0) {
      const end = Math.min(days - 1, through);
      const data = replay(id, end);
      return data ? evaluate(data.prices, data.signals, end, from) : evaluate([], [], -1);
    },
  };
}
