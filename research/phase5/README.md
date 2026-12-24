# Algorithm Phase 5 — Personalised Station Timing Intelligence

**24 December 2026. Historical backtesting only; no live change or independent
validation yet.** Stacked on Phase 4; the original push schedule and every
previous freeze are unchanged.

## Decision

The primary 2023-selected experiment retained Phase 4. A supplementary
cost-of-waiting experiment improved the 3/5-day buying decisions at consistently
cheap stations in 2024–26, but had worse development results and did not reliably
improve the seven-day horizon. The station-specific calibration model modestly
improved the 2026 combined cheap-station objective and both named Liberty
Annerley grades' 3/5/7-day buying decisions; results were mixed across grades
and years. Freeze that numeric challenger separately for independent testing,
not deployment. Preserve direct-cost code/diagnostics as a distinct research
candidate; it is not a frozen deployed model.

## Data and cheap station definition

Use the same 95 verified official Queensland monthly CSVs, 5,977,255 raw
price reports, historical 2019–Nov 2026 Brisbane cohort (230 stations),
two fuels E10/U91 and AEST daily close. Match complete 7-day outcome windows
for every 3/5/7-day horizon. Phase 4 stable-regime comparator reproduced
**exactly** for every period and horizon on all windows; the independent
supplementary replay also reproduced its primary-cohort comparator exactly.
Station-days overlap and are not independent people or purchases.

Unlike the earlier broad regional discount indicator, a "consistently cheap"
station is a station whose quote, as of today's close, was within 2c/L of
(or below) its cheapest of 12 nearest other stations on at least **60%**
of comparable days in the trailing 180 days. Require >=5 observed peer
quotes each such day and >=60 comparable days. This identifies persistent
value locally using only known prices. Test 80% as stricter sensitivity,
the old Phase 4 regional cheap indicator and all station-days as secondary
cohorts. At every decision new policy applies only if the station qualifies
today; otherwise use Phase 4. Not a hindsight ranking, or a guarantee of
the lowest price in all Brisbane.

2026 primary mature windows: E10 **6,795** across 41 distinct stations;
U91 **7,544** across 48. Strict 80% subgroup: 2,852 E10 across 14 stations;
3,088 U91 across 17. Legacy regional cheap subgroup: 8,317 E10 / 10,019 U91.
Whole cohort: 56,580 / 68,336.

## Primary predeclared model experiment

Recipe in protocol.json. Add 19 station signals to Phase 4's 69 inputs:
trailing local near-cheapest share and support, station cycle age/last
completed gap/typical gap, time since meaningful changes, size of most
recent hike, past tendency to follow nearby hikes, historical matured
7-day hike/saving rates when locally cheap at arrival, station-specific
weekday next-day outcome frequencies, peer resets before own hike, current
cheap-price streak. Counts/shrinkage avoid treating a few observations as
certainty. Missing observation intervals cannot establish a completed cycle.
Only already-observed current/past information in all features.

Fit/calibrate on identical dates to annual Phase 4; compare:

- Phase 4 fixed buy rule, and Phase 4 alternate rule control.
- Shared personalised logistic model with 19 extra station features.
- Station-calibrated version, grade/station/horizon intercept offsets from
  earlier held-out calibration period, shrunken toward pooled estimates.
- Cheap-specialist trained with 3x weight for known cheaply classified
  historical arrivals; normal weights elsewhere, fixed annual training.

Choose candidate rule using the May–Dec 2023 development cheap cohort only;
objective = equally weighted grade and 3/5/7-day regret (c/L paid above
actual minimum available daily close) + 10 × costly-wait rate (bought
>=10c/L above arrival quote). Include unchanged Phase 4 in selection.
A missing model forecast triggers purchase rather than wait; no decisions
beyond the driver's deadline. No test-date parameter search.

| Objective (lower is better) | 2023 dev | 2024 | 2025 | 2026 |
|---|---:|---:|---:|---:|
| Phase 4 | 0.3544 | 0.4991 | 0.4797 | 1.9278 |
| Pooled personal | 0.3628 | 0.5332 | 0.5134 | 1.8554 |
| Station-calibrated | 0.3548 | 0.5229 | 0.5014 | 1.8410 |
| Cheap-specialist | 0.3852 | 0.5279 | 0.4834 | 1.8686 |

