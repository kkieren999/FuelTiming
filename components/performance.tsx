import { useMemo, useState } from "react";
import { ChevronRight, MapPin } from "lucide-react";
import { dateAt, formatDate, indexOfDate, money, type Settings } from "../lib/replay";
import type { Analysis, Score } from "../lib/forecast";
import type { Market, Station } from "../lib/types";

const percent = (v: number | null) => (v == null ? "—" : (v * 100).toFixed(1) + "%");
const signed = (v: number) => (v > 0 ? "+" : "") + v.toFixed(1) + "¢";
export function BacktestPage({
  data,
  station,
  prefs,
  index,
  analysis,
  onReplay,
  choose,
}: {
  data: Market;
  station: Station;
  prefs: Settings;
  index: number;
  analysis: Analysis;
  onReplay: (day: number) => void;
  choose: () => void;
}) {
  const [since, setSince] = useState("all");
  const first = since === "all" ? 0 : indexOfDate(data.start, "2026-01-01");
  const from = first > index ? 0 : first;
  const scores = useMemo(
    () => analysis.backtest(station.id, index, from),
    [station, index, analysis, from],
  );
  const [list, setList] = useState<"model" | "baseline">("model");
  const { model, baseline } = scores;
  const { litres, grade } = prefs.vehicles[prefs.active];
  const metrics: [string, (s: Score) => string | number][] = [
    ["Alerts", (s) => s.alerts],
    ["Correct alerts", (s) => s.hits],
    ["False alerts", (s) => s.falseAlerts],
    ["Alert precision", (s) => percent(s.precision)],
    ["Rises caught", (s) => s.hits + " of " + s.events],
    ["Missed rises", (s) => s.missed],
    ["Recall", (s) => percent(s.recall)],
    [
      "Median warning",
      (s) => (s.leadDays == null ? "—" : s.leadDays + " day" + (s.leadDays === 1 ? "" : "s")),
    ],
    ["Mean saving per litre", (s) => (s.savingsCpl == null ? "—" : signed(s.savingsCpl))],
  ];
  return (
    <div className="stack">
      <div className="panel back-intro">
        <div className="between wrap">
          <h2>Did the price jump within three days?</h2>
          <button className="link" onClick={choose}>
            <MapPin />
            Change station
          </button>
        </div>
        <p className="muted">
          A hit means {grade} rose at least 10¢/L above the alert price by the third daily close.
          Each alert is scored only after all three days are known. The final three days remain
          unscored.
        </p>
        <div className="stats">
          <div>
            <span>Successful alerts</span>
            <strong>
              {model.hits} of {model.alerts}
            </strong>
            <small>{model.falseAlerts} false alerts</small>
          </div>
          <div>
            <span>Price rises caught</span>
            <strong>
              {model.hits} of {model.events}
            </strong>
            <small>{model.missed} missed rises</small>
          </div>
          <div>
            <span>Average saving per {litres} L</span>
            <strong>
              {model.savingsCpl == null ? "—" : money((model.savingsCpl * litres) / 100)}
            </strong>
            <small>Compared with waiting 3 days</small>
          </div>
        </div>
        <div className="between wrap">
          <span className="subtle">
            {formatDate(dateAt(data.start, from))} – {formatDate(prefs.date)} · {model.days}{" "}
            eligible days
          </span>
          {prefs.date >= "2026-01-01" && (
            <div className="segments">
              <button aria-pressed={!from} onClick={() => setSince("all")}>
                All history
              </button>
              <button aria-pressed={!!from} onClick={() => setSince("2026")}>
                2026 only
              </button>
            </div>
          )}
        </div>
      </div>
      <div className="test-grid">
        <section className="panel">
          <h2>Strategy comparison</h2>
          <p className="muted">
            The simple rule flags a widespread rise while this station is still near its recent low.
            FuelTiming also considers this station’s previous responses.
          </p>
          <table>
            <thead>
              <tr>
                <th>Metric</th>
                <th>FuelTiming</th>
                <th>Simple rule</th>
              </tr>
            </thead>
            <tbody>
              {metrics.map(([label, read]) => (
                <tr key={label}>
                  <th scope="row">{label}</th>
                  <td>{read(model)}</td>
                  <td>{read(baseline)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <details>
            <summary>How to read these results</summary>
            <Method />
          </details>
        </section>
        <section className="panel">
          <div className="between wrap">
            <h2>Replay alerts</h2>
            <select
              aria-label="Alert strategy"
              value={list}
              onChange={(e) => setList(e.target.value as typeof list)}
            >
              <option value="model">FuelTiming</option>
              <option value="baseline">Simple rule</option>
            </select>
          </div>
          <p className="muted">
            Select an alert to see the outlook on that day. Each change compares the pump price with
            the close three days later.
          </p>
          <div className="alert-list">
            {[...scores[list].entries].reverse().map((e) => (
              <button key={e.day} className="alert-row" onClick={() => onReplay(e.day)}>
                <div>
                  <strong>{formatDate(dateAt(data.start, e.day))}</strong>
                  <small>
                    {station.prices[grade][e.day]?.toFixed(1)}¢ →{" "}
                    {station.prices[grade][e.day + 3]?.toFixed(1)}¢
                  </small>
                </div>
                <span className={e.hit ? "pill" : "pill muted-pill"}>
                  {e.hit ? "Hit · " + e.leadDays + "d" : "False"}
                </span>
                <b className={e.savingsCpl > 0 ? "green" : e.savingsCpl < 0 ? "danger" : ""}>
                  {signed(e.savingsCpl)}
                </b>
                <ChevronRight size={15} />
              </button>
            ))}
            {!scores[list].alerts && (
              <div className="empty">
                No completed alerts in this period. Choose a later date or another station.
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
export function Method() {
  return (
    <div className="method stack">
      <p>
        FuelTiming replays historical closing prices at Brisbane stations. It doesn’t show live
        quotes or send alerts. The area covers a sample of metropolitan Brisbane.
      </p>
      <p>
        We use the last reported pump price in Brisbane time and carry it forward for up to 30 days.
        Missing or unavailable prices create gaps. Names and brands reflect the latest archive
        records.
      </p>
      <p>
        A rising market needs at least 5% of comparable stations, and at least three sites, up 10¢/L
        from a recent low. We track how early each station usually moves. Each forecast uses only
        price history through the selected close.
      </p>
      <p>
        Rise rates describe what happened on comparable past days. Those days can overlap. Samples
        below eight are hidden. The model is experimental and hasn’t been tested live.
      </p>
      <p>
        Precision measures how many alerts preceded a rise. Recall measures how many rises were
        caught. We count distinct dates when a three-day window first crosses 10¢/L and suppress
        repeat alerts for two days.
      </p>
      <p>
        Savings compare each alert with buying three days later, including false alerts. A negative
        amount favours waiting. These calculations exclude travel costs and personal offers. Wallet
        discounts are hypothetical and apply only to price comparisons.
      </p>
      <a
        href="https://github.com/kkieren999/FuelTiming/blob/main/MODEL.md"
        target="_blank"
        rel="noreferrer"
      >
        View the full methodology ↗
      </a>
    </div>
  );
}
