"use client";

import { useEffect, useRef, useState } from "react";
import {
  ChartNoAxesCombined,
  Check,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  History,
  LayoutDashboard,
  MapPin,
  RefreshCw,
  Settings2,
  Star,
  TrendingUp,
  WalletCards,
} from "lucide-react";
import { defaultStation, type Board, type Filters, type Prices } from "../lib/board";
import {
  alternative,
  demoKey,
  fillQuote,
  initialPreferences,
  loadPreferences,
  type Preferences,
} from "../lib/demo-preferences";
import { money } from "../lib/replay";
import type { Grade } from "../lib/types";
import { PushAlerts } from "./push-alerts";
import { TimingPanel } from "./timing";
import { usePrices } from "./use-prices";
import { Stations, type StationCamera } from "./stations";
import { Cycle } from "./cycle";
import { DemoSettings, DemoWallet } from "./demo-settings";
import "./mobile-demo.css";

const tabs = [
  ["dashboard", "Dashboard", LayoutDashboard],
  ["cycle", "Cycle", ChartNoAxesCombined],
  ["stations", "Stations", MapPin],
  ["wallet", "Wallet", WalletCards],
  ["settings", "Settings", Settings2],
] as const;
type Tab = (typeof tabs)[number][0];
const descriptions = {
  dashboard: "",
  cycle: "Brisbane fuel market",
  stations: "Lowest price first · ¢/L",
  wallet: "Compare discounts on your usual fill.",
  settings: "Saved on this device",
};

const messages: Record<Exclude<Prices, Board>["state"], string> = {
  stale: "Price updates are overdue. Prices and forecasts are hidden until the next update.",
  waiting: "Waiting for the first price update.",
  invalid: "Check your station and fuel grade.",
  off: "The price feed is off.",
  unavailable: "Prices are temporarily unavailable.",
};
const amount = (v: number) => (v / 10).toFixed(1) + "¢";

function GradePicker({ value, change }: { value: Grade; change: (grade: Grade) => void }) {
  return (
    <label className="ft-grade">
      <select
        aria-label="Fuel grade"
        value={value}
        onChange={(e) => change(e.target.value as Grade)}
      >
        <option>E10</option>
        <option>U91</option>
      </select>
      <ChevronDown size={15} />
    </label>
  );
}

function Trend({ history }: { history: NonNullable<Board["history"]> }) {
  const values = history.market.slice(-30);
  const known = values.filter((n): n is number => n !== null);
  if (known.length < 2) return null;
  const low = Math.min(...known),
    span = Math.max(...known) - low;
  const points = values.map((n, i) =>
    n === null
      ? ""
      : (values[i - 1] == null ? "M" : "L") +
        (2 + (96 * i) / (values.length - 1)) +
        " " +
        (span ? 32 - (28 * (n - low)) / span : 18),
  );
  return (
    <svg
      className="ft-trend"
      viewBox="0 0 100 36"
      role="img"
      aria-label="Brisbane median over the last 30 simulated days"
    >
      <path
        d={points.join(" ")}
        stroke="currentColor"
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </svg>
  );
}

