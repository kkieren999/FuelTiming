import { useMemo, useState } from "react";
import { ChevronRight, MapPin } from "lucide-react";
import { dateAt, formatDate, indexOfDate, money, type Settings } from "../lib/replay";
import type { Analysis } from "../lib/forecast";
import { ALERT_DAYS, type AlertCounts } from "../lib/alerts";
import type { Market, Station } from "../lib/types";

const percent = (v: number | null) => (v == null ? "—" : (v * 100).toFixed(2) + "%");
const signed = (v: number) => (v > 0 ? "+" : "") + v.toFixed(1) + "¢";
const number = (n: number) => n.toLocaleString("en-AU");
export type ResultFilters = {
  sample: boolean;
  yearOnly: boolean;
  tier: "All" | "Fill up" | "Watch";
};

export function BacktestPage({
  data,
  station,
  prefs,
  index,
  analysis,
  onReplay,
  choose,
  filters,
  setFilters,
}: {
  data: Market;
  station: Station;
  prefs: Settings;
  index: number;
  analysis: Analysis;
  onReplay: (day: number, id: string) => void;
  choose: () => void;
  filters: ResultFilters;
  setFilters: (filters: ResultFilters) => void;
}) {
  const { sample, yearOnly, tier } = filters;
  const start2026 = indexOfDate(data.start, "2026-01-01");
  const from = yearOnly && index >= start2026 ? start2026 : 0;
  const scores = useMemo(
    () => (sample ? analysis.sampleAlerts(index, from) : analysis.alerts(station.id, index, from)),
    [station.id, index, analysis, from, sample],
  );
  const sites = useMemo(() => new Map(data.stations.map((s) => [s.id, s])), [data]);
  const [limit, setLimit] = useState(30);
  const { original, fill, watch, retention } = scores;
  const { litres, grade } = prefs.vehicles[prefs.active];
  const selected = scores.entries.filter((e) => tier === "All" || tier === e.kind).reverse();
  const metrics: [string, (s: AlertCounts) => string][] = [
    ["Alerts", (s) => number(s.alerts)],
    ["Hits", (s) => number(s.hits)],
    ["No 10¢ rise", (s) => number(s.misses)],
    ["Hit rate", (s) => percent(s.precision)],
    ["Distinct rises", (s) => number(s.rises)],
    [
      "Median lead",
      (s) => (s.leadDays == null ? "—" : s.leadDays + " day" + (s.leadDays === 1 ? "" : "s")),
    ],
    ["Down 10¢+ on day 7", (s) => number(s.largeDrops)],
    ["Mean change by day 7", (s) => (s.savingsCpl == null ? "—" : signed(s.savingsCpl))],
  ];
  function change(patch: Partial<ResultFilters>) {
    setFilters({ ...filters, ...patch });
    setLimit(30);
  }
  return (
    <div className="stack">
      <div className="panel back-intro">
        <div className="between wrap">
          <div className="segments" role="group" aria-label="Coverage">
            <button aria-pressed={!sample} onClick={() => change({ sample: false })}>
              This station
            </button>
            <button aria-pressed={sample} onClick={() => change({ sample: true })}>
              Brisbane sample
            </button>
          </div>
          {index >= start2026 && (
            <div className="segments" role="group" aria-label="Period">
              <button aria-pressed={!from} onClick={() => change({ yearOnly: false })}>
                All history
              </button>
              <button aria-pressed={!!from} onClick={() => change({ yearOnly: true })}>
                2026 only
              </button>
            </div>
          )}
        </div>
        <div className="between wrap score-title">
          <h2>Did {grade} rise by 10¢/L within seven days?</h2>
          {!sample && (
            <button className="link" onClick={choose}>
              <MapPin />
              Change station
            </button>
          )}
        </div>
        <p className="muted">
          Each alert keeps its original date. Weaker signals move to Watch. Results include only
          alerts with all seven following daily closes.
        </p>
        <div className="stats">
          <div>
            <span>Fill up precision</span>
            <strong>{percent(fill.precision)}</strong>
            <small>
              {number(fill.hits)} of {number(fill.alerts)} alerts hit
            </small>
          </div>
          <div>
            <span>Original hits kept</span>
            <strong>{percent(retention)}</strong>
            <small>
              {number(fill.hits)} of {number(original.hits)} on the same date
            </small>
          </div>
          <div>
            <span>Mean saving per {litres} L</span>
            <strong>
              {fill.savingsCpl == null ? "—" : money((fill.savingsCpl * litres) / 100)}
            </strong>
            <small>Fill up vs waiting 7 days</small>
          </div>
        </div>
        <div className="subtle">
          {formatDate(dateAt(data.start, from))} – {formatDate(prefs.date)} ·{" "}
          {sample ? "Brisbane sample" : station.name}
        </div>
      </div>
      <div className="test-grid">
        <section className="panel">
          <h2>Alert comparison</h2>
          <p className="muted">
            Original includes both labels. A hit means at least one close reached 10¢/L above the
            alert price within a week.
          </p>
          <table>
            <thead>
              <tr>
                <th>Metric</th>
                <th>Fill up</th>
                <th>Watch</th>
                <th>Original</th>
              </tr>
            </thead>
            <tbody>
              {metrics.map(([label, read]) => (
                <tr key={label}>
                  <th scope="row">{label}</th>
                  <td>{read(fill)}</td>
                  <td>{read(watch)}</td>
                  <td>{read(original)}</td>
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
            <div className="segments" role="group" aria-label="Alert type">
              {(["All", "Fill up", "Watch"] as const).map((kind) => (
                <button
                  key={kind}
                  onClick={() => change({ tier: kind })}
                  aria-pressed={tier === kind}
                >
                  {kind}
                </button>
              ))}
            </div>
          </div>
          <p className="muted">
            Select an alert to see the reason. The change compares the pump price with the close
            seven days later.
          </p>
          <div className="alert-list" key={tier + sample + from + index + grade + station.id}>
            {selected.slice(0, limit).map((e) => {
              const site = sites.get(e.stationId)!;
              return (
                <button
                  key={e.stationId + "/" + e.day}
                  className="alert-row"
                  onClick={() => onReplay(e.day, e.stationId)}
                >
                  <div>
                    {sample && <small className="site-name">{site.name}</small>}
                    <strong>{formatDate(dateAt(data.start, e.day))}</strong>
                    <small>
                      {site.prices[grade][e.day]?.toFixed(1)}¢ →{" "}
                      {site.prices[grade][e.day + ALERT_DAYS]?.toFixed(1)}¢
                    </small>
                  </div>
                  <div className="tier-outcome">
                    <span className={e.kind === "Watch" ? "pill watch" : "pill"}>{e.kind}</span>
                    <small>{e.hit ? "Hit · " + e.leadDays + "d" : "No hit"}</small>
                  </div>
                  <b className={e.savingsCpl > 0 ? "green" : e.savingsCpl < 0 ? "danger" : ""}>
                    {signed(e.savingsCpl)}
                  </b>
                  <ChevronRight size={15} />
                </button>
              );
            })}
            {selected.length > limit && (
              <button className="outline more" onClick={() => setLimit((n) => n + 30)}>
                Show more
              </button>
            )}
            {!selected.length && (
              <div className="empty">
                No completed alerts match these filters. Try another period or alert type.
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
        FuelTiming replays archived Brisbane pump prices. It does not show live quotes or send
        notifications. We carry a reported price forward for up to 30 days. Missing and unavailable
        quotes create gaps.
      </p>
      <p>
        We look for a rise of at least 10¢/L at 5% or more of comparable stations and at least three
        sites. The original rule checks this station’s past response. Both labels reserve the same
        three-day gap between alerts.
      </p>
      <p>
        <strong>Fill up</strong> signals a possible 10¢/L rise within a week. <strong>Watch</strong>{" "}
        means evidence is weaker. We check for price cuts, a fading cycle and stations that tend to
        stay cheap. A strong local rise can keep an alert at Fill up. Check your fuel level before
        waiting.
      </p>
      <p>
        Fill up precision is the share of Fill up alerts that hit. Original hits kept measures how
        many successful original warnings retained the Fill up label at the same station and date.
        Distinct rises count each station and first qualifying rise date once per column. The
        columns can overlap.
      </p>
      <p>
        Savings use the change between the alert and day seven, including misses. Negative amounts
        favour waiting. Personal offers and travel costs are excluded. The shorter one-to-three-day
        frequencies on Overview describe similar past days, which can overlap.
      </p>
      <p>
        Both years informed the rules. Historical scores are exploratory, and individual stations
        can have very few observations.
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
