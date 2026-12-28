# Phase 9 — prediction reliability

The deployed Phase 6 model, frozen Phase 4 continuation policy, cheap-station
definition, 1¢/L cost threshold and Phase 7 personalised threshold are
unchanged. This is a decision-clock correction, not a refit or a change to
the calibrated probability heads.

## Problem and fix

Previously every 30-second clock update truncated remaining wall time to whole
days and could shorten the saved deadline again. A fresh 24-hour WAIT could
turn into FILL UP after 30 seconds without a changed forecast. The card also
hard-coded "wait at most one day" rather than using its actual review boundary.

Phase 9 separates:
- **Forecast slot:** daily-close model horizon, anchored to the original
  confirmation/session; it is not a measurement of remaining fuel.
- **Wall deadline:** absolute timestamp from the explicit driver-confirmed
  limit, optionally shortened by policy. An existing session cannot be
  extended by clock updates or a later confirmation, including while data
  is missing. A new station, grade or refuel ends the existing check.
- **Review boundary:** the earliest of the next anchored daily review, the
  confirmed range's 24-hour validity, the original deadline and quote expiry.
  The hosted five-minute demo has a separate simulated close/deadline and
  must re-evaluate at each new close. A clock/reset/rewind mismatch requires
  a fresh check. If a new demo quote is due, no stale WAIT is displayed.
  If less than one full anchored forecast slot remains without a usable
  decision, the system watches rather than inventing an intraday forecast.
- **Meaningful changes:** fresh different model decisions can override a
  WAIT immediately. A logged fuel-up, explicit clear, or new context
  invalidates the check; missing/mismatched quotes abstain. The range is
  never inferred from previous visits.

The dashboard displays the applicable waiting limit in Brisbane time and
uses the actual recommendation message. Forecast probabilities remain
informational estimates over the selected model period, not exact promises
or instructions to wait for the whole period. No push notification changes.

## Reproduce

From repo root:

```sh
node --import tsx research/phase9/backtest.ts --write
npm run check
npm test
npm run build
node hosted/verify.mjs
```

The benchmark-only baseline is the pre-Phase-9 `recommend` and
`policyLimits` from GitHub main commit
`662084df282c3cdb2796596754601332fa1be73e`; both use the same fuel-card
cadence and confirmation helpers. Its original production behavior is
preserved. The app never imports this comparator.

The benchmark uses the exact packed **simulated** E10 and U91 Phase 6
forecasts currently shipped with the app, days 79–111. All eligible
arrivals have a fully observed five-day price and forecast window. Every
arrival is independently replayed with a 1, 2, 3, 4 and 5 day confirmed
limit and two fixed fictional profiles (no logging history; regular
7-day refuelling routine due in one day). For each policy compare
close-only evaluation to the phone's 30-second checks within each
five-minute simulated day. Decisions see only the currently available
quote; later prices are used solely to score the purchase. The replay buys
on FILL UP, stops at the deadline, and conservatively buys at the current
close on WATCH/CHECK RANGE (these abstentions are counted separately).

Metrics: mean purchase price, mean regret vs cheapest observed price
within the original confirmed window, proportion within 2¢/L of that
minimum, rate of paying 10¢/L or more above the arrival price, same-close
recommendation flips, and deadline/next-review violations. Each
arrival/horizon/profile is a correlated scenario, not an independent
driver or market cycle. The model weights and threshold were not tuned
against these results. No bootstrap confidence intervals or promotional
claims are justified by the repeating synthetic market.

The packed Brisbane historical archive is daily close only; it does not
include the full historical intraday feature inputs or independently
prospective frozen Phase 6 outputs. Do not misrepresent a simulator
replay as a historical model-validation rerun. Use the existing prospective
validation protocol when approved live observations arrive.

## Results

105,500 paired scenarios from 10,550 complete station/grade arrivals,
including 806 consistently-cheap arrivals. The two fictional profiles
and five horizons produce repeated scenarios, not extra independent
observations.

| Metric | Old phone refresh | Phase 9 phone refresh | Old close-only |
|---|---:|---:|---:|
| Initially WAIT | 96,431 | 96,431 | 96,431 |
| Same-close WAIT → FILL UP | 96,431 | 0 | 0 |
| Mean price (¢/L) | 182.289 | 180.030 | 180.030 |
| Mean regret (¢/L) | 3.227 | 0.969 | 0.969 |
| Within 2¢/L of window minimum | 40.10% | 96.36% | 96.36% |
| Paid ≥10¢/L above arrival | 0.00% | 2.22% | 2.22% |
| Deadline/review violations | 0 | 0 | 0 |

Phase 9 phone refresh and close-only purchase day matched in every
scenario. Against the buggy phone path, 84,825 scenarios paid less,
2,649 paid more, and 18,026 paid the same. Mean saving versus the buggy
path was 2.259¢/L (about $1.02 for a hypothetical 45 L fill). The old
phone path effectively bought at arrival, hence its mechanically zero
costly waits. Restoring the intended wait behaviour restores its risk
as well as its benefits. No new prediction accuracy is claimed.

Full by-grade/horizon/profile and consistently-cheap cohort results:
[results.json](results.json).
