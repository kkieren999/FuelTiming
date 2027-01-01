"use client";
import { publicLive, uiPath, pricesPath } from "../lib/public-deployment";


import { useEffect, useRef, useState } from "react";
import {
  ArrowDownRight,
  ArrowUpRight,
  BadgeInfo,
  ChevronRight,
  CircleAlert,
  Clock3,
  FlaskConical,
  Fuel,
  History,
  MapPin,
  Radio,
  RefreshCw,
  Search,
  Settings2,
} from "lucide-react";
import {
  defaultStation,
  radii,
  type Board,
  type Filters,
  type PriceRow,
  type Prices,
} from "../lib/board";
import { cost, money } from "../lib/replay";
import { TimingPanel } from "./timing";
import { PushAlerts } from "./push-alerts";
import "./prices.css";
import { usePrices } from "./use-prices";
import { MobileDemo } from "./mobile-demo";
import { fuelShort, isFuel } from "../lib/fuels";
import { FuelPicker } from "./fuel-picker";

const initial: Filters = { station: defaultStation, grade: "E10", radius: 5, sort: "price", q: "" };
const localTime = new Intl.DateTimeFormat("en-AU", {
  timeZone: "Australia/Brisbane",
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
});
const stamp = (time: number) => localTime.format(time);
const cents = (tenths: number) => (tenths / 10).toFixed(1) + "¢";
const missing = (row: PriceRow) => (row.reportedAt === null ? "No report" : "Out of stock");

function PriceSummary({
  board,
  radius,
  litres,
  setLitres,
}: {
  board: Board;
  radius: number;
  litres: number;
  setLitres: (n: number) => void;
}) {
  const { selected, area, grade } = board;
  const demo = board.source === "demo";
  if (!selected)
    return (
      <div className="panel">
        <h2>Station unavailable</h2>
        <p className="muted">Search for a station below to start a new comparison.</p>
      </div>
    );
  const amount = selected.tenths;
  const difference = amount != null && area ? amount - area.median : null;
  const gap = amount != null && area ? amount - area.low : null;
  return (
    <div className="overview">
      <section className="hero price-hero">
        <div>
          <span className="badge">
            <Fuel />
            {demo ? `Simulated ${fuelShort[grade]} price` : `${fuelShort[grade]} pump price`}
          </span>
          <h2>
            {amount !== null ? (
              <>
                {cents(amount)}
                <small> / L</small>
              </>
            ) : (
              missing(selected)
            )}
          </h2>
          {demo ? (
            <p>Generated for testing only.</p>
          ) : (
            selected.reportedAt && <p>Reported {stamp(selected.reportedAt)} AEST</p>
          )}
        </div>
        {area && amount !== null && difference !== null && area.count > 1 && (
          <div className="price-band">
            <strong>
              {difference > 0 ? <ArrowUpRight /> : difference < 0 ? <ArrowDownRight /> : null}
              {difference === 0
                ? "At the local median"
                : cents(Math.abs(difference)) +
                  "/L " +
                  (difference < 0 ? "below" : "above") +
                  " median"}
            </strong>
            <div className="price-track" aria-hidden>
              <i
                style={{
                  left:
                    (area.high === area.low
                      ? 50
                      : (100 * (amount - area.low)) / (area.high - area.low)) + "%",
                }}
              />
            </div>
            <div className="between">
              <span>Low {cents(area.low)}</span>
              <span>High {cents(area.high)}</span>
            </div>
            <p>
              {area.count} stations within {radius} km
            </p>
          </div>
        )}
      </section>
      <section className="panel calculator">
        <div className="between">
          <h2>{demo ? "Simulated fill cost" : "Fill cost"}</h2>
          <Fuel size={19} />
        </div>
        <div className="between fill-row">
          <strong>{amount === null ? "—" : money(cost(amount / 10, litres))}</strong>
          <label htmlFor="pump-litres">{litres} L</label>
        </div>
        <input
          type="range"
          min="5"
          max="100"
          className="range"
          id="pump-litres"
          aria-label="Litres to fill"
          value={litres}
          onChange={(e) => setLitres(e.target.valueAsNumber)}
        />
        <div className="between subtle">
          <span>5 L</span>
          <span>100 L</span>
        </div>
        <div className="net">
          {gap === null || !area || area.count < 2 ? (
            "No price comparison available."
          ) : gap === 0 ? (
            demo ? (
              "Lowest simulated price in this area."
            ) : (
              "Lowest reported price in this area."
            )
          ) : (
            <>
              Up to <b>{money(cost(gap / 10, litres))}</b> less within {radius} km.
            </>
          )}
          <p className="subtle">Before discounts and travel costs.</p>
        </div>
      </section>
    </div>
  );
}

