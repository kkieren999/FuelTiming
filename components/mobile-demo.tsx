"use client";
import { publicLive, uiPath, pricesPath } from "../lib/public-deployment";


import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  CarFront,
  Fuel as FuelIcon,
  Settings,
  ChartNoAxesCombined,
  CircleAlert,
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
  demoKey,
  initialPreferences,
  loadPreferences,
  type Preferences,
  type ForecastDays,
} from "../lib/demo-preferences";
import { fuelName, isFuel, type Fuel } from "../lib/fuels";
import { VEHICLE_PROFILE_KEY } from "../lib/vehicle-profile";
import { GARAGE_KEY, activeVehicle, archiveGarageVehicle, loadGarage, patchGaragePreferences, restoreGarageVehicle, saveGarageVehicle, selectGarageVehicle, type Garage, type Vehicle } from "../lib/vehicle-garage";
import { FuelPicker } from "./fuel-picker";
import { PushAlerts } from "./push-alerts";
import { LivePushAlerts } from "./live-push-alerts";
import { usePrices } from "./use-prices";
import { useLiveForecast } from "./use-live-forecast";
import { Stations, type StationCamera } from "./stations";
import { DashboardToolbar } from "./dashboard-preferences";
import { dashboardStation, dashboardFilters, dashboardPreferencePatch, stationIdentity, type DashboardStation } from "../lib/dashboard-preferences";
import { Cycle } from "./cycle";
import { CycleDial, TodayOrLater } from "./cycle-dial";
import { Wallet } from "./wallet";
import { DemoSettings, DemoWallet } from "./demo-settings";
import { FuelCard, RangeControl, usePersonalFuel, type PersonalFuel } from "./personal-fuel";
import "./mobile-demo.css";
import "./cycle-dial.css";
import "./dashboard-preferences.css";
import "./settings-layout.css";
import "./mobile-layout.css";
import { Today } from "./today";
import { MyFuel, RefillCard, type TrackingMode } from "./refill-card";
import { defaultTrip, loadTrip, type TripPreferences } from "../lib/stop-comparison";
import "./today.css";

const liveTabs = [
  ["dashboard", "Today", LayoutDashboard],
  ["stations", "Stations", MapPin],
  ["fuel", "My Fuel", FuelIcon],
  ["wallet", "Wallet", WalletCards],
] as const;
const tripKey = "fueltiming.trip.v1";
const modeKey = "fueltiming.tracking.v1";

