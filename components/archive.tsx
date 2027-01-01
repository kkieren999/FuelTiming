"use client";
import { publicLive, uiPath, pricesPath } from "../lib/public-deployment";


import { useEffect, useMemo, useRef, useState } from "react";
import {
  CalendarDays,
  CarFront,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Gauge,
  Heart,
  History,
  LayoutGrid,
  MapPin,
  RotateCcw,
  Radio,
  Wallet,
  X,
} from "lucide-react";
import { analyse } from "../lib/forecast";
import {
  compareStations,
  dateAt,
  defaults,
  formatDate,
  indexOfDate,
  restore,
  storageKey,
  toggle,
  type Settings,
  type Vehicle,
} from "../lib/replay";
import type { Market } from "../lib/types";
import { Overview } from "./overview";
import { Directory, ProfileEditor, WalletPage } from "./settings";
import { BacktestPage, Method, type ResultFilters } from "./performance";

const tabs = [
  { name: "Overview", icon: LayoutGrid },
  { name: "Stations", icon: MapPin },
  { name: "Wallet", icon: Wallet },
  { name: "Backtest", icon: History },
] as const;
type Tab = (typeof tabs)[number]["name"];
type Modal = "Replay date" | "Your vehicles" | "About this replay" | "Choose a station";

function Logo() {
  return (
    <span className="wordmark">
      <span className="mark" aria-hidden="true" />
      Fuel<span>Timing</span>
    </span>
  );
}

export default function Home() {
  const [data, setData] = useState<Market | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    fetch(uiPath("/market.json"), { signal: abort.signal })
      .then((res) => {
        if (!res.ok) throw Error();
        return res.json();
      })
      .then((m) => {
        if (!m.stations?.length) throw Error();
        setData(m);
      })
      .catch(() => {
        if (!abort.signal.aborted) setFailed(true);
      });
    return () => abort.abort();
  }, []);
  if (!data)
    return (
      <main className="loading" role="status">
        <Logo />
        {failed ? (
          <>
            <p>Couldn’t load the Brisbane archive.</p>
            <button className="primary" onClick={() => location.reload()}>
              Try again
            </button>
          </>
        ) : (
          <p>Loading Brisbane prices…</p>
        )}
      </main>
    );
  return <Dashboard data={data} />;
}

