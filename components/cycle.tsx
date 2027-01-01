import { useEffect, useRef, useState, type PointerEvent } from "react";
import { Activity, ChevronDown, Eye, Hourglass, MapPin, TrendingUp } from "lucide-react";
import { ALERT_DAYS, RISE_CPL } from "../lib/alerts";
import type { Board, CycleHistory } from "../lib/board";
import { TimingPanel } from "./timing";
import { TodayOrLater } from "./cycle-dial";
import "./cycle.css";

type Series = (number | null)[];
type Props = {
  board: Board;
  primary: string | null;
  choose: (id: string) => void;
  viewStation: (id: string) => void;
  litres?: number;
  now?: number;
};

const cents = (value: number | null) => (value == null ? "—" : (value / 10).toFixed(1) + "¢");
const valid = (price: number | null): price is number => price != null;
const date = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", timeZone: "UTC" });

function recentRange(values: Series) {
  const recent = values.slice(-30);
  const latest = recent.at(-1);
  const prices = recent.filter(valid);
  if (latest == null || prices.length < 2) return null;
  const low = Math.min(...prices);
  const high = Math.max(...prices);
  return { low, high, gap: latest - low, days: recent.length };
}

function Phase({ board }: { board: Board }) {
  const range = recentRange(board.history?.market ?? []);
  const current = board.history?.market.at(-1) ?? null;
  return (
    <section className="fc-phase" aria-label="Queensland price range">
      <div className="fc-label">
        <Activity size={16} /> Queensland median
      </div>
      <h2>
        {cents(current)}
        {current != null && "/L"}
      </h2>
      {range ? (
        <>
          <p>
            {board.source === "demo" ? "The simulated median is" : "The last recorded daily median is"}{" "}
            {range.gap === 0 ? <strong>at</strong> : <strong>{cents(range.gap)}/L above</strong>}{" "}
            its <span className="fc-low">{range.days}-day low.</span>
          </p>
          {range.high > range.low && (
            <>
              <div className="fc-scale" aria-hidden>
                <i style={{ left: (range.gap / (range.high - range.low)) * 100 + "%" }} />
              </div>
              <div className="fc-row fc-ends">
                <span>Low {cents(range.low)}</span>
                <span>High {cents(range.high)}</span>
              </div>
            </>
          )}
        </>
      ) : (
        <p>{board.source === "qld" ? "Collecting daily closing prices for the Queensland market." : "Waiting for enough Queensland prices to compare."}</p>
      )}
    </section>
  );
}

type PlotProps = {
  market: Series;
  station: Series;
  label: (index: number) => string;
  selected: number;
  inspect: (index: number) => void;
};

function Plot({ market, station, label, selected, inspect }: PlotProps) {
  const svg = useRef<SVGSVGElement>(null);
  const [width, setWidth] = useState(320);
  const values = [...station, ...market].filter(valid);
  const empty = !values.length;
  useEffect(() => {
    const canvas = svg.current;
    if (!canvas) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0) setWidth(entry.contentRect.width);
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [empty]);

  const n = Math.max(station.length, market.length);
  if (empty) return <p className="fc-empty">No recorded prices in this period.</p>;
  const left = 34,
    right = width - 10,
    top = 22,
    bottom = 158;
  const min = Math.min(...values) - 10;
  const max = Math.max(...values) + 10;
  const step =
    [10, 20, 50, 100, 150, 200, 250, 500, 1000, 1500].find((s) => max - min <= s * 4) ?? 2000;
  const low = Math.floor(min / step) * step;
  const high = Math.ceil(max / step) * step;
  const x = (i: number) => (n === 1 ? right : left + ((right - left) * i) / (n - 1));
  const y = (v: number) => top + ((high - v) * (bottom - top)) / (high - low);
  const ticks = Math.min(n, width < 288 ? 3 : 4);
  function scrub(event: PointerEvent<SVGSVGElement>) {
    const px = event.clientX - event.currentTarget.getBoundingClientRect().left;
    const fraction = Math.min(1, Math.max(0, (px - left) / (right - left)));
    inspect(Math.round(fraction * (n - 1)));
  }
  function series(data: Series, kind: string) {
    // Restart the path after each unavailable close, without inventing intermediate prices.
    const path = data
      .map((v, i) => (v == null ? "" : (data[i - 1] == null ? "M" : "L") + x(i) + " " + y(v)))
      .join(" ");
    const point = data[selected];
    return (
      <g className={kind}>
        <path d={path} />
        {data.map(
          (v, i) =>
            v != null &&
            data[i - 1] == null &&
            data[i + 1] == null && <circle key={i} cx={x(i)} cy={y(v)} r="1.5" />,
        )}
        {point != null && <circle cx={x(selected)} cy={y(point)} r="4" />}
      </g>
    );
  }

  return (
    <svg
      ref={svg}
      className="fc-chart"
      role="img"
      aria-label={`Prices in cents per litre from ${label(0)} to ${label(n - 1)}. Use the day slider to inspect prices.`}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        scrub(e);
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) scrub(e);
      }}
    >
      <text x="2" y="12">
        ¢/L
      </text>
      {Array.from({ length: (high - low) / step + 1 }, (_, i) => {
        const value = low + step * i;
        return (
          <g key={value}>
            <line x1={left} y1={y(value)} x2={right} y2={y(value)} />
            <text x={left - 6} y={y(value) + 4} textAnchor="end">
              {value / 10}
            </text>
          </g>
        );
      })}
      {Array.from({ length: ticks }, (_, i) => {
        const index = ticks === 1 ? 0 : Math.round((i * (n - 1)) / (ticks - 1));
        return (
          <text
            key={index}
            x={x(index)}
            y={178}
            textAnchor={i === ticks - 1 ? "end" : i === 0 ? "start" : "middle"}
          >
            {label(index)}
          </text>
        );
      })}
      <line className="fc-guide" x1={x(selected)} x2={x(selected)} y1={top} y2={bottom} />
      {market.length > 0 && series(market, "fc-market")}
      {station.length > 0 && series(station, "fc-local")}
    </svg>
  );
}

