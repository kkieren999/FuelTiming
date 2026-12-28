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
import { fuelName, isFuel, type Fuel } from "../lib/fuels";
import { FuelPicker } from "./fuel-picker";
import { PushAlerts } from "./push-alerts";
import { TimingPanel } from "./timing";
import { usePrices } from "./use-prices";
import { Stations, type StationCamera } from "./stations";
import { DashboardToolbar } from "./dashboard-preferences";
import { dashboardStation, dashboardFilters, dashboardPreferencePatch, stationIdentity, type DashboardStation } from "../lib/dashboard-preferences";
import { Cycle } from "./cycle";
import { CycleDial, TodayOrLater } from "./cycle-dial";
import { DemoSettings, DemoWallet } from "./demo-settings";
import { FuelCard, RangeControl, usePersonalFuel, type PersonalFuel } from "./personal-fuel";
import "./mobile-demo.css";
import "./cycle-dial.css";
import "./dashboard-preferences.css";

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
  cycle: "Queensland fuel market",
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
      aria-label="Queensland median over the last 30 simulated days"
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
  personal,
}: {
  board: Board;
  prefs: Preferences;
  date: string;
  go: (tab: Tab, id?: string) => void;
  personal: PersonalFuel;
}) {
  const site = board.selected;
  if (!site)
    return (
      <>
        <FuelCard personal={personal} board={board} grade={prefs.grade}/>
        <section className="ft-card ft-notice">
          <Star size={28} aria-hidden />
          <h2>Station unavailable</h2>
          <button className="ft-action" onClick={() => go("stations")}>Choose a station</button>
        </section>
      </>
    );
  const signal = board.timing?.current;
  const personalEnabled = !!board.timing && site.tenths != null;
  const rec = personal.result;
  const action = personalEnabled
    ? rec.action === "FILL UP" ? "Fill up" : rec.action === "WAIT" ? "Wait" : rec.action === "WATCH" ? "Watch" : "Monitor"
    : "Monitor";
  const missing = site.reportedAt === null;
  const title = personalEnabled
    ? rec.action === "FILL UP" ? "Fill up" : rec.action === "WAIT" ? "Worth waiting" : rec.action === "WATCH" ? "Watch prices" : "Check your range"
    : missing ? "No report here" : site.tenths == null ? "Out of stock" : "Price tracking";
  const caption = personalEnabled
    ? rec.action === "WAIT" ? "The model favours waiting one day. Check your price and fuel range again before filling." : rec.message
    : missing ? "This station has no recorded price for " + fuelName[board.grade] + "."
      : site.tenths == null ? "This fuel is temporarily unavailable in the simulation."
      : "Timing forecasts currently cover Brisbane E10 and U91. The dial shows the observed price range only.";
  const deal = fillQuote(site, prefs, date);
  const other = deal && alternative(board.sites ?? [], site.id, prefs, date, deal.total);
  const median = board.history?.market.at(-1);
  return (
    <>
      <FuelCard personal={personal} board={board} grade={prefs.grade}/>
      <CycleDial board={board} />
      <section className="ft-card ft-verdict ft-dial-verdict" aria-label="Fuel timing" data-action={action}>
        <div aria-live="polite">
          <h1 className="ft-dial-verdict-title">{title}</h1>
          <p className="ft-dial-verdict-text">{caption}</p>
        </div>
        {personalEnabled && <RangeControl personal={personal}/>}
        {personalEnabled && personal.sample && <p className="ft-range-note">Sample routine · Your own visits are unchanged.</p>}
        {site.tenths == null && (
          <button className="ft-action ft-find-fuel" onClick={() => go("stations")}>
            Find {fuelName[board.grade]} stations
          </button>
        )}
      </section>
      <TodayOrLater board={board} now={personal.clock} horizon={rec.horizon} litres={prefs.litres} />
      <p className="ft-dial-test-note">{personalEnabled && !personal.quote ? "Frozen forecast unavailable · " : ""}Simulated prices · Not live advice.</p>
      {deal && (
        <section className="ft-card ft-dial-fill" aria-label="Fill estimate">
          <button className="ft-fill-estimate" onClick={() => go("settings")}>
            <span><b>{prefs.litres} L fill estimate</b><small>Change fill size in Settings</small></span>
            <strong>{money(deal.total)}</strong>
          </button>
          {deal.offer && (
            <button className="ft-deal" onClick={() => go("wallet")}>
              <Check size={16} /> {deal.offer} included · {deal.price.toFixed(1)}¢/L
            </button>
          )}
        </section>
      )}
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
          <small>Queensland · {fuelName[board.grade]}</small>
          <strong>Price history</strong>
          {median != null && <small>Median {amount(median)}/L</small>}
        </span>
        {board.history && <Trend history={board.history} />}
        <ChevronRight size={18} />
      </button>
      <div className="ft-card ft-links">
        {signal && (
          <details className="ft-dial-details ft-dial-legacy" key={site.id + board.grade}>
            <summary>Original 7-day alert: {signal.action} <ChevronDown size={15} /></summary>
            <p>{signal.reason}</p>
          </details>
        )}
        {board.timing && <TimingPanel logOnly board={board} choose={(id) => go("stations", id)} />}
        <a className="ft-linkrow" href="/replay">
          <History size={18} />
          Brisbane replay · E10 &amp; U91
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
  const [rememberedStation,setRememberedStation] = useState<DashboardStation|null>(null);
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
    const fuel = isFuel(grade) ? grade : p.grade;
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
  function changeGrade(grade: Fuel) {
    update({ grade });
    setFilters((current) => current && { ...current, grade });
  }
  function applyDashboardPreferences(grade:Fuel,chosen?:DashboardStation) {
    // Update storage and request filters together. Never change the saved
    // favourite merely because a deep-linked station's fuel type changed.
    update(dashboardPreferencePatch(grade,chosen));
    if(chosen){setRememberedStation(chosen);setLinkedDashboard(false)}
    setFilters(current=>dashboardFilters(current,grade,chosen));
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
  useEffect(()=>{
    if(ready?.selected)setRememberedStation(stationIdentity(ready.selected));
  },[ready?.selected]);
  const displayedStationId=emptyDashboard?null:filters?.station??null;
  const toolbarStation=dashboardStation(displayedStationId,[ready,previous],rememberedStation);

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
  const personal = usePersonalFuel(ready, grade);
  const gradePicker = <FuelPicker compact value={grade} change={changeGrade} />;
  const day = board?.history?.day ?? board?.timing?.day;
  const date = new Date(Date.now() + 10 * 3600000).toISOString().slice(0, 10);
  const footer = (
    <div className="ft-foot">
      <span>{day != null && <>Simulated day {day + 1} · </>}Test prices only</span>
      <button onClick={reload} disabled={busy} aria-label="Refresh prices">
        <RefreshCw size={14} />
        Refresh
      </button>
    </div>
  );
  return (
    <div className="ft-app">
      <header className="ft-top" data-dashboard={tab==="dashboard"}>
        <button
          className="ft-brand"
          onClick={() => go("dashboard")}
          aria-label="FuelTiming dashboard"
        >
          <span className="ft-brand-mark">
            <TrendingUp size={21} />
          </span>
          {tab==="dashboard"?<span className="ft-brand-wordmark">Fuel<b>Timing</b><small>Simulated</small></span>:<>Fuel<b>Timing</b></>}
        </button>
        <div className="ft-status">
          {tab==="dashboard"
            ?<DashboardToolbar station={toolbarStation} stationId={displayedStationId} primary={prefs.primary}
              grade={grade} loaded={!!filters} onApply={applyDashboardPreferences} onBrowse={fuel=>{
                applyDashboardPreferences(fuel);go("stations");
              }}/>
            :<span>Simulated</span>}
          <PushAlerts board={emptyDashboard ? null : ready} hostedDemo={hostedDemo} />
        </div>
      </header>
      <main className="ft-content" data-tab={tab} aria-busy={busy}>
        {tab !== "dashboard" && (tab !== "stations" || !board) && (
          <div className="ft-heading">
            <div>
              <h1>{tabs.find(([id]) => id === tab)?.[1]}</h1>
              {descriptions[tab] && <p>{descriptions[tab]}</p>}
            </div>
            {tab !== "settings" && gradePicker}
          </div>
        )}
        {storageFailed && (
          <p className="ft-note" role="status">
            Your browser blocked saving. Changes last until you close or refresh this page.
          </p>
        )}
        {tab === "dashboard" && (emptyDashboard || !board) && <FuelCard personal={personal} board={null} grade={grade}/>}
        {emptyDashboard ? (
          <section className="ft-card ft-notice">
            <Star size={28} aria-hidden />
            <h2>No favourite station</h2>
            <p>Tap a star in Stations to see that station’s price and history here.</p>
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
                personal={personal}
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
