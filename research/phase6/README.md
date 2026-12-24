# Algorithm Phase 6 — Short-horizon timing and refill scorecard

**24 December 2026. Research only, not live deployment.** Build on Phase 5
without changing the production forecast, alert schedule, existing models or
previous freezes.

## Decision

Separate price prediction from the decision to buy. The strongest new
retrospective buying candidate predicts the *cost of waiting one day*, given a
1–5 day deadline; it is better than the Phase 5 direct-cost model in 2026 on
every horizon and both fuels. However, it was not the overall development-set
winner and the historical years have already been explored. Keep it as an
exploratory challenger, not a promoted live model. The dedicated short price
event model is a distinct candidate: it predicts hikes better, but its
development-selected trading policy was not robust in 2026.

## Data and methodology

Same 95 verified official Queensland monthly CSVs, 5,977,255 price reports,
January 2019–November 2026, fixed Brisbane cohort of 230 stations, E10 and U91.
The 1-day horizon is a daily AEST close-to-close proxy for 24 hours, not
intraday live forecasts. Use the same completely observed 7-day arrival
windows for all 1–5 day deadlines. Apply the Phase 5 local cohort definition:
within 2c/L of the cheapest of 12 nearest other comparable stations on >=60%
of the trailing 180 days, requiring >=5 daily peer quotes and >=60 comparable
days. At nonqualifying stations the direct-cost rule falls back to Phase 4.
No future prices enter station eligibility or features.

2026 primary cohort has 6,795 E10 arrivals over 41 distinct stations, and 7,544
U91 arrivals over 48 distinct stations. These are hypothetical station-day
opportunities, not people or actual purchase records.

Compare Phase 4, Phase 5 direct (trained across 1–7 day deadlines), the new
short direct model, calibrated two-head cost/risk, a dedicated 24-hour plus
pooled short-horizon event model, and a hike-only guard on Phase 4. All
hyperparameter/policy choices made within family on the development period
(May–December 2023) before the 2024/25/26 evaluation. The short direct
regressor trains only 1–5 day deadlines: 88 prior signals plus horizon,
histogram boosted regression, 2x weighting of eligible cheap station days,
target actual difference in paid cost after waiting one day then following
Phase 4, plus a 10c/L costly-wait penalty. Teacher labels are produced by
chronological prior-trained models, never by hindsight-optimal purchase
decisions. The candidate buys when its predicted cost of waiting is >=1c/L;
otherwise it can wait, capped by the available deadline. Baseline Phase 4
and Phase 5 direct outcomes reproduce exactly on shared 3/5-day windows.

Define regret as the price paid above the *observed minimum* in the available
window, in c/L; costly wait = bought >=10c/L above the arrival price. Objective
= mean regret + 20 x costly-wait rate, equal grade/deadline weights. A penalty
weight of 20 is a research decision cost, not a price claim.

| Objective (lower better) | Dev 2023 | 2024 | 2025 | 2026 |
|---|---:|---:|---:|---:|
| Phase 4 | .2437 | .3627 | .3575 | 1.6422 |
| Phase 5 direct | .4197 | .2738 | .2953 | 1.3878 |
| Phase 6 short direct | .3338 | .2609 | .2965 | **1.2100** |
| Two-head | .2866 | .2648 | .2787 | 1.4591 |
| Short event | **.1949** | .3045 | .3488 | 1.6626 |
| Short hike guard | .2342 | .2689 | .2959 | 1.4622 |

Short direct's 2026 objective decreased 12.8% vs Phase 5 direct and 26.3% vs
Phase 4. In 2025 it was slightly worse than Phase 5 direct. The 2023 overall
winner short event used policy [0,1,5]; it did not beat the 2026 Phase 4
buying objective. Do not conflate the post-hoc challenger with the locked
development winner.

## 2026 retrospectively observed buying outcomes, consistently cheap stations