const tabs = [
  ["dashboard", "Dashboard", LayoutDashboard],
  ["cycle", "Cycle", ChartNoAxesCombined],
  ["stations", "Stations", MapPin],
  ["wallet", "Wallet", WalletCards],
  ["settings", "Settings", Settings2],
] as const;
type Tab = (typeof tabs)[number][0] | "fuel";
const descriptions = {
  dashboard: "",
  fuel: "Your vehicle and fill history",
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
function Dashboard({
  board,
  prefs,
  date,
  go,
  personal,
  onUseLitres,
  onForecastDays,
}: {
  board: Board;
  prefs: Preferences;
  date: string;
  go: (tab: Tab, id?: string) => void;
  personal: PersonalFuel;
  onUseLitres:(n:number)=>void;
  onForecastDays:(days:ForecastDays)=>void;
}) {
  const site = board.selected;
  if (!site)
    return (
      <>
        <FuelCard personal={personal} board={board} grade={prefs.grade} favourite={prefs.primary} usualLitres={prefs.litres} onUseLitres={onUseLitres}/>
        <section className="ft-card ft-notice">
          <Star size={28} aria-hidden />
          <h2>Station unavailable</h2>
          {board.source==="qld" && <p>Fill up today if needed. Choose an available station for a price-based recommendation.</p>}
          <button className="ft-action" onClick={() => go("stations")}>Choose a station</button>
        </section>
      </>
    );
  const vehicleMatch=personal.sample||personal.vehicle.grade===board.grade;
  const personalEnabled = (board.source==="qld" ? !!board.livePrediction&&!personal.sample : !!board.timing) && site.tenths != null&&vehicleMatch;
  const rec = personal.result;
  const unavailable = site.reportedAt === null
    ? "No recorded price for " + fuelName[board.grade] + " at this station."
    : site.tenths == null ? (board.source === "qld" ? "This fuel is temporarily unavailable at this station." : "This fuel is temporarily unavailable in the simulation.")
      : !vehicleMatch ? "Select this vehicle’s fuel grade to use personal timing."
      : !personalEnabled ? (publicLive ? "Prediction needs a matching Brisbane E10 or U91 station and enough comparable historical prices. Select another station or check again." : "Timing forecasts currently cover Brisbane E10 and U91.")
      : "No price forecast available right now.";
  return (
    <>
      <FuelCard personal={personal} board={board} grade={prefs.grade} favourite={prefs.primary} usualLitres={prefs.litres} onUseLitres={onUseLitres}/>
      <CycleDial board={board} prefs={prefs} date={date} now={personal.clock} />
      <TodayOrLater
        board={board} now={personal.clock} horizon={rec.horizon} litres={personal.sample && personal.learning.typicalLitres!==null && personal.learning.typicalLitres>=5 && personal.learning.typicalLitres<=100?Math.round(personal.learning.typicalLitres):prefs.litres}
        forecastDays={prefs.forecastDays} onForecastDays={onForecastDays}
        cadence={board.source==="qld" && vehicleMatch && !personal.sample && personal.loaded ? personal.card.cadence : undefined}
        recommendation={board.source==="demo" && personalEnabled ? rec : undefined}
        rangeControl={personalEnabled && board.source==="demo" ? <RangeControl personal={personal}/> : undefined}
        sample={personalEnabled && personal.sample}
        unavailable={unavailable}
        unavailableAction={site.tenths == null ? (
          <button className="ft-action ft-find-fuel" onClick={() => go("stations")}>
            Find {fuelName[board.grade]} stations
          </button>
        ) : undefined}
      />
    </>
  );
}

export function MobileDemo({ hostedDemo }: { hostedDemo: boolean }) {
  const [trip, setTrip] = useState(defaultTrip);
  const [mode, setMode] = useState<TrackingMode>("quick");
  const [localError, setLocalError] = useState(false);
  function saveLocal(key: string, value: string) {
    try { localStorage.setItem(key, value) } catch { setLocalError(true) }
  }
  function onMode(value: TrackingMode) {
    setMode(value);
    saveLocal(modeKey, value);
  }
  function onTrip(value: TripPreferences) {
    setTrip(value);
    saveLocal(tripKey, JSON.stringify(value));
  }
  const [prefs, setPrefs] = useState(initialPreferences);
  const [garage,setGarage]=useState(()=>loadGarage(null,null,initialPreferences));
  const [garageLoaded,setGarageLoaded]=useState(false),[garageStorageFailed,setGarageStorageFailed]=useState(false);
  const [tab, setTab] = useState<Tab>("dashboard");
  const [filters, setFilters] = useState<Filters | null>(null);
  // A notification can open its own station even after the favourite was cleared.
  const [linkedDashboard, setLinkedDashboard] = useState(false);
  const emptyDashboard = tab === "dashboard" && !prefs.primary && !linkedDashboard;
  const [search, setSearch] = useState("");
  // A grade change reloads the board. Keep the same map area for comparison.
  const stationCamera = useRef<StationCamera | null>(null);
  const [logStation, setLogStation] = useState<string | null>(null);
  const [focusStation, setFocusStation] = useState<string>();
  const [geoKey, setGeoKey] = useState("");
  const [storageFailed, setStorageFailed] = useState(false);
  const [rememberedStation,setRememberedStation] = useState<DashboardStation|null>(null);
  const { body, previous, busy, reload } = usePrices(filters, true);

  useEffect(() => {
    const query = new URLSearchParams(location.search);
    if (publicLive) {
      try {
        const saved = localStorage.getItem(modeKey);
        if (saved === "passive" || saved === "full") setMode(saved);
        setTrip(loadTrip(localStorage.getItem(tripKey)));
      } catch { setLocalError(true) }
    }
    const start = publicLive && query.get("tab") === "fuel" ? "fuel" : tabs.find(([id]) => id === query.get("tab"))?.[0] ?? "dashboard";
    let p = initialPreferences;
    try {
      p = loadPreferences(localStorage.getItem(demoKey));
    } catch {
      setStorageFailed(true);
    }
    let g=loadGarage(null,null,p);
    try{g=loadGarage(localStorage.getItem(GARAGE_KEY),localStorage.getItem(VEHICLE_PROFILE_KEY),p)}catch{setGarageStorageFailed(true)}
    setGarage(g);setGarageLoaded(true);
    const v=activeVehicle(g);p={...p,grade:v.grade,litres:v.usualLitres};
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
    window.history.replaceState(window.history.state, "", uiPath("/prices?" + params));
  }, [filters, tab, emptyDashboard]);

  function persistPreferences(next:Preferences){
    setPrefs(next);
    try {
      localStorage.setItem(demoKey, JSON.stringify(next));
      setStorageFailed(false);
    } catch {
      setStorageFailed(true);
    }
  }
  function persistGarage(next:Garage){
    setGarage(next);
    try{localStorage.setItem(GARAGE_KEY,JSON.stringify(next));setGarageStorageFailed(false)}catch{setGarageStorageFailed(true)}
  }
  function update(changes: Partial<Preferences>) {
    const next={...prefs,...changes};
    // Editing the default in Settings also clears any comparison-only override.
    if (publicLive && changes.minimum !== undefined && trip.minimum !== null) onTrip({ ...trip, minimum: null });
    if(garageLoaded&&(changes.grade!==undefined||changes.litres!==undefined)){
      const g=patchGaragePreferences(garage,changes),v=activeVehicle(g);
      next.grade=v.grade;next.litres=v.usualLitres;if(g!==garage)persistGarage(g);
    }
    persistPreferences(next);
  }
  function applyGarage(next:Garage){
    const v=activeVehicle(next);persistGarage(next);persistPreferences({...prefs,grade:v.grade,litres:v.usualLitres});
    setFilters(current=>current&&{...current,grade:v.grade});
  }
  function switchVehicle(id:string){if(id!==garage.activeId)applyGarage(selectGarageVehicle(garage,id))}
  function saveVehicle(v:Vehicle){applyGarage(saveGarageVehicle(garage,v))}
  function archiveVehicle(id:string){applyGarage(archiveGarageVehicle(garage,id))}
  function restoreVehicle(id:string){applyGarage(restoreGarageVehicle(garage,id))}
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
    setLogStation(next === "fuel" && id ? id : null);
    setLinkedDashboard(false);
    setSearch(
      next === "stations" && id ? (board?.sites?.find((s) => s.id === id)?.name ?? "") : suburb,
    );
    setFocusStation(next === "stations" ? id : undefined);
    if (id) choose(id);
    else if (prefs.primary && (next === "dashboard" || next === "wallet" || next === "settings" || next === "fuel"))
      choose(prefs.primary);
    setTab(next);
    window.scrollTo({ top: 0, behavior: "instant" });
  }
  function setFavourite(id: string | null) {
    if (id) choose(id);
    update({ primary: id });
  }
  const ready = useLiveForecast(body?.state === "ready" ? body : null);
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
          livePrediction: undefined,
          combinedHistory: undefined,
        }
      : previous && tab === "cycle"
        ? previous
        : null);
  const grade = filters?.grade ?? prefs.grade;
  const active = { ...prefs, grade };
  const personal = usePersonalFuel(ready, grade, displayedStationId??"",garage,garageLoaded,switchVehicle);
  const gradePicker = <FuelPicker compact value={grade} change={changeGrade} />;
  const day = board?.history?.day ?? board?.timing?.day;
  const date = new Date(personal.clock + 10 * 3600000).toISOString().slice(0, 10);
  const refillProps = {
    personal, board: emptyDashboard ? null : ready, grade, favourite: prefs.primary,
    usualLitres: active.litres, onUseLitres: (litres: number) => update({ litres }),
    mode, onMode, openSettings: () => go("settings"), openHistory: () => go("fuel"),
    openAlerts: () => go("settings"),
  };
  const WalletView = publicLive ? Wallet : DemoWallet;
  const liveTitle = liveTabs.find(([id]) => id === tab)?.[1] ?? (tab === "cycle" ? "Price cycle" : "Settings");
  const liveSubtitle = tab === "dashboard"
    ? new Intl.DateTimeFormat("en-AU", { weekday:"long", day:"numeric", month:"long", timeZone:"Australia/Brisbane" }).format(personal.clock)
    : tab === "stations" ? "Queensland fuel prices" : descriptions[tab];
  const toolbar = <DashboardToolbar station={toolbarStation} stationId={displayedStationId} primary={prefs.primary}
    grade={grade} loaded={!!filters} onApply={applyDashboardPreferences} onBrowse={fuel=>{
      applyDashboardPreferences(fuel);go("stations");
    }}/>;
  const footer = (
    <div className="ft-foot">
      <span>{publicLive ? (board?.source === "qld" ? "Feed checked " + new Intl.DateTimeFormat("en-AU",{timeZone:"Australia/Brisbane",day:"numeric",month:"short",hour:"numeric",minute:"2-digit"}).format(board.checkedAt) + " AEST" : busy ? "Checking prices…" : "Live prices unavailable") : <>{day != null && <>Simulated day {day + 1} · </>}Test prices only</>}</span>
      <button onClick={reload} disabled={busy} aria-label="Refresh prices">
        <RefreshCw size={14} />
        Refresh
      </button>
    </div>
  );
  return (
    <div className={publicLive ? "ft-app ft-redesign" : "ft-app"}>
      <header className="ft-top" data-dashboard={tab==="dashboard"}>
        <button
          className="ft-brand"
          onClick={() => go("dashboard")}
          aria-label={publicLive ? "FuelTiming home" : "FuelTiming dashboard"}
        >
          <span className="ft-brand-mark">
            <TrendingUp size={21} />
          </span>
          {publicLive ? <span>Fuel<b>Timing</b></span> : tab === "dashboard" ? <span className="ft-brand-wordmark">Fuel<b>Timing</b><small>Simulated</small></span> : <>Fuel<b>Timing</b></>}
        </button>
        {publicLive && <nav className="ft-main-nav" aria-label="FuelTiming">
          {liveTabs.map(([id, label, Icon]) => <button key={id} aria-current={tab === id || (tab === "cycle" && id === "dashboard") ? "page" : undefined} onClick={() => go(id)}>
            <Icon size={20} aria-hidden/>{label}
          </button>)}
        </nav>}
        <div className="ft-status">
          {publicLive ? <>
            {tab !== "settings" && <LivePushAlerts board={emptyDashboard ? null : ready}/>}
            <button className="ft-gear" onClick={() => go(tab === "settings" ? "dashboard" : "settings")} aria-label={tab === "settings" ? "Back to Today" : "Settings"}>
              {tab === "settings" ? <ArrowLeft size={20}/> : <Settings size={21}/>}
            </button>
          </> : <>
            {tab==="dashboard" ? toolbar : <span>Simulated</span>}
            <PushAlerts board={emptyDashboard ? null : ready} hostedDemo={hostedDemo} personal={personal} />
          </>}
        </div>
      </header>
      <main className="ft-content" data-tab={tab} aria-busy={busy}>
        {publicLive ? <div className="ft-heading">
          <div>
            {(tab === "cycle") && <button className="ft-back" onClick={() => go("dashboard")}><ArrowLeft size={16}/> Today</button>}
            <h1>{liveTitle}</h1><p>{liveSubtitle}</p>
          </div>
          {tab === "dashboard" ? <div className="ft-context">
            <button className="ft-litres" onClick={() => go("settings")} aria-label="Vehicle and usual fill settings"><CarFront size={18}/>{prefs.litres} L</button>
            {toolbar}
          </div> : tab === "wallet" || tab === "cycle" || (tab === "stations" && !board) ? gradePicker : null}
        </div> : tab !== "dashboard" && (tab !== "stations" || !board) && (
          <div className="ft-heading">
            <div>
              <h1>{tabs.find(([id]) => id === tab)?.[1]}</h1>
              {descriptions[tab] && <p>{descriptions[tab]}</p>}
            </div>
            {tab !== "settings" && gradePicker}
          </div>
        )}
        {(storageFailed||garageStorageFailed||localError) && (
          <p className="ft-note" role="status">
            Your browser blocked saving. Changes last until you close or refresh this page.
          </p>
        )}
        {publicLive && tab === "dashboard" && (emptyDashboard || !board) && !!body && <RefillCard {...refillProps}/>}
        {!publicLive && tab === "dashboard" && (emptyDashboard || !board) && <FuelCard personal={personal} board={null} grade={grade} usualLitres={prefs.litres} onUseLitres={litres=>update({litres})}/>}
        {publicLive && tab === "fuel" ? (
          <><MyFuel {...refillProps} logStation={logStation} onLogOpened={() => setLogStation(null)}/>{footer}</>
        ) : tab === "settings" ? (
          <>
            <div className="ft-options ft-settings-stack">
              {publicLive&&<LivePushAlerts board={ready} variant="settings"/>}
              <DemoSettings board={board} prefs={active} update={update}
                changeGrade={changeGrade} viewPlace={place=>go("stations",undefined,place)}
                geoKey={geoKey} setGeoKey={setGeoKey} garage={garage} garageLoaded={garageLoaded} personal={personal}
                onSelectVehicle={switchVehicle} onSaveVehicle={saveVehicle} onArchiveVehicle={archiveVehicle} onRestoreVehicle={restoreVehicle}/>
              {hostedDemo&&<section className="ft-card ft-validation-link"><h2>Internal testing</h2><a href="/validation">Open validation lab</a></section>}
            </div>
            {footer}
          </>
        ) : emptyDashboard ? (
          <section className="ft-card ft-notice">
            <Star size={28} aria-hidden />
            <h2>No favourite station</h2>
            <p>{publicLive ? "Open a station and choose “Set as my usual stop” to see its prices and outlook here." : "Tap a star in Stations to see that station’s price and history here."}</p>
            <button className="ft-action" onClick={() => go("stations")}>
              Choose a station
            </button>
          </section>
        ) : board ? (
          <>
            {tab === "dashboard" && (publicLive ? (
              <Today board={board} prefs={active} date={date} personal={personal} mode={mode}
                trip={trip} onTrip={onTrip} onDays={forecastDays=>update({forecastDays})}
                openStation={id=>go("stations",id)} openCycle={()=>go("cycle")}>
                <RefillCard {...refillProps}/>
              </Today>
            ) : (
              <Dashboard
                board={board}
                prefs={active}
                date={date}
                go={go}
                personal={personal}
                onUseLitres={litres=>update({litres})}
                onForecastDays={forecastDays=>update({forecastDays})}
              />
            ))}
            {tab === "cycle" && <Cycle board={board} primary={prefs.primary} choose={choose} viewStation={id => go("stations", id)} litres={active.litres} now={personal.clock} />}
            {tab === "stations" && (
              <Stations
                trip={publicLive ? trip : undefined}
                onTrip={publicLive ? onTrip : undefined}
                onFuel={publicLive ? id => go("fuel", id) : undefined}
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
              <WalletView board={board} prefs={active} date={date} update={update} viewStation={id => go("stations",id)} />
            )}
            {tab !== "stations" && tab !== "dashboard" && footer}
          </>
        ) : body && body.state !== "ready" ? (
          <section className="ft-card ft-notice" role="status">
            <CircleAlert />
            <p>{messages[body.state]}</p>
            {publicLive && tab==="dashboard" && <p>Check your fuel gauge. We can’t recommend waiting without a current forecast.</p>}
            <button onClick={reload} className="ft-action">
              Try again
            </button>
            <a href={uiPath("/replay")}>Historical replay</a>
          </section>
        ) : (
          <div className="ft-notice" role="status">
            Checking prices…
          </div>
        )}
        {publicLive && tab === "dashboard" && ready && footer}
      </main>
      {!publicLive && <nav className="ft-tabs" aria-label="FuelTiming">
        {tabs.map(([id, title, Icon]) => (
          <button key={id} aria-current={tab === id ? "page" : undefined} onClick={() => go(id)}>
            <Icon size={22} />
            {title}
          </button>
        ))}
      </nav>}
    </div>
  );
}