function Dashboard({
  board,
  prefs,
  date,
  go,
  gradePicker,
}: {
  board: Board;
  prefs: Preferences;
  date: string;
  go: (tab: Tab, id?: string) => void;
  gradePicker: React.ReactNode;
}) {
  const site = board.selected;
  if (!site)
    return (
      <button className="ft-action" onClick={() => go("stations")}>
        Choose a station
      </button>
    );
  const signal = board.timing?.current;
  const action = signal?.action;
  const title =
    action === "Fill up"
      ? "Fill up soon"
      : action === "Wait"
        ? "Wait if you can"
        : action === "Watch"
          ? "Watch prices"
          : action === "Monitor"
            ? "Keep an eye on prices"
            : "No forecast";
  const caption =
    action === "Fill up"
      ? "A rise of 10¢/L or more is possible in the next week."
      : action === "Watch"
        ? "There are early signs of a rise. Check again before filling up."
        : action === "Wait"
          ? "Prices may ease. Only wait if you have enough fuel."
          : action === "Monitor"
            ? "There’s no new fill-up signal for this station."
            : site.tenths === null
              ? "No current price for this grade. Try a different station or fuel."
              : "Waiting for the next forecast.";
  const deal = fillQuote(site, prefs, date);
  const other = deal && alternative(board.sites ?? [], site.id, prefs, date, deal.total);
  const median = board.history?.market.at(-1);
  return (
    <>
      <div className="ft-heading">
        <button className="ft-chosen" onClick={() => go("stations", site.id)}>
          {site.id === prefs.primary ? (
            <Star className="ft-favourite" size={21} aria-label="Dashboard favourite" />
          ) : (
            <MapPin size={21} />
          )}
          <span>{site.name}</span>
          <ChevronDown size={17} />
        </button>
        {gradePicker}
      </div>
      <section className="ft-card ft-verdict" aria-label="Fuel timing" data-action={action}>
        <div className="ft-wash">
          <div className="ft-kicker">
            <TrendingUp size={17} /> 7-day outlook
          </div>
          <h1>{title}</h1>
          <p>{caption}</p>
          {signal && (
            <details key={site.id + board.grade}>
              <summary>
                Why this outlook? <ChevronDown size={15} />
              </summary>
              <p>{signal.reason}</p>
            </details>
          )}
        </div>
        <div className="ft-cost">
          <div>
            Simulated {board.grade} price
            <strong>
              {site.tenths === null ? "—" : amount(site.tenths)}
              <small>/L</small>
            </strong>
          </div>
          <button onClick={() => go("settings")}>
            <span>
              {prefs.litres} L fill <ChevronRight size={14} />
            </span>
            <strong>{deal ? money(deal.total) : "—"}</strong>
          </button>
        </div>
        {deal?.offer && (
          <button className="ft-deal" onClick={() => go("wallet")}>
            <Check size={16} />
            {deal.offer} included · {deal.price.toFixed(1)}¢/L
          </button>
        )}
        {deal && (
          <p className="ft-impact">
            A 10¢/L pump rise adds <b>{money(prefs.litres / 10)}</b> before discounts.
          </p>
        )}
      </section>
      {other && (
        <button className="ft-card ft-line-item" onClick={() => go("stations", other.site.id)}>
          <WalletCards size={20} />
          <span>
            <strong>
              Save {money(other.saving)} at {other.site.name}
            </strong>
            <small>With {other.offer}, before travel costs</small>
          </span>
          <ChevronRight size={18} />
        </button>
      )}
      <button className="ft-card ft-line-item" onClick={() => go("cycle")}>
        <span>
          <small>Brisbane fuel cycle</small>
          <strong>{signal?.phase ?? "Price history"}</strong>
          {median != null && <small>Median {amount(median)}/L</small>}
        </span>
        {board.history && <Trend history={board.history} />}
        <ChevronRight size={18} />
      </button>
      <div className="ft-card ft-links">
        <TimingPanel logOnly board={board} choose={(id) => go("stations", id)} />
        <a className="ft-linkrow" href="/replay">
          <History size={18} />
          Historical replay
          <ChevronRight size={16} />
        </a>
      </div>
    </>
  );
}