| Grade | Deadline | Phase4 regret | Phase5 regret | Short direct regret | Phase4 costly wait | Phase5 costly wait | Short direct costly wait | Short direct within 2c |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| E10 | 1d | .393 | .342 | .262 | 1.22% | .78% | .49% | 96.34% |
| E10 | 2d | .758 | .601 | .482 | 2.34% | 1.55% | 1.09% | 93.39% |
| E10 | 3d | 1.057 | .907 | .764 | 3.64% | 2.78% | 2.16% | 90.13% |
| E10 | 4d | 1.302 | 1.105 | 1.005 | 4.71% | 3.74% | 3.15% | 87.84% |
| E10 | 5d | 1.507 | 1.346 | 1.220 | 5.68% | 4.99% | 4.31% | 86.06% |
| U91 | 1d | .385 | .359 | .301 | .99% | .68% | .46% | 95.89% |
| U91 | 2d | .711 | .620 | .535 | 2.00% | 1.39% | 1.14% | 92.76% |
| U91 | 3d | 1.002 | .897 | .798 | 3.18% | 2.57% | 2.12% | 89.49% |
| U91 | 4d | 1.239 | 1.097 | 1.039 | 4.18% | 3.46% | 3.09% | 86.98% |
| U91 | 5d | 1.455 | 1.321 | 1.263 | 5.13% | 4.48% | 4.14% | 85.02% |

Regret is c/L, other columns rates of all eligible arrival opportunities.
Paired 42-day block bootstrap (8 blocks, descriptive after retrospective
candidate choice): E10 short direct vs Phase 5 costly-wait difference 95%
interval below zero at each deadline; some U91 intervals include no
difference. Full results include the absolute regret and paired estimates.
Do not claim independent proof from multiple overlapping station-days.

At Liberty Annerley (ID 61477691), on 299 E10 / 309 U91 mature arrivals
(294/309 qualifying cheap), Phase 5 and short direct E10 regret respectively
.245/.136 for 1d, .685/.565 for 3d, 1.185/.964 for 5d. E10 costly-wait rates
.33%/0%, 2.68%/2.34%, 7.02%/6.02%. Zero observed cases is not zero future risk.
For U91 regret .256/.205, .685/.595, 1.161/.952 respectively. Freedom Fuels
Mt Gravatt does not meet primary cheap eligibility in those windows.

## Prediction quality vs purchase quality

Actual >=10c/L rises within deadline. AP (average precision) measures how
well rare-event risk ranks genuine increases; it is not alert accuracy.

| Grade | Deadline | Phase 4 AP | Short event AP |
|---|---:|---:|---:|
| E10 | 1d | .078 | .093 |
| E10 | 3d | .177 | .210 |
| E10 | 5d | .297 | .331 |
| U91 | 1d | .075 | .107 |
| U91 | 3d | .175 | .194 |
| U91 | 5d | .279 | .299 |

Every 1–5d AP improved for both grades in 2026. The 1d event base rates are
only 2.27% E10 and 2.01% U91, so generic yes/no accuracy is misleading.
Brier score improved slightly at 1d; E10 calibration error increased
slightly. No new alert schedule or notification threshold is justified.
Use the event model as a separate risk-radar candidate.

## Reproduction / proposed independent gate

Recreate the exact Phase 2/3 data inputs as in the previous phases.

    python research/phase6/short_horizon.py
    python -m unittest discover -s research/phase6 -p 'test_*.py'
    python research/phase6/short_shadow.py freeze
    python research/phase6/short_shadow.py score

The portable hash-locked numerical
shadow bundle targets future official data, models frozen before new data
arrive. Never overwrite a freeze. Score requires the Phase 3–5 immutable data
prefixes, same station/market cohorts and complete future windows. Future gate:
both grades, >=6 complete 42-day market blocks, >=1,000 cheap arrivals and
>=30 distinct eligible cheap stations, average 1–5 day costly-wait risk
>=10% lower than frozen Phase 5 direct, no increase in mean regret, no horizon
>0.1c/L worse and paired 5-day costly-wait interval entirely favorable.
Separately track actual hike ranking/calibration. Human review before any live
change. New data after this archive are required.

Compact readable metrics in results/summary.json; complete diagnostics in
results/full-backtest.json.gz, and matched 2026 repeat in
results/paired-vs-phase5.json.

## My Fuel Card

See [SCORECARD.md](SCORECARD.md) and [scorecard-preview.html](scorecard-preview.html).
Local standalone mobile scorecard prototype tracks genuine fill-up visits,
optional litres/paid price and full/partial tank. Separate sample mode and
personal history. After five stamps estimate the usual interval and show the
likely refill routine; a current driver-confirmed range deadline is always
required before advising a wait. No actual driver data exist in the fuel
price archive; no measured improvement from personalized timing yet.
Apple/Google Wallet passes are a future opt-in integration, not already
issued. No production UI, accounts or notification changes.
