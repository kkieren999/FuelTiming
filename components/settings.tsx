import { useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  CarFront,
  Check,
  Heart,
  LockKeyhole,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import {
  byDistance,
  byPrice,
  cost,
  dateAt,
  formatDate,
  money,
  toggle,
  type Row,
  type Settings,
  type Vehicle,
} from "../lib/replay";
import { offers, isLockActive, lockTerms } from "../lib/discounts";
import type { Grade, Market } from "../lib/types";
import { StationRow } from "./overview";

export function Directory({
  rows,
  prefs,
  selectStation,
  changeFav,
  compact = false,
}: {
  rows: Row[];
  prefs: Settings;
  selectStation: (id: string) => void;
  changeFav: (id: string) => void;
  compact?: boolean;
}) {
  const [filter, setFilter] = useState("");
  const [onlyFav, setOnlyFav] = useState(false);
  const [sort, setSort] = useState("distance");
  const [limit, setLimit] = useState(20);
  const [radius, setRadius] = useState("all");
  const selected = rows.find((r) => r.station.id === prefs.station)!;
  const search = filter.trim().toLowerCase().split(/\s+/);
  const matches = rows
    .filter(({ station: s, km, deal }) => {
      const haystack = [s.name, s.brand, s.suburb, s.address, s.postcode].join(" ").toLowerCase();
      return (
        (onlyFav ? prefs.favourite.includes(s.id) : !!deal) &&
        search.every((t) => haystack.includes(t)) &&
        (radius === "all" || km <= Number(radius))
      );
    })
    .sort(sort === "price" ? byPrice : byDistance);
  return (
    <div className={compact ? "directory compact" : "panel directory"}>
      <div className="toolbar">
        <label className="search">
          <Search />
          <input
            aria-label="Search stations"
            type="search"
            placeholder="Station, suburb or postcode"
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              setLimit(20);
            }}
          />
        </label>
        <button className="outline" aria-pressed={onlyFav} onClick={() => setOnlyFav(!onlyFav)}>
          <Heart size={16} fill={onlyFav ? "currentColor" : "none"} />
          Favourites ({prefs.favourite.length})
        </button>
        <select
          aria-label="Search radius"
          value={radius}
          onChange={(e) => setRadius(e.target.value)}
        >
          <option value="all">All Brisbane</option>
          {[2, 5, 10, 20].map((n) => (
            <option key={n} value={n}>
              Within {n} km
            </option>
          ))}
        </select>
        <select aria-label="Sort stations" value={sort} onChange={(e) => setSort(e.target.value)}>
          <option value="distance">Nearest first</option>
          <option value="price">Lowest price</option>
        </select>
      </div>
      <p className="muted">
        {matches.length} stations · {prefs.vehicles[prefs.active].grade} · Distances measured in a
        straight line from {selected.station.name}.
      </p>
      {matches.slice(0, limit).map((r) => (
        <StationRow
          key={r.station.id}
          row={r}
          select={() => selectStation(r.station.id)}
          favourite={prefs.favourite.includes(r.station.id)}
          toggleFav={() => changeFav(r.station.id)}
        />
      ))}
      {!matches.length && (
        <div className="empty">No matching stations. Try another search, grade or date.</div>
      )}
      {matches.length > limit && (
        <button className="outline more" onClick={() => setLimit(limit + 20)}>
          Show more
        </button>
      )}
    </div>
  );
}

type Save = (values: Partial<Settings>) => void;
export function ProfileEditor({ prefs, save }: { prefs: Settings; save: Save }) {
  const [vehicles, setVehicles] = useState(prefs.vehicles);
  const [active, setActive] = useState(prefs.active);
  const current = vehicles[active];
  function edit(update: Partial<Vehicle>) {
    setVehicles(vehicles.map((v, i) => (active === i ? { ...v, ...update } : v)));
  }
  function add() {
    setActive(vehicles.length);
    setVehicles([
      ...vehicles,
      { name: "Vehicle " + (vehicles.length + 1), capacity: 50, litres: 40, grade: current.grade },
    ]);
  }
  function remove() {
    setVehicles(vehicles.filter((_, i) => i !== active));
    setActive(0);
  }
  const valid = vehicles.every(
    (v) =>
      v.name.trim() &&
      v.capacity >= 5 &&
      v.capacity <= 100 &&
      v.litres >= 5 &&
      v.litres <= v.capacity &&
      Number.isInteger(v.capacity) &&
      Number.isInteger(v.litres),
  );
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) save({ vehicles, active });
      }}
    >
      <div className="quick">
        {vehicles.map((v, i) => (
          <button
            type="button"
            key={i}
            className="outline"
            aria-pressed={i === active}
            onClick={() => setActive(i)}
          >
            <CarFront size={16} />
            {v.name || "Unnamed"}
          </button>
        ))}
        <button type="button" className="link" onClick={add}>
          <Plus />
          Add vehicle
        </button>
      </div>
      <label className="field">
        Vehicle name
        <input
          required
          maxLength={30}
          value={current.name}
          onChange={(e) => edit({ name: e.target.value })}
        />
      </label>
      <label className="field">
        Preferred fuel
        <select value={current.grade} onChange={(e) => edit({ grade: e.target.value as Grade })}>
          <option>E10</option>
          <option>U91</option>
        </select>
      </label>
      <div className="pair">
        <label className="field">
          Tank size (L)
          <input
            type="number"
            min="5"
            max="100"
            value={current.capacity || ""}
            onChange={(e) => {
              const capacity = Number(e.target.value);
              edit({ capacity });
            }}
            required
          />
        </label>
        <label className="field">
          Usual fill (L)
          <input
            type="number"
            min="5"
            max={current.capacity}
            value={current.litres || ""}
            onChange={(e) => edit({ litres: Number(e.target.value) })}
            required
          />
        </label>
      </div>
      {!valid && (
        <small role="status">
          Give each vehicle a name and choose a fill between 5 L and its tank size (maximum 100 L).
        </small>
      )}
      <p className="muted">Profiles, favourite stations and offers stay in this browser.</p>
      <div className="between">
        {vehicles.length > 1 && (
          <button className="link danger" type="button" onClick={remove}>
            <Trash2 />
            Remove
          </button>
        )}
        <button className="primary" type="submit" disabled={!valid}>
          Save and use vehicle <Check size={16} />
        </button>
      </div>
    </form>
  );
}