Phase 4 was the primary development winner. All personalised alternatives
selected stronger near-term hike penalty 5 vs Phase 4's 3. The selected
Phase 4 control stayed at the original threshold and weights [0,1,3].
The additional historical 2026-only policy control changes just that hazard
penalty to 5 and yields objective 1.8623, compared to 1.8410 for the
station-calibrated model: much of the apparent gain is a more cautious
decision rule, so do not attribute all improvement to station signals.

### Primary cheap stations, 2026 seven-day results

| Grade | Phase 4 regret | Station calibrated regret | Phase 4 costly wait | Station calibrated costly wait | Phase 4 within 2c | Station calibrated within 2c |
|---|---:|---:|---:|---:|---:|---:|
| E10 | 1.825c | 1.765c | 6.31% | 5.93% | 82.58% | 82.43% |
| U91 | 1.770c | 1.803c | 5.58% | 5.40% | 82.22% | 81.55% |

Objective improved ~4.5%, not a broad accuracy win. 8 paired 42-day
market-block bootstrap intervals for regret difference include zero (E10
[-0.133,+0.017] c/L, U91 [-0.042,+0.125]); E10 costly-wait difference
[-0.676,-0.102] percentage points is favourable but retrospective.
E10 stations with >=30 primary windows: 18 improved, 10 worse, 5 unchanged;
U91 21 improved, 14 worse, 4 unchanged. Extreme 80% cheap cohort U91 had
worse regret than Phase 4 and slightly reduced costly waits. The pooled and
calibrated models actually weakened next-day hike ranking (E10 AP 0.078
Phase 4 vs 0.057 station-calibrated), and 7-day probabilities were poorly
calibrated. These metrics do not justify changing notification tiers or
showing new exact percentage probabilities.

## Supplementary direct cost-of-waiting model

New decision question: "what is the expected additional price if I wait
one day, then follow the Phase 4 policy until my deadline?" Learn signed
realized cost difference plus 10c costly-wait penalty, not hypothetical
best future quote. Teacher policies for 2021–25 are fitted/calibrated
**before** each teacher year. Their simulated purchase outcomes form
training labels only once all 7 days have matured. No current evaluation
year outcomes train its cost model. HGB regression on the same 88 inputs
with 2x weight on primary cheap training rows. One-step policy improvement:
at arrival to a primary-eligible station, choose immediate fill vs wait
one day then follow teacher, fixed threshold 1c selected using 2023 only.
Non-cheap arrival uses teacher. This supplementary experiment was specified
after seeing primary development performance; it is distinct from primary
locked selection and all years have been explored in the overall project.

| Objective | Phase 4 | Direct cost |
|---|---:|---:|
| 2023 development | 0.3544 | 0.6588 |
| 2024 | 0.4991 | 0.4422 |
| 2025 | 0.4797 | 0.4363 |
| 2026 | 1.9278 | 1.7930 |

About 7.0% lower 2026 objective; 2024 and 2025 also improved. Development
substantially worse. Focus on short horizons rather than promote the overall
policy. On primary cheap group in 2026:

| Fuel | Deadline | Phase 4 regret (c/L) | Direct cost regret (c/L) | Phase 4 costly waits | Direct cost costly waits |
|---|---:|---:|---:|---:|---:|
| E10 | 3d | 1.057 | 0.907 | 3.64% | 2.78% |
| E10 | 5d | 1.507 | 1.346 | 5.68% | 4.99% |
| E10 | 7d | 1.825 | 1.811 | 6.31% | 6.34% |
| U91 | 3d | 1.002 | 0.897 | 3.18% | 2.57% |
| U91 | 5d | 1.455 | 1.321 | 5.13% | 4.48% |
| U91 | 7d | 1.770 | 1.795 | 5.58% | 5.63% |

All 3/5-day grade/year regret and costly-wait comparisons also improved
in 2024/25. Seven-day improvement uncertain and 2026 costly waits slightly
worse. 7-day paired regret and costly-wait intervals include zero for both
grades. No claim of future improvement or exact savings forecast.

## Named user stations, 2026

