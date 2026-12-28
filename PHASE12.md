# Phase 12 — validation lab and isolated API shadow

Open **Settings → Internal testing → Open validation lab** in the owner-private
hosted demo, or visit /validation. The five consumer tabs, current model,
personal scorecard and push consent/transport are unchanged. No live API
credential, upstream request, or live-price recommendation is enabled.

## Reproducible strategy comparison

```sh
node --import tsx research/phase12/backtest.ts /path/to/report.json
npm run check
npm test
npm run build
node hosted/verify.mjs
```

The build computes the same frozen Phase 6 + Phase 9/7 deployed decision policy
and embeds the report at GET /api/validation/report. The exact packed E10/U91
synthetic days 79–111 are used, with no refit. 228 unique Brisbane stations,
10,550 complete station/grade arrivals, each with 1–5 day independently
confirmed limits and two fictional routines (cold; five previous weekly visits,
next routine due in one day). 706 station-grade arrival windows excluded if a
complete five-day preferred-station price/model path was unavailable.
The same 105,500 overlapping scenarios are used by each strategy; these are not
independent drivers or actual receipts. The calendar baseline averages seven
weekday rotations (738,500 evaluations) rather than picking a favorable
alignment. No independent historical/live forecast data is present; the
separately bundled historical daily closes do not supply the complete model
inputs required for a historical replay. No claims of real-world accuracy.

- Fill when low: buy at arrival at preferred station.
- Cheapest nearby: buy at cheapest currently available reporting station
  within 5 km straight-line of preferred station, including it.
- Monday/Tuesday: first Monday or Tuesday after arrival, or deadline if sooner.
  Seven equally weighted possible arrival weekdays; no artificial date effect.
- Price watcher: first close within 2 cents/L of the trailing seven observed
  closes including today's; if window incomplete, buy conservatively, or buy
  at deadline. Not an optimised competitor.
- FuelTiming: exact deployed recommended WAIT/FILL with original session and
  deadlines; WATCH/CHECK RANGE conservatively purchase at current close.
- Cheap station + timing: exploratory strategy chooses the same cheapest nearby
  station at arrival and tries exact model/confirmed session there. If it
  lacks model evidence, buy now; on stock-out use the originally preferred
  station. This is not the deployed customer policy.

Equal hypothetical 45 L fills, no discounts, route assumptions, time penalties
or detour cost, no lookahead in decisions. Future prices only score results.
Near-best = paid within 2 cents/L of own chosen station's complete bounded
price window, including arrival. For alternate station, stock-outs/incomplete
windows excluded only from near-best/regret denominator; costs remain included.
For each strategy, costly wait = paid at least 10 cents/L above its chosen
station's arrival price. Lower/higher rates reference original preferred
station arrival. Precision = initially FILL and arrival within 2 cents/L of
window low; initially WAIT is correct if a later close is more than 2 cents/L
cheaper, and realized if actual selected later close saves more than 2 cents/L.
Retention compares correct initial FILL calls of no-routine same-model
baseline on the same paired scenarios, **not** historical seven-day alert
retention. The interface supports grade, limit, cohort, routine, recent price
movement and individual station drilldowns. Model coverage outside Brisbane
and other grades is not inferred.

| Strategy | Mean ¢/L | Within 2¢ of own window low |
|---|---:|---:|
| Fill when low | 182.289 | 40.104% |
| Cheapest nearby | 153.755 | 96.405% |
| Monday/Tuesday | 181.627 | 68.522% |
| Price watcher | 181.794 | 49.242% |
| FuelTiming | 180.030 | 96.364% |
| Cheap station + timing | 154.249 | 96.501% |

FuelTiming saves mean 2.259¢/L versus same-station immediate buying
(~$1.02/45L). 2.22% paid 10¢/L or more over arrival; no deadline violations.
7,952 / 9,069 initially Fill alerts were near-best; 62,073 / 96,431 initial
Wait decisions had >2¢/L opportunity and 61,395 realized it. All 7,448
correct no-routine baseline Fill calls retained in this replay. These
metrics have different denominators/definitions from prior seven-day alerts.
Switching stations dominates in this generator: the hybrid actually pays
0.494¢/L more (~$0.22/45L) than cheapest nearby immediately, so do not
promote it. The consistently-cheap cohort (8,060 scenarios) should receive
special scrutiny because opportunity to wait is limited.

## API shadow and accountability

The existing server qldFeed adapter is exercised through an entirely in-memory
QLD-shaped provider with catalogue, grade map and price events. The dedicated
hosted validation panel selects representative reporting sites across QLD,
covers all nine fuels, and only issues supported exact frozen E10/U91
Brisbane market predictions. Shadow prices use synthetic daily model closes
with separate virtual report timestamps, not the phone's playback cookie.
No user receipt, selected station, account, token, market or notification
state enters the validation ledger.

GET /api/validation returns status, fault tests and recent prediction outcomes.
POST (same-origin and X-FuelTiming-Validation: shadow) accepts only a bounded
next-close or seven-close replay; no caller-supplied provider, price, key or
day. On successful Phase 10 authenticated hourly background checks, an
independent waitUntil task also attempts one next simulated close per hour
(max one scheduled insert/hour). Shadow failures do not change the push
response. The dedicated replay stops at day 111 without rewriting history.
The final outstanding 1–5 day predictions remain pending because there are
no additional observed closes. Refresh the lab after automatic runs.

D1 migration 0002 appends the validation_closes table, separate from device
preferences and claims. Each primary-key day is an atomic immutable JSON
snapshot (normalized quotes, issued model/id/horizon/action, captured time
and checked fault outcomes). The only writer is INSERT OR IGNORE; duplicates
or scheduled races cannot overwrite earlier decisions. Settlement uses only
chronologically present saved closes, never the synthetic generator to fill
future data. Missing/stock-out future closes are incomplete. Final pending
outcomes are not counted as correct or incorrect. The shadow uses a no-routine
market verdict, not a user's personal range decision.

Eleven fault checks: clean decode, duplicate dedup, explicit null stockout,
truncated batch, conflicting duplicate, old/future simulated close, invalid
price, unknown station replacing an expected report, missing catalogue site,
503 provider outage. Only complete accepted shadow panels can be persisted;
fault fixtures never replace the good batch, never notify. In simulated
close mode reports must match the expected virtual timestamp. In live mode
an unchanged transaction may legitimately be old, so poll freshness and
transaction chronology must be separated. The existing local qld feed/store
already has separate source and coverage controls, but is not activated in
this hosted demo. Before enabling live: approve credentials, confirm provider
rules, test genuine catalogue, polling/incremental history and scale over
full statewide coverage, implement actual live model input/forecast capture,
and validate prospective accuracy independently. No live service SLA or
calibration is demonstrated by synthetic tests.
