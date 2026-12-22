import {
  ArrowRight,
  ArrowDownRight,
  ArrowUpRight,
  ChevronRight,
  Fuel,
  Heart,
  Info,
  LockKeyhole,
  TrendingDown,
  TrendingUp,
  Wallet,
  Activity,
  CircleHelp,
  Eye,
  BellRing,
} from "lucide-react";
import { PriceHistory, PriceDial } from "./charts";
import { byPrice, cost, money, dateAt, formatDate, type Row, type Settings } from "../lib/replay";
import { isSevenEleven, isLockActive } from "../lib/discounts";
import type { Analysis } from "../lib/forecast";
import type { Market } from "../lib/types";

const brandColours: Record<string, [string, string, string]> = {
  "7 Eleven": ["7E", "#006451", "#e4f4ed"],
  "Reddy Express": ["RE", "#af3624", "#ffefda"],
  BP: ["bp", "#33710a", "#eaf5d6"],
  "Freedom Fuels": ["FF", "#036858", "#dff5ed"],
  "Metro Fuel": ["M", "#1565ae", "#e5f0fc"],
  Liberty: ["L", "#ae353b", "#ffebee"],
  Caltex: ["C", "#c12f42", "#feeaed"],
  Ampol: ["A", "#27457a", "#e7eefa"],
  "EG Ampol": ["EG", "#14557d", "#dfedfa"],
  United: ["U", "#a03a67", "#fbeaf5"],
};
export function StationRow({
  row,
  select,
  favourite,
  toggleFav,
}: {
  row: Row;
  select: () => void;
  favourite?: boolean;
  toggleFav?: () => void;
}) {
  const { station, deal, pump, km } = row;
  const style = brandColours[station.brand];
  return (
    <div className="station-row">
      <button className="station-item" onClick={select}>
        <span className="brand-tile" style={style ? { color: style[1], background: style[2] } : {}}>
          {style ? style[0] : <Fuel />}
        </span>
        <span className="row-title">
          <strong>{station.name}</strong>
          <small>
            {km < 0.01 ? "Selected station" : km.toFixed(1) + " km"}
            {toggleFav ? " · " + station.suburb : ""}
            {deal?.offer ? " · " + deal.offer : ""}
          </small>
        </span>
        <span className="station-price">
          {deal?.discount ? <del>{pump?.toFixed(1)}¢</del> : null}
          {deal ? deal.price.toFixed(1) + "¢" : "—"}
        </span>
        {!toggleFav && <ChevronRight size={16} />}
      </button>
      {toggleFav && (
        <button
          className="heart"
          aria-label={`${favourite ? "Remove" : "Save"} ${station.name} ${favourite ? "from" : "to"} favourites`}
          aria-pressed={favourite}
          onClick={toggleFav}
        >
          <Heart size={18} fill={favourite ? "currentColor" : "none"} />
        </button>
      )}
    </div>
  );
}
type Props = {
  data: Market;
  analysis: Analysis;
  index: number;
  current: Row;
  rows: Row[];
  prefs: Settings;
  updateLitres: (litres: number) => void;
  openWallet: () => void;
  openStations: () => void;
  openBacktest: () => void;
  pickDay: (index: number) => void;
  selectStation: (id: string) => void;
  about: () => void;
};

