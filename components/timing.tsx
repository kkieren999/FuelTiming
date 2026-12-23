import { useRef, useState } from "react";
import {
  Activity,
  BellRing,
  ChevronDown,
  ChevronRight,
  Eye,
  History,
  Hourglass,
  X,
} from "lucide-react";
import { ALERT_DAYS } from "../lib/alerts";
import type { Board } from "../lib/board";
import type { LoggedAlert, Scorecard, Timing } from "../lib/predictions";
import "./timing.css";

const date = new Intl.DateTimeFormat("en-AU", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const label = (day: number, demo: boolean) =>
  demo ? `Day ${day + 1}` : date.format(day * 86_400_000);
const percent = (n: number | null) => (n === null ? "—" : (100 * n).toFixed(1) + "%");
const price = (n: number) => (n / 10).toFixed(1) + "¢/L";

function Stats({ scores }: { scores: Scorecard }) {
  const { fill, watch, retention, total, pending, incomplete } = scores;
  return (
    <>
      <div className="timing-stats">
        {[fill, watch].map(({ hits, scored }, i) => (
          <div key={i}>
            <span>{i ? "Watch" : "Fill up"} hits</span>
            <strong>{percent(scored ? hits / scored : null)}</strong>
            <small>
              {hits} of {scored}
            </small>
          </div>
        ))}
        <div>
          <span>Hits kept</span>
          <strong>{percent(retention)}</strong>
          <small>
            {fill.hits} of {watch.hits + fill.hits}
          </small>
        </div>
      </div>
      <p className="subtle">
        {total.toLocaleString("en-AU")} alerts · {pending} pending · {incomplete} incomplete
      </p>
    </>
  );
}

function AlertDetails({
  alert,
  timing,
  choose,
  sample,
}: {
  alert: LoggedAlert;
  timing: Timing;
  choose: (id: string) => void;
  sample: boolean;
}) {
  const demo = timing.stepSeconds !== null;
  const { status, day, tenths, change, action, leadDays } = alert;
  const progress = Math.min(ALERT_DAYS, timing.through - day);
  const due = label(day + ALERT_DAYS, demo);
  return (
    <details className="logged-alert">
      <summary>
        <span>
          {sample && <b>{alert.name}</b>}
          {label(day, demo)} · {price(tenths)}
        </span>
        <span className={action === "Watch" ? "pill watch" : "pill"}>{action}</span>
        <span data-outcome={status}>
          {status}
          <small>
            {status === "Pending" ? `${progress} / 7 days` : leadDays ? `+${leadDays}d` : ""}
          </small>
        </span>
        <ChevronDown size={15} />
      </summary>
      <div>
        <p>{alert.reason}</p>
        <p>
          {status === "Pending" &&
            `Due ${due}. We need seven complete daily closes to score this alert.`}
          {status === "Incomplete" &&
            "At least one closing price was missing. This alert was left out of the scores."}
          {status === "Hit" &&
            `The price first rose by 10¢/L or more on ${label(day + leadDays!, demo)}.`}
          {status === "Miss" && "The price stayed below the 10¢/L rise threshold for seven days."}
          {change !== null &&
            ` Day seven closed at ${price(tenths + change)} (${change > 0 ? "+" : ""}${price(change)}).`}
        </p>
        {sample && (
          <button className="link" onClick={() => choose(alert.siteId)}>
            View station <ChevronRight />
          </button>
        )}
      </div>
    </details>
  );
}

function PredictionLog({
  board,
  timing,
  choose,
}: {
  board: Board;
  timing: Timing;
  choose: (id: string) => void;
}) {
  const [sample, setSample] = useState(false);
  const [tier, setTier] = useState("All");
  const { scores, alerts } = sample ? timing.sample : timing.station;
  const visible = alerts.filter((a) => tier === "All" || a.action === tier);
  return (
    <div className="log-body">
      <div className="segments">
        <button aria-pressed={!sample} onClick={() => setSample(false)}>
          This station
        </button>
        <button aria-pressed={sample} onClick={() => setSample(true)}>
          Brisbane sample
        </button>
      </div>
      <h3>
        {sample ? "Brisbane sample" : board.selected?.name} · {board.grade}
      </h3>
      <p className="subtle">
        {board.source === "demo" ? "Simulated closes" : "Recorded closes"} through{" "}
        {label(timing.through, board.source === "demo")}
      </p>
      <Stats scores={scores} />
      <p className="log-caption">
        A hit means a rise of at least 10¢/L within seven daily closes. Hits kept is the share of
        all hits labelled Fill up. Only complete weeks count.
      </p>
      {board.source === "demo" && (
        <p className="demo-warning">
          These results use generated prices, including 79 days of simulated history. They don’t
          measure real-world accuracy.
        </p>
      )}
      <div className="between wrap">
        <h3>{sample ? "Recent examples" : "Recent alerts"}</h3>
        <div className="segments">
          {["All", "Fill up", "Watch"].map((t) => (
            <button key={t} aria-pressed={t === tier} onClick={() => setTier(t)}>
              {t}
            </button>
          ))}
        </div>
      </div>
      <p className="subtle">
        {sample
          ? "Up to four pending and four finished alerts per tier."
          : "Showing the latest 12 alerts at this station."}{" "}
        Select one for details.
      </p>
      {!visible.length && <p className="empty">No matching recent alerts.</p>}
      {visible.map((a) => (
        <AlertDetails
          key={a.siteId + "/" + a.day}
          alert={a}
          timing={timing}
          choose={choose}
          sample={sample}
        />
      ))}
    </div>
  );
}

export function TimingPanel({
  board,
  choose,
  logOnly,
}: {
  board: Board;
  choose: (id: string) => void;
  logOnly?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const timing = board.timing;
  if (!board.selected) return null;
  if (!timing)
    return (
      <p className="timing-unavailable muted">
        Timing is unavailable here. Forecasts cover the Brisbane sample only.
      </p>
    );
  const { current, day, stepSeconds } = timing;
  const title = current?.action ?? "No signal";
  const Icon =
    title === "Fill up"
      ? BellRing
      : title === "Watch"
        ? Eye
        : title === "Wait"
          ? Hourglass
          : Activity;
  const demo = board.source === "demo";
  return (
    <>
      {logOnly ? (
        <button className="ft-linkrow" onClick={() => dialog.current?.showModal()}>
          <History size={18} /> Prediction log <ChevronRight size={16} />
        </button>
      ) : (
        <section className="timing-card" data-action={title} aria-label="Fuel timing">
          <span className="timing-icon">
            <Icon size={22} />
          </span>
          <div className="timing-text">
            <div>
              <h2>{title}</h2>
              <span>
                {demo
                  ? `Simulated day ${day + 1} · ${stepSeconds === 10 ? "10 sec" : "5 min"} per day`
                  : "Provisional · Updates until midnight AEST"}
              </span>
            </div>
            <p>
              {title === "Fill up" ? "A rise of 10¢/L or more is possible within a week. " : ""}
              {current?.reason ?? "A current price is needed to make a prediction."}
              {title === "Watch" && " Check again before filling up."}
            </p>
          </div>
          <button className="outline" onClick={() => dialog.current?.showModal()}>
            <History size={16} />
            Prediction log
            <ChevronRight size={15} />
          </button>
        </section>
      )}
      <dialog
        className="prediction-dialog"
        ref={dialog}
        aria-labelledby="prediction-title"
        onClick={(e) => {
          if (e.target === e.currentTarget) dialog.current?.close();
        }}
      >
        <div className="dialog-inner">
          <div className="between dialog-head">
            <h2 id="prediction-title">{demo ? "Simulated prediction log" : "Prediction log"}</h2>
            <button
              className="icon-btn"
              aria-label="Close prediction log"
              onClick={() => dialog.current?.close()}
            >
              <X />
            </button>
          </div>
          <PredictionLog
            board={board}
            timing={timing}
            choose={(id) => {
              dialog.current?.close();
              choose(id);
            }}
          />
        </div>
      </dialog>
    </>
  );
}