function Dashboard({ data }: { data: Market }) {
  const [prefs, setPrefs] = useState<Settings>(() => {
    try {
      return restore(data, localStorage.getItem(storageKey));
    } catch {
      return defaults(data);
    }
  });
  const [localError, setLocalError] = useState(false);
  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(prefs));
    } catch {
      setLocalError(true);
    }
  }, [prefs]);
  const [tab, setTab] = useState<Tab>("Overview");
  const [modal, setModal] = useState<Modal | null>(null);
  const [replayFrom, setReplayFrom] = useState<{ index: number; station: string } | null>(null);
  const [filters, setFilters] = useState<ResultFilters>({
    sample: false,
    yearOnly: false,
    tier: "All",
  });
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current;
    if (modal && !node?.open) node?.showModal();
    if (!modal && node?.open) node.close();
  }, [modal]);
  const vehicle = prefs.vehicles[prefs.active];
  const { grade } = vehicle;
  const { date } = prefs;
  const station = data.stations.find((s) => s.id === prefs.station)!;
  const analysis = useMemo(() => analyse(data, grade), [data, grade]);
  const index = indexOfDate(data.start, date);
  const last = indexOfDate(data.start, data.end);
  const rows = useMemo(() => compareStations(data, prefs, station), [data, prefs, station]);
  const current = rows.find((r) => r.station === station)!;
  const favorite = prefs.favourite.includes(station.id);
  function patch(values: Partial<Settings>) {
    setPrefs((prev) => ({ ...prev, ...values }));
  }
  function updateVehicle(values: Partial<Vehicle>) {
    patch({
      vehicles: prefs.vehicles.map((v, i) => (i === prefs.active ? { ...v, ...values } : v)),
    });
  }
  function navigate(to: Tab) {
    setModal(null);
    if (to !== "Overview") setReplayFrom(null);
    setTab(to);
    window.scrollTo({ top: 0, behavior: "instant" });
  }
  function selectStation(id: string) {
    patch({ station: id });
    setFilters((prev) => ({ ...prev, sample: false }));
    setReplayFrom(null);
    navigate(tab === "Backtest" ? "Backtest" : "Overview");
  }
  function move(day: number) {
    patch({ date: dateAt(data.start, Math.max(0, Math.min(last, day))) });
  }
  function pickDay(i: number) {
    if (i === index) setModal("Replay date");
    else {
      move(i);
      navigate("Overview");
    }
  }
  function changeFav(id: string) {
    patch({ favourite: toggle(prefs.favourite, id) });
  }
  const directoryProps = { rows, prefs, selectStation, changeFav };
  return (
    <>
      <header className="top">
        <div className="container header-inner">
          <button
            className="brand"
            aria-label="FuelTiming home"
            onClick={() => navigate("Overview")}
          >
            <Logo />
          </button>
          <nav aria-label="Primary">
            <a href={uiPath(`/prices?station=${station.id}&grade=${grade}`)}>
              <Radio />
              Prices
            </a>
            {tabs.map(({ name, icon: Icon }) => (
              <button
                key={name}
                aria-current={tab === name ? "page" : undefined}
                onClick={() => navigate(name)}
              >
                <Icon />
                {name}
                {name === "Wallet" && prefs.enabled.length > 0 && (
                  <span className="wallet-count">{prefs.enabled.length}</span>
                )}
              </button>
            ))}
          </nav>
          <div className="header-actions">
            <button
              className="help"
              aria-label="About this replay"
              onClick={() => setModal("About this replay")}
            >
              <CircleHelp size={19} />
            </button>
            <button className="vehicle" onClick={() => setModal("Your vehicles")}>
              <CarFront size={18} />
              <span>{vehicle.name}</span>
              <ChevronDown size={15} />
            </button>
          </div>
        </div>
      </header>
      <main className="container main">
        {localError && (
          <p role="status">Browser storage is unavailable. Preferences will reset on reload.</p>
        )}
        {replayFrom != null && tab === "Overview" && (
          <button
            className="return link"
            onClick={() => {
              patch({ station: replayFrom.station, date: dateAt(data.start, replayFrom.index) });
              setReplayFrom(null);
              navigate("Backtest");
            }}
          >
            <ChevronLeft />
            Back to results through {formatDate(dateAt(data.start, replayFrom.index))}
          </button>
        )}
        <div className="title-bar">
          <div className="headline">
            {tab === "Overview" ? (
              <>
                <div className="eyebrow">
                  <MapPin size={14} />
                  {station.address}, {station.suburb}
                </div>
                <div className="station-line">
                  <h1>
                    <button onClick={() => setModal("Choose a station")}>
                      {station.name} <ChevronDown size={21} />
                    </button>
                  </h1>
                  <button
                    className="heart"
                    aria-pressed={favorite}
                    aria-label={favorite ? "Remove favourite" : "Save favourite"}
                    onClick={() => changeFav(station.id)}
                  >
                    <Heart size={19} fill={favorite ? "currentColor" : "none"} />
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="eyebrow">
                  {tab === "Backtest" && !filters.sample ? (
                    <>
                      <Gauge />
                      {station.name}
                    </>
                  ) : (
                    <>
                      <MapPin />
                      Brisbane, QLD
                    </>
                  )}
                </div>
                <h1>
                  {tab === "Wallet"
                    ? "Discount wallet"
                    : tab === "Backtest"
                      ? "Signal backtest"
                      : "Fuel stations"}
                </h1>
              </>
            )}
          </div>
          <div className="controls">
            <div className="replay">
              <button
                aria-label="Previous day"
                disabled={index <= 0}
                onClick={() => move(index - 1)}
              >
                <ChevronLeft />
              </button>
              <button className="date" onClick={() => setModal("Replay date")}>
                <CalendarDays />
                <span>Replay</span>
                <b>{formatDate(date)}</b>
              </button>
              <button
                aria-label="Next day"
                disabled={index >= last}
                onClick={() => move(index + 1)}
              >
                <ChevronRight />
              </button>
            </div>
            <div className="segments grade" aria-label="Fuel grade">
              {(["E10", "U91"] as const).map((g) => (
                <button
                  key={g}
                  aria-pressed={grade === g}
                  onClick={() => updateVehicle({ grade: g })}
                >
                  {g}
                </button>
              ))}
            </div>
          </div>
        </div>
        {tab === "Overview" && (
          <Overview
            {...{ prefs, analysis, data, index, rows, current, pickDay, selectStation }}
            updateLitres={(litres) => updateVehicle({ litres })}
            openWallet={() => navigate("Wallet")}
            openStations={() => navigate("Stations")}
            openBacktest={() => navigate("Backtest")}
            about={() => setModal("About this replay")}
          />
        )}
        {tab === "Stations" && <Directory {...directoryProps} />}
        {tab === "Wallet" && (
          <WalletPage
            key={date + grade}
            {...{ prefs, patch, current, data }}
            done={() => navigate("Overview")}
          />
        )}
        {tab === "Backtest" && (
          <BacktestPage
            {...{ data, prefs, index, analysis, station }}
            choose={() => setModal("Choose a station")}
            filters={filters}
            setFilters={setFilters}
            onReplay={(day, id) => {
              setReplayFrom({ index, station: station.id });
              patch({ station: id, date: dateAt(data.start, day) });
              navigate("Overview");
            }}
          />
        )}
        <footer>
          <span>
            <History size={15} /> Historical replay · {formatDate(data.start)} –{" "}
            {formatDate(data.end)} AEST
          </span>
          <span>
            Adapted from{" "}
            <a
              href="https://www.data.qld.gov.au/dataset/fuel-price-reporting-2025"
              target="_blank"
              rel="noreferrer"
            >
              QLD Treasury 2025
            </a>{" "}
            &amp;{" "}
            <a
              href="https://www.data.qld.gov.au/dataset/fuel-price-reporting-2026"
              target="_blank"
              rel="noreferrer"
            >
              2026
            </a>{" "}
            ·{" "}
            <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">
              CC BY 4.0
            </a>
          </span>
        </footer>
      </main>
      <dialog
        ref={dialog}
        aria-labelledby="dialog-name"
        onCancel={() => setModal(null)}
        onClick={(e) => {
          if (e.target === dialog.current) setModal(null);
        }}
      >
        {modal && (
          <div className="dialog-inner">
            <div className="between dialog-head">
              <h2 id="dialog-name">{modal}</h2>
              <button aria-label="Close" className="icon-btn" onClick={() => setModal(null)}>
                <X />
              </button>
            </div>
            {modal === "Replay date" && (
              <DatePicker
                data={data}
                date={date}
                onSave={(d) => {
                  patch({ date: d });
                  setModal(null);
                }}
              />
            )}
            {modal === "Your vehicles" && (
              <ProfileEditor
                prefs={prefs}
                save={(p) => {
                  patch(p);
                  setModal(null);
                }}
              />
            )}
            {modal === "About this replay" && <Method />}
            {modal === "Choose a station" && <Directory {...directoryProps} compact />}
          </div>
        )}
      </dialog>
    </>
  );
}