export function Overview({
  data,
  analysis,
  index,
  current,
  rows,
  prefs,
  updateLitres,
  openWallet,
  openStations,
  openBacktest,
  pickDay,
  selectStation,
  about,
}: Props) {
  const { station, pump, deal } = current;
  const { grade, litres, capacity } = prefs.vehicles[prefs.active];
  const signal = analysis.forecast(station.id, index);
  const alert = signal?.alert;
  const history = analysis.alerts(station.id, index);
  const alternatives = rows
    .filter((r) => r.deal && station.id !== r.station.id && r.km <= 5)
    .sort(byPrice);
  const best = alternatives[0];
  const median = analysis.market[index];
  const diff = deal && median != null ? Math.round((deal.price - median) * 10) / 10 : null;
  const cheaper = best?.deal && deal ? Math.round((deal.price - best.deal.price) * 10) / 10 : 0;
  const seven = rows
    .filter((r) => isSevenEleven(r.station) && r.km < 5 && r.pump != null)
    .sort(byPrice)[0];
  const showLock =
    alert?.kind === "Fill up" &&
    seven?.pump != null &&
    !isLockActive(prefs.lock, grade, prefs.date);
  const description =
    alert?.kind === "Watch"
      ? alert.reason + " Check again before you fill up."
      : signal?.action === "Wait" && signal.phase === "Falling"
        ? "Brisbane prices are falling. If you have enough fuel, check again tomorrow."
        : signal?.reasons.join(" ");
  return (
    <div className="overview">
      <section className="hero" data-alert={alert?.kind}>
        {signal && pump != null ? (
          <>
            <div className="advice">
              {alert ? (
                <div className="badge">
                  {alert.kind === "Watch" ? <Eye /> : <BellRing />}
                  {alert.kind} alert
                </div>
              ) : (
                <div className="badge">
                  {signal.phase === "Falling" ? (
                    <TrendingDown />
                  ) : signal.phase === "Rising" ? (
                    <TrendingUp />
                  ) : (
                    <Activity />
                  )}
                  {signal.phase === "Unknown"
                    ? "Limited history"
                    : signal.phase.startsWith("Near")
                      ? signal.phase
                      : "Market " + signal.phase.toLowerCase()}
                </div>
              )}
              <h2>
                {signal.action === "Buy"
                  ? "Fill up today"
                  : signal.action === "Wait"
                    ? "Wait to fill up"
                    : alert?.kind === "Watch"
                      ? "Watch prices"
                      : "Keep checking"}
              </h2>
              <p>
                {alert?.kind === "Fill up" && "A rise of 10¢/L or more is possible within a week. "}
                {description}
              </p>
              <button
                className="signal-btn"
                onClick={() =>
                  document
                    .getElementById("signals")
                    ?.scrollIntoView({ behavior: "smooth", block: "center" })
                }
              >
                View market signals <ArrowRight size={16} />
              </button>
            </div>
            <PriceDial low={signal.low} high={signal.high} pump={pump} />
          </>
        ) : (
          <div className="advice no-data">
            <div className="badge">
              <Info />
              No price available
            </div>
            <h2>No {grade} quote</h2>
            <p>
              There’s no reliable closing price for this station on the selected date. Change the
              day, fuel or station.
            </p>
            <button className="signal-btn" onClick={openStations}>
              Find stations <ArrowRight size={16} />
            </button>
          </div>
        )}
      </section>

      <section className="panel calculator">
        <div className="between">
          <h2>Fill calculator</h2>
          <Fuel size={19} />
        </div>
        <div className="between fill-row">
          <strong>{deal ? money(cost(deal.price, litres)) : "—"}</strong>
          <label htmlFor="volume">{litres} L</label>
        </div>
        <input
          id="volume"
          aria-label="Litres to fill"
          className="range"
          type="range"
          min={5}
          max={capacity}
          value={litres}
          onChange={(e) => updateLitres(Number(e.target.value))}
          style={{
            background: `linear-gradient(to right, var(--green) ${(100 * (litres - 5)) / Math.max(1, capacity - 5)}%, #e6eae8 0)`,
          }}
        />
        <div className="between subtle">
          <span>5 L</span>
          <span>{capacity} L</span>
        </div>
        <div className="between net">
          <span>Your price</span>
          <strong>{deal ? deal.price.toFixed(1) + "¢/L" : "—"}</strong>
        </div>
        <button className="offer-line" onClick={openWallet}>
          <Wallet size={17} />
          {deal?.offer
            ? `${deal.offer} · −${deal.discount.toFixed(1)}¢/L`
            : prefs.enabled.length
              ? "Check wallet offers"
              : "Add fuel discounts"}
          <ChevronRight size={16} />
        </button>
      </section>

      {showLock && (
        <section className="notice wide">
          <LockKeyhole />
          <div>
            <strong>Consider a 7-Eleven lock</strong>
            <p>
              {seven.station.name} closed at {seven.pump!.toFixed(1)}¢/L. If you plan to fill within
              seven days, compare a simulated lock with other offers.
            </p>
          </div>
          <button className="link" onClick={openWallet}>
            Try a lock <ArrowRight />
          </button>
        </section>
      )}
      <PriceHistory
        key={station.id + grade}
        station={station}
        grade={grade}
        start={data.start}
        index={index}
        median={analysis.market}
        onPick={pickDay}
      />
      <section className="panel nearby">
        <div className="between">
          <h2>Nearby stations</h2>
          <button className="link" onClick={openStations}>
            View all <ArrowRight />
          </button>
        </div>
        <p className="muted">
          Lowest {grade} prices within 5 km
          {prefs.enabled.length || prefs.lock ? ", with offers" : ""}
        </p>
        {alternatives.slice(0, 4).map((r) => (
          <StationRow key={r.station.id} row={r} select={() => selectStation(r.station.id)} />
        ))}
        {alternatives.length === 0 && <div className="empty">No other prices nearby.</div>}
        {cheaper > 0 && (
          <p className="saving">
            <ArrowDownRight size={17} />
            Best nearby price saves {money(cost(cheaper, litres))} on {litres} L before travel.
          </p>
        )}
      </section>
      <section id="signals" className="panel signals">
        <div className="between">
          <h2>Market signals</h2>
          <button className="icon-btn" aria-label="How signals work" onClick={about}>
            <CircleHelp size={18} />
          </button>
        </div>
        <div className="stats signal-stats">
          <div>
            <span>Brisbane median</span>
            <strong>{median != null ? median.toFixed(1) + "¢" : "—"}</strong>
            <small>
              {diff == null
                ? "No comparison"
                : diff === 0
                  ? "Same as your price"
                  : `Your price is ${Math.abs(diff).toFixed(1)}¢ ${diff < 0 ? "lower" : "higher"}`}
            </small>
          </div>
          <div>
            <span>Stations up 10¢/L+</span>
            <strong>
              {signal && signal.observed ? signal.rising + " / " + signal.observed : "—"}
            </strong>
            <small>From a low in the past 3 days</small>
          </div>
          <div>
            <span>Station behaviour</span>
            <strong>{signal?.role ?? "—"}</strong>
            <small>Based on past price rises</small>
          </div>
        </div>
        <div className="leaders">
          <h3>Historical early movers</h3>
          {signal?.leaderIds.length ? (
            <div className="chips">
              {signal.leaderIds.map((id) => (
                <button key={id} onClick={() => selectStation(id)}>
                  {data.stations.find((s) => s.id === id)?.name} <ArrowUpRight />
                </button>
              ))}
            </div>
          ) : (
            <p className="muted">More completed price cycles are needed.</p>
          )}
        </div>
      </section>
      <section className="panel risk">
        <h2>Past rises of 10¢/L or more</h2>
        <p className="muted">
          {!signal
            ? "No price available to compare on this day."
            : signal.risk
              ? `Share of ${signal.samples} similar days followed by a rise.`
              : "There are fewer than 8 comparable days with known outcomes at this station."}
        </p>
        {signal?.risk?.map((value, i) => (
          <div className="risk-row" key={i}>
            <span>
              Within {i + 1} day{i === 0 ? "" : "s"}
            </span>
            <div>
              <i style={{ width: value * 100 + "%" }} />
            </div>
            <strong>{value > 0 && value < 0.01 ? "<1" : Math.round(value * 100)}%</strong>
          </div>
        ))}
        <button className="link" onClick={openBacktest}>
          Explore backtest <ArrowRight />
        </button>
      </section>
      <section className="panel wide recent-alerts">
        <div className="between wrap">
          <h2>
            <BellRing size={18} />
            Recent alerts
          </h2>
          <button className="link" onClick={openBacktest}>
            See all results <ArrowRight />
          </button>
        </div>
        <p className="muted">
          Replay completed {grade} alerts for this station. A hit means a rise of at least 10¢/L
          within seven days.
        </p>
        {history.entries.length ? (
          <div className="recent-list">
            {history.entries
              .slice(-3)
              .reverse()
              .map((e) => (
                <button key={e.day} onClick={() => pickDay(e.day)}>
                  <span className={e.kind === "Watch" ? "pill watch" : "pill"}>{e.kind}</span>
                  <span>
                    {formatDate(dateAt(data.start, e.day))}
                    <small>{e.hit ? "Rise on day " + e.leadDays : "No 10¢ rise"}</small>
                  </span>
                  <ChevronRight size={15} />
                </button>
              ))}
          </div>
        ) : (
          <p className="muted">No alerts with seven follow-up closes yet.</p>
        )}
      </section>
    </div>
  );
}