function Comparison({
  history,
  demo,
  range,
}: {
  history: CycleHistory;
  demo: boolean;
  range: number;
}) {
  const [shown, setShown] = useState({ market: true, station: true });
  const [index, setIndex] = useState<number | null>(null);
  const n = Math.min(range, Math.max(history.market.length, history.station.length));
  if (n === 0) return <p className="fc-empty">No price history yet.</p>;
  const windowSeries = (values: Series) =>
    Array.from({ length: n }, (_, i) => values.at(i - n) ?? null);
  const market = windowSeries(history.market);
  const station = windowSeries(history.station);
  const lastObserved=Math.max(market.reduce<number>((last,v,j)=>valid(v)?j:last,-1),station.reduce<number>((last,v,j)=>valid(v)?j:last,-1));
  const i = Math.min(index ?? (demo||lastObserved<0?n-1:lastObserved), n - 1);
  const label = (position: number) => {
    const day = history.day - (n - 1 - position);
    return demo ? "Day " + (day + 1) : date.format(day * 86_400_000);
  };
  const median = market[i],
    price = station[i];
  const difference = median == null || price == null ? null : price - median;
  const gap =
    difference == null
      ? ""
      : difference === 0
        ? "At the median"
        : cents(Math.abs(difference)) + (difference < 0 ? " below median" : " above median");
  return (
    <>
      <div className="fc-legend" role="group" aria-label="Show price series">
        {(["market", "station"] as const).map((key) => {
          const name = key === "market" ? "QLD median" : "Selected station";
          return (
            <button
              type="button"
              key={key}
              aria-pressed={shown[key]}
              aria-label={name}
              disabled={shown[key] && !(shown.market && shown.station)}
              onClick={() => setShown({ ...shown, [key]: !shown[key] })}
            >
              <i aria-hidden />
              <span>
                {name}
                <strong>{cents(key === "market" ? median : price)}</strong>
              </span>
            </button>
          );
        })}
      </div>
      <Plot
        market={shown.market ? market : []}
        station={shown.station ? station : []}
        label={label}
        selected={i}
        inspect={setIndex}
      />
      <div className="fc-row fc-caption">
        <span>
          {label(i)}
          {i === n - 1 ? " · Latest" : !demo&&i===lastObserved ? " · Last observed" : ""}
        </span>
        <strong>{shown.market && shown.station ? gap : ""}</strong>
      </div>
      <input
        className="fc-slider"
        type="range"
        aria-label="Price history day"
        aria-valuetext={`${label(i)}, Queensland median ${cents(median)}, station ${cents(price)}`}
        min={0}
        max={n - 1}
        value={i}
        disabled={n === 1}
        onChange={(e) => setIndex(e.target.valueAsNumber)}
      />
      {(n < range || market.includes(null) || station.includes(null)) && (
        <p className="fc-note">
          {n < range ? `Only ${n} days available. ` : ""}
          {!station.some(valid)
            ? "No station prices for this grade."
            : market.includes(null) || station.includes(null)
              ? "Gaps indicate unavailable prices."
              : ""}
        </p>
      )}
    </>
  );
}