Official site **61477691**: Liberty Annerley; historical Coles Express Annerley
through Sep 2025, Shell Annerley record Oct 2025, Liberty Annerley from Nov
2025 in the archive. Small coordinate updates, stable government ID. Retain
price history when provider names/operators change and monitor resulting
behaviour; do not assume current station name is true for prior data.

The station qualifies on 294/299 E10 and 309/309 U91 mature arrivals under
the 60%-near-cheapest historical cohort rule. (These are qualification
shares, not the percentage of days it is literally the cheapest.)
Station-calibrated model vs Phase 4:

| Fuel | Deadline | Regret Phase 4 → candidate (c/L) | Costly waits Phase 4 → candidate |
|---|---:|---:|---:|
| E10 | 3d | 1.197 → 0.945 | 5.69% → 4.35% |
| E10 | 5d | 1.713 → 1.480 | 9.36% → 8.36% |
| E10 | 7d | 1.856 → 1.814 | 9.70% → 9.03% |
| U91 | 3d | 0.944 → 0.845 | 4.21% → 3.56% |
| U91 | 5d | 1.431 → 1.208 | 7.77% → 6.47% |
| U91 | 7d | 1.661 → 1.535 | 7.44% → 6.80% |

Small overlapping station-level samples, exploratory outcomes only.
Freedom Fuels Mt Gravatt (61401545) had zero qualifying cheap arrivals
under this definition, so personalised routing preserves its Phase 4
performance (E10 292, U91 327 mature windows). This does not mean it is
never cheap; only that it did not meet the stringent historical local
near-cheapest frequency criterion.

## PetrolMate API

See [PETROLMATE.md](PETROLMATE.md), including public documentation, terms,
source timing and proposed permission questions. API area lookup could
serve as a secondary price input/identity cross-check after permission,
but the terms require prior written commercial consent and general
automation consent; not an existing licensed live alternative. Published
sync schedule for QLD is twice daily, not continuous retailer events.
No request or data from PetrolMate was used in ANY backtest. Offline
normalizer tested against synthetic sample, fails closed by default, maps
cents/L and fuels, uses separate station ID namespace, rejects implicit
timestamp timezone assumptions, and marks all quotes non-forecast-ready.
Direct government API is preferred for robust timely alerts.

## Independent research gate

Frozen secondary station-calibrated numeric model with as-of-Nov 2026 split,
same as Phase 4 shadow (fit through June, calibrate July–Nov), and immutable
station offsets, source + prefix hashes. Portable prediction error <1e-7
on 5,000 historical rows. Code verifies Phase 4/3 frozen holdout first,
new 19-feature and cheap cohort prefix, exact official station IDs and
separate unseen Dec 2026 vs strict prospective Jan 2027+ reporting. Proposed
gate stated in results/station-freeze.json; no auto-promote. Actual score
on historical-only verified archive returns PENDING_NO_MATURE_WINDOWS.
Main selection remains Phase 4, secondary station model is exploratory.
No direct-cost artifact promoted: the separately reproducible recipe may
inform a future pre-registered horizon-specific challenger.

## Reproduction

From root, reuse Phase 1/2 verified historical cache and matching Python
versions as Phase 4. Comparator fit/predict uses two numerical threads to
reproduce exact comparator values.

    python research/phase5/test_phase5.py
    python research/phase5/personalized.py
    python research/phase5/direct_cost.py
    python research/phase5/named_station.py
    python research/phase5/policy_control.py

Four prior Phase 4 mechanical tests and eight Phase 5 tests including cohort
support, point-in-time prefix and altered future prices, completed station
cycle gaps, daily deadline, direct-cost action, and offline API permission/
timestamp behaviour. Use committed frozen artifact rather than re-freeze.
After preparing the Phase 3 verified holdout:

    python research/phase5/station_shadow.py score

The model study is Brisbane daily close, not all-QLD/all-fuel live
predictions. Data age and missing observation rules from Phase 1 apply.
Discounts, locks, personal fuel gauge/remaining range and detours are
not included. Safe maximum wait is user-chosen; never advise waiting
beyond safe fuel availability. No live site or push notification changes.

Full results: summary.json, full-backtest.json.gz (complete primary metrics),
direct-cost.json, named-stations.json, policy-control.json, station-aliases.json,
station-freeze.json and station-validation-status.json.
