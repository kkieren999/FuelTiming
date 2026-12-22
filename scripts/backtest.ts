import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { parseArgs } from "node:util";
import { ALERT_DAYS, summariseAlerts } from "../lib/alerts";
import { dateAt } from "../lib/replay";
import { aggregate, analyse } from "../lib/forecast";
import type { Grade, Market } from "../lib/types";

const { values } = parseArgs({
  options: {
    grade: { type: "string" },
    station: { type: "string" },
    from: { type: "string" },
    through: { type: "string" },
    json: { type: "boolean" },
    audit: { type: "boolean" },
    legacy: { type: "boolean" },
    help: { type: "boolean" },
  },
});
if (values.help) {
  console.log(
    "npm run backtest -- [--station 61401545] [--grade E10|U91] [--from YYYY-MM-DD] [--through YYYY-MM-DD] [--json] [--audit | --legacy]",
  );
  process.exit(0);
}

const data: Market = JSON.parse(gunzipSync(readFileSync("data/brisbane.json.gz")).toString());
const { grade, station, from = data.start, through = data.end } = values;
if (grade != null && grade !== "E10" && grade !== "U91") throw Error("Use --grade E10 or U91.");
function index(date: string) {
  const day = (Date.parse(date) - Date.parse(data.start)) / 86_400_000;
  if (
    !Number.isInteger(day) ||
    new Date(date).toISOString().slice(0, 10) !== date ||
    date < data.start ||
    date > data.end
  )
    throw Error(`Use dates YYYY-MM-DD between ${data.start} and ${data.end}.`);
  return day;
}
const first = index(from),
  cutoff = index(through);
if (first > cutoff) throw Error("--from cannot be later than --through.");
const selected = data.stations.filter((s) => station == null || s.id === station);
if (!selected.length)
  throw Error("Unknown station ID. Try --station 61401545 for Freedom Fuels Mt Gravatt.");

const grades: Grade[] = grade ? [grade] : ["E10", "U91"];
const percent = (ratio: number | null) => (ratio == null ? "—" : (100 * ratio).toFixed(2) + "%");
const scope = { from, through, station: station ?? null };
if (values.audit && values.legacy)
  throw Error(
    "Use --audit for seven-day alerts or --legacy for the original three-day comparison.",
  );
if (!values.legacy) {
  const results = grades.map((fuel) => {
    const engine = analyse(data, fuel);
    const { entries, ...metrics } = summariseAlerts(
      selected.flatMap((s) => engine.alerts(s.id, cutoff, first).entries),
    );
    return {
      grade: fuel,
      ...metrics,
      ...(values.audit
        ? { entries: entries.map((e) => ({ ...e, date: dateAt(data.start, e.day) })) }
        : {}),
    };
  });
  if (values.json || values.audit)
    console.log(JSON.stringify({ ...scope, horizon: ALERT_DAYS, results }));
  else {
    console.log(
      `${from} to ${through} • ${station ? selected[0].name : "Brisbane sample"} • ${ALERT_DAYS}-day replay`,
    );
    console.table(
      results.flatMap((r) =>
        (["original", "fill", "watch"] as const).map((key) => {
          const count = r[key];
          return {
            grade: r.grade,
            tier: { original: "Original", fill: "Fill up", watch: "Watch" }[key],
            alerts: count.alerts,
            hits: count.hits,
            misses: count.misses,
            precision: percent(count.precision),
            kept: key === "fill" ? percent(r.retention) : "—",
            rises: count.rises,
            cheaperMisses: count.cheaperMisses,
            largeDrops: count.largeDrops,
            savingsCpl: count.savingsCpl?.toFixed(2) ?? "—",
          };
        }),
      ),
    );
    console.log(
      "Hits reached +10¢/L within seven closes. Kept is the share of original hits still labelled Fill up on the same date. Savings compare the alert price with day seven. See MODEL.md.",
    );
  }
} else {
  const results = grades.flatMap((fuel) => {
    // Keep the whole market for feature computation even when reporting a single site.
    const engine = analyse(data, fuel);
    const scores = selected.map((s) => engine.backtest(s.id, cutoff, first));
    return (["model", "baseline"] as const).map((method) => ({
      grade: fuel,
      method,
      ...aggregate(scores.map((s) => s[method])),
    }));
  });
  if (values.json) {
    console.log(JSON.stringify({ from, through, station: station ?? null, results }));
  } else {
    console.log(`${from} to ${through} • ${station ? selected[0].name : "Brisbane sample"}`);
    console.table(
      results.map((r) => ({
        ...r,
        precision: r.precision == null ? "—" : (100 * r.precision).toFixed(1) + "%",
        recall: r.recall == null ? "—" : (100 * r.recall).toFixed(1) + "%",
        savingsCpl: r.savingsCpl?.toFixed(2) ?? "—",
      })),
    );
    console.log(
      "Hits reflect a ≥10¢/L rise within 3 days. Savings average the signed change after 3 days across all alerts. See MODEL.md.",
    );
  }
}