function Outlook({ board }: { board: Board }) {
  const current = board.timing?.current;
  const action = current?.action;
  const Icon =
    action === "Fill up"
      ? TrendingUp
      : action === "Watch"
        ? Eye
        : action === "Wait"
          ? Hourglass
          : Activity;
  const copy = {
    "Fill up": `A rise of ${RISE_CPL}¢/L or more is possible within a week.`,
    Watch: "A rise is possible. Check again before filling up.",
    Wait: "Prices may ease. Only wait if you have enough fuel.",
    Monitor: "No new alert for this station. Keep an eye on prices.",
  };
  const range = recentRange(board.history?.station ?? []);
  return (
    <section className="fc-outlook" aria-label="Current station outlook" data-action={action}>
      <div className="fc-row">
        <div>
          <div className="fc-label">
            Original {ALERT_DAYS}-day alert{current && " · " + current.phase}
          </div>
          <h2>{action === "Fill up" ? "Fill up soon" : (action ?? "No signal")}</h2>
        </div>
        <span>
          <Icon size={20} />
        </span>
      </div>
      <p>{action ? copy[action] : "No current forecast for this station and grade."}</p>
      {current && (
        <details>
          <summary>
            Why this outlook? <ChevronDown size={15} />
          </summary>
          <p>{current.reason}</p>
          {range && (
            <p>
              This station is {range.gap ? cents(range.gap) + "/L above" : "at"} its {range.days}
              -day low of {cents(range.low)}/L.
            </p>
          )}
        </details>
      )}
    </section>
  );
}

export function Cycle({ board, primary, choose, viewStation, litres=45, now=Date.now() }: Props) {
  const [range, setRange] = useState(board.source==="qld"?90:30);
  const { selected } = board;
  const history=board.combinedHistory??board.history;
  const sites = new Map(board.sites?.map((s) => [s.id, s.name]));
  if (selected) sites.set(selected.id, selected.name);
  const others = Array.from(sites)
    .filter(([id]) => id !== primary)
    .sort((a, b) => a[1].localeCompare(b[1]));
  return (
    <div className="ft-cycle">
      <Phase board={board} />
      <section className="fc-history" aria-label="Price history">
        <div className="fc-row">
          <h2>Price history</h2>
          <div className="fc-period" role="group" aria-label="Price history period">
            {[14, 30, 90].map((days) => (
              <button
                type="button"
                key={days}
                aria-pressed={range === days}
                onClick={() => setRange(days)}
              >
                {days}d
              </button>
            ))}
          </div>
        </div>
        <label className="fc-picker">
          <MapPin size={16} aria-hidden />
          <select
            aria-label="Compare station with Queensland"
            value={selected?.id ?? ""}
            onChange={(event) => choose(event.target.value)}
          >
            {!selected && <option value="">Choose a station</option>}
            {primary && sites.has(primary) && (
              <option value={primary}>{sites.get(primary)} · Favourite</option>
            )}
            {others.length > 0 && (
              <optgroup label="Other stations">
                {others.map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
          <ChevronDown size={16} aria-hidden />
        </label>
        {board.combinedHistory && <p className="fc-note">Station history combines the real archive and live daily closes. Unobserved dates are gaps; the Queensland median line uses live closes only.</p>}
        {history ? (
          <Comparison
            key={[selected?.id, board.grade, range, history.day].join("/")}
            history={history}
            demo={board.source === "demo"}
            range={range}
          />
        ) : (
          <p className="fc-empty">{board.source === "qld" ? "Live daily price history is being collected." : "Price history is unavailable for this station."}</p>
        )}
      </section>
      {board.source==="qld" ? <TodayOrLater board={board} now={now} horizon={null} litres={litres}
          unavailable="Timing predictions require a matched Brisbane E10 or U91 station with enough comparable historical data." /> : board.timing ? (
        <>
          <Outlook key={selected?.id} board={board} />
          {selected && <section className="fc-performance" aria-label="Prediction performance">
            <h2>Prediction performance</h2>
            <TimingPanel logOnly board={board} choose={viewStation} />
          </section>}
        </>
      ) : (
        <p className="fc-note">Forecasts cover E10 and U91 in the Brisbane model area only.</p>
      )}
    </div>
  );
}