export function MobileDemo({ hostedDemo }: { hostedDemo: boolean }) {
  const [prefs, setPrefs] = useState(initialPreferences);
  const [tab, setTab] = useState<Tab>("dashboard");
  const [filters, setFilters] = useState<Filters | null>(null);
  // A notification can open its own station even after the favourite was cleared.
  const [linkedDashboard, setLinkedDashboard] = useState(false);
  const emptyDashboard = tab === "dashboard" && !prefs.primary && !linkedDashboard;
  const [search, setSearch] = useState("");
  // A grade change reloads the board. Keep the same map area for comparison.
  const stationCamera = useRef<StationCamera | null>(null);
  const [focusStation, setFocusStation] = useState<string>();
  const [geoKey, setGeoKey] = useState("");
  const [storageFailed, setStorageFailed] = useState(false);
  const { body, previous, busy, reload } = usePrices(filters, true);

  useEffect(() => {
    const query = new URLSearchParams(location.search);
    const start = tabs.find(([id]) => id === query.get("tab"))?.[0] ?? "dashboard";
    let p = initialPreferences;
    try {
      p = loadPreferences(localStorage.getItem(demoKey));
    } catch {
      setStorageFailed(true);
    }
    const id = query.get("station") ?? "";
    const linkedStation = /^\d{1,15}$/.test(id) ? id : null;
    const grade = query.get("grade");
    const fuel = grade === "E10" || grade === "U91" ? grade : p.grade;
    setTab(start);
    setLinkedDashboard(start === "dashboard" && !!linkedStation);
    setPrefs(p);
    setFilters({
      station: linkedStation ?? p.primary ?? defaultStation,
      grade: fuel,
      radius: 5,
      sort: "price",
      q: "",
    });
  }, []);
  useEffect(() => {
    if (!filters) return;
    const params = new URLSearchParams({
      tab,
      station: filters.station,
      grade: filters.grade,
    });
    if (emptyDashboard) params.delete("station");
    window.history.replaceState(window.history.state, "", "/prices?" + params);
  }, [filters, tab, emptyDashboard]);

  function update(changes: Partial<Preferences>) {
    const next = { ...prefs, ...changes };
    setPrefs(next);
    try {
      localStorage.setItem(demoKey, JSON.stringify(next));
      setStorageFailed(false);
    } catch {
      setStorageFailed(true);
    }
  }
  function choose(station: string) {
    setFilters((current) =>
      current && current.station !== station ? { ...current, station } : current,
    );
  }
  function changeGrade(grade: Grade) {
    update({ grade });
    setFilters((current) => current && { ...current, grade });
  }
  function go(next: Tab, id?: string, suburb = "") {
    stationCamera.current = null;
    setLinkedDashboard(false);
    setSearch(
      next === "stations" && id ? (board?.sites?.find((s) => s.id === id)?.name ?? "") : suburb,
    );
    setFocusStation(next === "stations" ? id : undefined);
    if (id) choose(id);
    else if (prefs.primary && (next === "dashboard" || next === "wallet" || next === "settings"))
      choose(prefs.primary);
    setTab(next);
    window.scrollTo({ top: 0, behavior: "instant" });
  }
  function setFavourite(id: string | null) {
    if (id) choose(id);
    update({ primary: id });
  }
  const ready = body?.state === "ready" ? body : null;
  // A pin selection can be previewed from the current, unexpired demo sample.
  // Never apply one station's timing/history to another.
  const board =
    ready ??
    (previous && tab === "stations"
      ? {
          ...previous,
          selected: previous.sites?.find((s) => s.id === filters?.station) ?? null,
          timing: undefined,
          history: undefined,
        }
      : previous && tab === "cycle"
        ? previous
        : null);
  const grade = filters?.grade ?? prefs.grade;
  const active = { ...prefs, grade };
  const gradePicker = <GradePicker value={grade} change={changeGrade} />;
  const date = new Date(Date.now() + 10 * 3600000).toISOString().slice(0, 10);
  const footer = (
    <div className="ft-foot">
      <span>{board?.timing && <>Simulated day {board.timing.day + 1} · </>}Test prices only</span>
      <button onClick={reload} disabled={busy} aria-label="Refresh prices">
        <RefreshCw size={14} />
        Refresh
      </button>
    </div>
  );
  return (
    <div className="ft-app">
      <header className="ft-top">
        <button
          className="ft-brand"
          onClick={() => go("dashboard")}
          aria-label="FuelTiming dashboard"
        >
          <span>
            <TrendingUp size={21} />
          </span>
          Fuel<b>Timing</b>
        </button>
        <div className="ft-status">
          <span>Simulated</span>
          <PushAlerts board={emptyDashboard ? null : ready} hostedDemo={hostedDemo} />
        </div>
      </header>
      <main className="ft-content" aria-busy={busy}>
        {tab !== "dashboard" && (tab !== "stations" || !board) && (
          <div className="ft-heading">
            <div>
              <h1>{tabs.find(([id]) => id === tab)?.[1]}</h1>
              <p>{descriptions[tab]}</p>
            </div>
            {tab !== "settings" && gradePicker}
          </div>
        )}
        {storageFailed && (
          <p className="ft-note" role="status">
            Your browser blocked saving. Changes last until you close or refresh this page.
          </p>
        )}
        {emptyDashboard ? (
          <section className="ft-card ft-notice">
            <Star size={28} aria-hidden />
            <h1>No favourite station</h1>
            <p>Tap a star in Stations to see that station’s price and 7-day outlook here.</p>
            <button className="ft-action" onClick={() => go("stations")}>
              Choose a station
            </button>
          </section>
        ) : board ? (
          <>
            {tab === "dashboard" && (
              <Dashboard
                board={board}
                prefs={active}
                date={date}
                go={go}
                gradePicker={gradePicker}
              />
            )}
            {tab === "cycle" && <Cycle board={board} primary={prefs.primary} choose={choose} />}
            {tab === "stations" && (
              <Stations
                footer={footer}
                camera={stationCamera}
                gradePicker={gradePicker}
                board={board}
                prefs={active}
                date={date}
                choose={choose}
                setFavourite={setFavourite}
                geoKey={geoKey}
                query={search}
                setQuery={(text) => {
                  setFocusStation(undefined);
                  setSearch(text);
                }}
                focusStation={focusStation}
              />
            )}
            {tab === "wallet" && (
              <DemoWallet board={board} prefs={active} date={date} update={update} />
            )}
            {tab === "settings" && (
              <DemoSettings
                board={board}
                prefs={active}
                update={update}
                changeGrade={changeGrade}
                viewPlace={(place) => go("stations", undefined, place)}
                geoKey={geoKey}
                setGeoKey={setGeoKey}
              />
            )}
            {tab !== "stations" && footer}
          </>
        ) : body && body.state !== "ready" ? (
          <section className="ft-card ft-notice" role="status">
            <CircleAlert />
            <p>{messages[body.state]}</p>
            <button onClick={reload} className="ft-action">
              Try again
            </button>
            <a href="/replay">Historical replay</a>
          </section>
        ) : (
          <div className="ft-notice" role="status">
            Checking prices…
          </div>
        )}
      </main>
      <nav className="ft-tabs" aria-label="FuelTiming">
        {tabs.map(([id, title, Icon]) => (
          <button key={id} aria-current={tab === id ? "page" : undefined} onClick={() => go(id)}>
            <Icon size={22} />
            {title}
          </button>
        ))}
      </nav>
    </div>
  );
}