function DatePicker({
  data,
  date,
  onSave,
}: {
  data: Market;
  date: string;
  onSave: (date: string) => void;
}) {
  const [draft, setDraft] = useState(date);
  const valid = draft >= data.start && draft <= data.end;
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) onSave(draft);
      }}
    >
      <p className="muted">
        Step back through Brisbane prices. Each forecast uses only information available by the end
        of your selected day.
      </p>
      <label className="field">
        Day in Brisbane
        <input
          required
          type="date"
          min={data.start}
          max={data.end}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
      </label>
      <div>
        <input
          className="range"
          aria-label="Replay day"
          type="range"
          min={0}
          max={indexOfDate(data.start, data.end)}
          value={valid ? indexOfDate(data.start, draft) : 0}
          onChange={(e) => setDraft(dateAt(data.start, Number(e.target.value)))}
        />
        <div className="between subtle">
          <span>{formatDate(data.start)}</span>
          <span>{formatDate(data.end)}</span>
        </div>
      </div>
      <div className="quick">
        {[
          ["Mid-Sep 2025", "2025-09-15"],
          ["Mid-Mar 2026", "2026-03-15"],
          ["20 May 2026", "2026-05-20"],
          ["Latest", data.end],
        ].map(([label, d]) => (
          <button key={label} type="button" className="outline" onClick={() => setDraft(d)}>
            {label}
          </button>
        ))}
      </div>
      <button type="submit" disabled={!valid} className="primary">
        <RotateCcw size={16} />
        Replay {valid ? formatDate(draft) : "selected date"}
      </button>
    </form>
  );
}