function Unavailable({ body }: { body: Exclude<Prices, Board> }) {
  const message = {
    off: [
      "Live prices are off",
      "You can still explore past prices and alerts in the Brisbane replay.",
    ],
    waiting: [
      "Waiting for the first update",
      "Prices will appear here after the first successful sync.",
    ],
    stale: ["Price updates are overdue", "Prices are hidden until the feed is current again."],
    unavailable: [
      "Prices temporarily unavailable",
      "We couldn’t verify the feed. We’ll check again in a minute.",
    ],
    invalid: ["Check your search", "Try a shorter station name or a different postcode."],
  }[body.state];
  return (
    <section className="panel board-message" role="status">
      <CircleAlert />
      <h2>{message[0]}</h2>
      <p className="muted">{message[1]}</p>
      {body.checkedAt && (
        <p className="muted">Last successful check {stamp(body.checkedAt)} AEST</p>
      )}
      <a href={uiPath("/replay")} className="primary">
        Open historical replay <ChevronRight size={16} />
      </a>
    </section>
  );
}

function ResultRow({ row, demo, choose }: { row: PriceRow; demo: boolean; choose: () => void }) {
  return (
    <button className="price-result" onClick={choose}>
      <span className="price-pin">
        <MapPin size={17} />
      </span>
      <span>
        <strong>{row.name}</strong>
        <small>{row.address}</small>
      </span>
      <span className="away">{row.km !== null ? row.km.toFixed(1) + " km" : ""}</span>
      <span className="row-amount">
        <strong>{row.tenths === null ? missing(row) : cents(row.tenths) + "/L"}</strong>
        {row.reportedAt && <small>{demo ? "Simulated" : stamp(row.reportedAt)}</small>}
      </span>
      <ChevronRight size={16} />
    </button>
  );
}

type Props = { demoAlerts: boolean; hostedDemo?: boolean };

export default function PriceBoard(props: Props) {
  const [classic, setClassic] = useState<boolean | null>(null);
  useEffect(() => setClassic(new URLSearchParams(location.search).get("view") === "board"), []);
  if (!props.demoAlerts || classic) return <ClassicBoard {...props} />;
  if (classic === null) return <div className="loading">Opening FuelTiming…</div>;
  return <MobileDemo hostedDemo={!!props.hostedDemo} />;
}