export function WalletPage({
  prefs,
  patch,
  current,
  data,
  done,
}: {
  prefs: Settings;
  patch: Save;
  current: Row;
  data: Market;
  done: () => void;
}) {
  const { date, enabled, lock } = prefs;
  const { grade, litres } = prefs.vehicles[prefs.active];
  const [lockPrice, setPrice] = useState(lock ? String(lock.price) : "");
  const [start, setStart] = useState(lock?.start ?? date);
  const [lockGrade, setGrade] = useState(lock?.grade ?? grade);
  const [editing, setEditing] = useState(!lock);
  const { deal, station } = current;
  return (
    <div className="two-col">
      <section className="panel wallet">
        <div className="between">
          <h2>Your offers</h2>
          <span className="pill">{enabled.length} selected</span>
        </div>
        <p className="muted">
          Choose discounts you qualify for. This applies December 2026 terms to replayed prices,
          assuming valid vouchers and participating sites. Accounts are never linked.
        </p>
        {offers.map((o) => (
          <div className="offer" key={o.id}>
            <div>
              <h3>{o.name}</h3>
              <p className="muted">
                {o.description}{" "}
                <a href={o.url} target="_blank" rel="noreferrer">
                  Terms <ArrowUpRight size={12} />
                </a>
              </p>
            </div>
            <strong>{o.rate}</strong>
            <button
              role="switch"
              aria-label={o.name}
              aria-checked={enabled.includes(o.id)}
              className="switch"
              onClick={() => patch({ enabled: toggle(enabled, o.id) })}
            >
              <span />
            </button>
          </div>
        ))}
      </section>
      <aside className="stack">
        <section className="panel stack">
          <h2>{station.name}</h2>
          <div className="between">
            <span>Pump price</span>
            <b>{current.pump == null ? "—" : current.pump.toFixed(1) + "¢/L"}</b>
          </div>
          <div className="between">
            <span>{deal?.offer || "No matching offer"}</span>
            <b className="green">{deal?.discount ? "−" + deal.discount.toFixed(1) + "¢/L" : "—"}</b>
          </div>
          <div className="between net">
            <span>{litres} L total</span>
            <strong>{deal ? money(cost(deal.price, litres)) : "—"}</strong>
          </div>
          <button className="primary" onClick={done}>
            Back to overview <ArrowRight />
          </button>
        </section>
        <section className="panel stack">
          <h2>
            <LockKeyhole size={19} />
            7-Eleven Fuel Lock
          </h2>
          <p className="muted">
            Simulate one fill over seven replay days. Savings are capped at 25¢/L. A lock and other
            7-Eleven discounts can’t be combined.{" "}
            <a href={lockTerms} target="_blank" rel="noreferrer">
              Terms ↗
            </a>
          </p>
          {lock && !editing ? (
            <>
              <div className="between">
                <strong>
                  {lock.grade} · {lock.price.toFixed(1)}¢/L
                </strong>
                <span className="pill">
                  {isLockActive(lock, grade, date)
                    ? "Active"
                    : grade !== lock.grade
                      ? "Other grade"
                      : date < lock.start
                        ? "Upcoming"
                        : "Expired"}
                </span>
              </div>
              <small>
                {formatDate(lock.start)} – {formatDate(dateAt(lock.start, 6))}
              </small>
              <div className="between">
                <button className="link" onClick={() => setEditing(true)}>
                  Edit lock
                </button>
                <button
                  className="link danger"
                  onClick={() => {
                    patch({ lock: null });
                    setPrice("");
                    setStart(date);
                    setGrade(grade);
                    setEditing(true);
                  }}
                >
                  Mark used / remove
                </button>
              </div>
            </>
          ) : (
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                patch({ lock: { price: Number(lockPrice), grade: lockGrade, start } });
                setEditing(false);
              }}
            >
              <div className="pair">
                <label className="field">
                  Price (¢/L)
                  <input
                    type="number"
                    required
                    min="90"
                    max="350"
                    step="0.1"
                    value={lockPrice}
                    placeholder="159.9"
                    onChange={(e) => setPrice(e.target.value)}
                  />
                </label>
                <label className="field">
                  Grade
                  <select value={lockGrade} onChange={(e) => setGrade(e.target.value as Grade)}>
                    <option>E10</option>
                    <option>U91</option>
                  </select>
                </label>
              </div>
              <label className="field">
                Lock date
                <input
                  type="date"
                  required
                  min={data.start}
                  max={data.end}
                  value={start}
                  onChange={(e) => setStart(e.target.value)}
                />
              </label>
              <button type="submit" className="outline">
                Save simulated lock
              </button>
            </form>
          )}
        </section>
      </aside>
    </div>
  );
}