function ClassicBoard({
  demoAlerts,
  hostedDemo = false,
}: {
  demoAlerts: boolean;
  hostedDemo?: boolean;
}) {
  const [filters, setFilters] = useState<Filters | null>(null);
  const [query, setQuery] = useState("");
  const [litres, setLitres] = useState(45);
  const { body, busy, reload } = usePrices(filters);
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const station = params.get("station") || "";
    const grade = params.get("grade");
    const radius = Number(params.get("radius"));
    setFilters({
      ...initial,
      grade: isFuel(grade) ? grade : "E10",
      station: /^\d{1,15}$/.test(station) ? station : defaultStation,
      radius: radii.includes(radius) ? radius : initial.radius,
    });
  }, []);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setFilters((current) =>
        current && current.q !== query.trim() ? { ...current, q: query.trim() } : current,
      );
    }, 260);
    return () => window.clearTimeout(timer);
  }, [query]);
  function change(update: Partial<Filters>) {
    if (!filters) return;
    const values = { ...filters, ...update };
    setFilters(values);
    const { station, grade, radius } = values;
    window.history.replaceState(
      null,
      "",
      uiPath("/prices?" + new URLSearchParams({ station, grade, radius: String(radius), view: "board" })),
    );
  }
  function choose(station: string) {
    setQuery("");
    change({ station, q: "" });
    window.scrollTo({ top: 0, behavior: "instant" });
  }
  const ready = body?.state === "ready" ? body : null;
  const demo = ready?.source === "demo";
  return (
    <div className="board">
      <header className="top">
        <div className="container header-inner">
          <a className="wordmark" href={uiPath("/")}>
            <span className="mark" aria-hidden />
            Fuel<span>Timing</span>
          </a>
          <div className="board-actions">
            {demoAlerts && <PushAlerts board={ready} hostedDemo={hostedDemo} />}
            {publicLive && <a className="outline archive-link" href={uiPath("/prices?tab=settings&grade=" + (filters?.grade ?? "E10"))} aria-label="Settings"><Settings2 size={16} /><span>Settings</span></a>}
            <a className="outline archive-link" href={uiPath("/replay")} aria-label="Replay">
              <History size={16} />
              <span>Replay</span>
            </a>
          </div>
        </div>
      </header>
      <main className="container main">
        <div className="feed-status">
          <div aria-live="polite">
            {ready ? (
              <>
                <span className={demo ? "demo pill" : "pill"}>
                  {demo ? <FlaskConical /> : <Radio />}
                  {demo ? "Demo · Simulated prices" : "Live · Queensland"}
                </span>
                <small>
                  {demo ? "Demo updated" : "Feed checked"} {stamp(ready.checkedAt)} AEST
                </small>
              </>
            ) : (
              <span className="pill">
                <Radio />
                Station prices
              </span>
            )}
          </div>
          <button className="outline" aria-label="Refresh prices" disabled={busy} onClick={reload}>
            <RefreshCw size={15} />
            <span>{busy ? "Checking…" : "Refresh"}</span>
          </button>
        </div>
        {body && body.state !== "ready" ? (
          <Unavailable body={body} />
        ) : (
          filters && (
            <>
              <div className="title-bar">
                <div className="headline">
                  {ready?.selected && (
                    <div className="eyebrow">
                      <MapPin />
                      {ready.selected.address}
                    </div>
                  )}
                  <h1>{ready ? (ready.selected?.name ?? "Find a station") : "Checking prices…"}</h1>
                </div>
                <div className="controls">
                  <button
                    className="outline"
                    onClick={() => {
                      search.current?.focus({ preventScroll: true });
                      search.current?.scrollIntoView({ block: "center" });
                    }}
                  >
                    <Search size={16} /> Change station
                  </button>
                  <FuelPicker value={filters.grade} change={(grade) => change({ grade })} />
                </div>
              </div>
              {ready && <TimingPanel board={ready} choose={choose} />}
              {ready ? (
                <PriceSummary
                  board={ready}
                  radius={filters.radius}
                  litres={litres}
                  setLitres={setLitres}
                />
              ) : (
                <div className="panel loading-prices" role="status">
                  Loading prices…
                </div>
              )}
              <section className="panel price-list">
                <div className="between wrap">
                  <h2>{query.trim() ? "Search results" : "Nearby stations"}</h2>
                  {!query.trim() && (
                    <div className="segments">
                      {radii.map((radius) => (
                        <button
                          key={radius}
                          aria-pressed={radius === filters.radius}
                          onClick={() => change({ radius })}
                        >
                          {radius} km
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <div className="toolbar">
                  <label className="search">
                    <Search />
                    <input
                      ref={search}
                      type="search"
                      maxLength={80}
                      aria-label="Search for a station"
                      placeholder="Station, suburb or postcode"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                    />
                  </label>
                  <select
                    aria-label="Sort price results"
                    value={filters.sort}
                    onChange={(e) =>
                      change({ sort: e.target.value === "price" ? "price" : "distance" })
                    }
                  >
                    <option value="price">Lowest price</option>
                    <option value="distance">Nearest first</option>
                  </select>
                </div>
                {ready && query.trim() === filters.q && (
                  <>
                    <p className="subtle">
                      {ready.matches > ready.rows.length
                        ? `Showing ${ready.rows.length} of ${ready.matches}${query.trim() ? " matches" : " stations"}`
                        : `${ready.matches} ${ready.matches === 1 ? "station" : "stations"}`}
                      {query.trim() ? " · All areas" : " · Within " + filters.radius + " km"} ·
                      Straight-line distance · {demo ? "Simulated prices" : "AEST"}
                    </p>
                    {ready.rows.length === 0 && (
                      <p className="empty">
                        {filters.q
                          ? "No matches. Try another station, suburb or postcode."
                          : "No other reports here. Try a wider radius or search by suburb."}
                      </p>
                    )}
                    {ready.rows.map((row) => (
                      <ResultRow key={row.id} row={row} demo={demo} choose={() => choose(row.id)} />
                    ))}
                  </>
                )}
              </section>
              {ready && (
                <footer className="price-notes">
                  <span>
                    <Clock3 />{" "}
                    {demo
                      ? "All prices and report times are simulated."
                      : "Retailers can take up to 30 minutes to report a change. Check the pump before buying."}
                  </span>
                  {demo ? (
                    <p>
                      Locations adapted from{" "}
                      <a href="https://www.data.qld.gov.au/dataset/fuel-price-reporting-2025">
                        2025
                      </a>{" "}
                      and{" "}
                      <a href="https://www.data.qld.gov.au/dataset/fuel-price-reporting-2026">
                        2026
                      </a>{" "}
                      State of Queensland (Queensland Treasury) data ·{" "}
                      <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>
                    </p>
                  ) : !publicLive ? (
                    <>
                      <span>
                        <BadgeInfo /> Queensland fuel reporting scheme · FuelTiming calculates
                        distances, comparisons and costs. No republication or direct
                        marketing.
                      </span>
                      <p style={{whiteSpace:"pre-wrap"}}>{ready.notice}</p>
                    </>
                  ) : null}
                </footer>
              )}
            </>
          )
        )}
      </main>
    </div>
  );
}
