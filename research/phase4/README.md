# Algorithm Phase 4 — Adaptive Cycle Intelligence

**24 December 2026 — historical research completed. Independent validation pending.**
The production dashboard, Fill up/Watch notification schedule, and Phase 3
frozen baseline have not changed. This is stacked on the Phase 3 research PR.

## Finding

Aggressively retraining a model on recent fuel cycles was not a reliable buying
improvement. The promising result was a **stable annual logistic model with
eight additional causally calculated market/station regime inputs**. These
inputs adapt every day, even though the fitted weights remain stable. It
improved the most recent historical year at all three wait horizons in both
grades, and 2024 overall, but performed worse in the 2023 development period
and 2025. This is an exploratory challenger, not a validated successor.

### Dataset and method

The same 95 checksum-verified official QLD monthly CSVs, 5,977,255 raw records
(2019-01 to 2026-11), reconstructed Brisbane cohort of 230 stations and E10/U91
as in Phases 1–3. AEST daily closing prices; days with incomplete 7-day
outcomes are excluded, including the last 7 arrivals in every test fold.
The 2026 matched sample was 56,580 E10 and 68,336 U91 station-days. These are
overlapping observations, not independent drivers.

The benchmark is the exact Phase 2 buying rule using its walk-forward weights,
not the original push alert policy. Phase 2 and original data/code were not
changed. The 2025 and 2026 benchmark results reproduced **exactly** for all
3/5/7-day horizons and both grades. The 2026 additional-feature ablation was
also independently rerun with exact identical policy metrics.

## Primary predeclared experiment

Parameters in protocol.json were specified before the main run. Fit/calibrate
the Phase 2 comparator on the same date splits as earlier phases, and select
adaptive configuration/family on May–Dec 2023 only. Then evaluate 2024, 2025
and Jan–Nov 2026 without tuning those test outcomes. Optimize equal weights
over both grades and 3/5/7-day horizons: mean regret (c/L above the cheapest
available daily close by the deadline) + 10 × rate of buying ≥10c/L above the
starting price. Reevaluate each daily close; always enforce the user's
maximum waiting days. Missing predictions trigger buy rather than wait.

| Approach | Mechanism |
|---|---|
| Phase 2 | Stable prior logistic rule; comparison anchor |
| Recent calibration | Empirical-Bayes probability correction by observed grade, market context, price probability bucket and station |
| Rolling refit | 90-day refits; most recent 730-day fit period, 90-day calibration, 180-day recency weights, eight extra features |
| Adaptive expert | Select a policy at the start of a session by actual mature recent costs; commit to that policy for the session |

The online modules use complete 7-day outcome labels only from decision dates
t-8 or earlier. Context = rising/broad reset, falling, or normal (Phase 2
causal breadth/trend), split by historically low-price station
(trailing 180-day cheap share ≥25%). Local scores shrink toward aggregate
performance instead of overreacting to sparse station history.

Development selected rolling refit; its development objective improved
0.4023 → 0.3184. Locked calibration = 84-day window, strength 1.0; locked
expert = 42 days, margin 0.35c/L, station shrinkage enabled.

| Period | Phase 2 objective | Recent calibration | Rolling (development winner) | Expert |
|---|---:|---:|---:|---:|
| 2023 development | 0.4023 | 0.4647 | **0.3184** | 0.4334 |
| 2024 | 0.7147 | 0.7128 | 0.7903 | 0.7528 |
| 2025 | 0.7092 | 0.8210 | 0.9667 | 0.7399 |
| 2026 | 1.9702 | 1.9721 | 2.6335 | 2.4628 |

The locked rolling model failed each evaluation year. Recent calibration
reduced 2026 costly-wait risk (E10 6.54% → 5.68%, U91 6.20% → 5.52%) but
increased regret (E10 1.914 → 2.000; U91 1.848 → 2.000 c/L), and increased
7-day rise-probability ECE. Expert selection bought too early in falling
markets. Neither is promoted.

## Component diagnostics (exploratory, not eligible for primary selection)

Ablations separate new daily market inputs from more frequent refitting:
(1) annual Phase 2 training recipe plus eight new inputs; (2) rolling recipe
using only original inputs. Initially evaluated 2023 and 2026 as diagnostics,
then extended to 2024/25 after the encouraging 2026 result. Not tuned again.
The standalone annual-plus-regime model is a secondary shadow candidate
chosen after viewing these diagnostics; historic results do not constitute a
new independent test or valid post-hoc significance claim.

The eight additional point-in-time inputs are:

1. 28-day change in the regional median price.
2. 14-day mean absolute daily median movement.
3. 60-day mean absolute daily median movement.
4. 28-day mean regional rate of **realized** seven-day ≥10c rises.
5. 28-day mean regional rate of **realized** seven-day ≥3c savings.
6. Station-level 42-day realized seven-day rise rate.
7. Station-level 42-day realized seven-day savings rate.
8. Station's 14-day mean daily price change.

All are calculated from current/past closes only. For the last seven-day
outcomes, arrival is t-7 and the complete observation window ends at t.
No forward label or future cycle trough is a feature. Null coverage stays
null. Feature-prefix and future-shock mutation tests passed.

| Period | Phase 2 objective | Annual + 8 regime features | Rolling without new features |
|---|---:|---:|---:|
| 2023 development | 0.4023 | 0.4353 | 0.5009 |
| 2024 | 0.7147 | **0.6887** | 0.6883 |
| 2025 | 0.7092 | 0.7621 | 0.7497 |
| 2026 | 1.9702 | **1.6898** | 3.2992 |

The annual regime model's 2026 objective fell about 14.2%. Extra features
helped the rolling recipe compared to rolling without the new information,
but stable weights were substantially better in 2026.

### 2026 actual buying decisions, same station-days

| Grade | Wait | Phase 2 regret c/L | Annual + regime c/L | Phase 2 costly wait | Annual + regime costly wait |
|---|---:|---:|---:|---:|---:|
| E10 | 3d | 1.048 | 0.907 | 3.40% | 2.81% |
| E10 | 5d | 1.523 | 1.325 | 5.72% | 4.47% |
| E10 | 7d | 1.914 | 1.679 | 6.54% | 5.09% |
| U91 | 3d | 0.996 | 0.875 | 3.13% | 2.69% |
| U91 | 5d | 1.459 | 1.284 | 5.34% | 4.36% |
| U91 | 7d | 1.848 | 1.634 | 6.20% | 4.95% |

For seven days, within 2c/L of hindsight lowest daily close: E10 80.74% →
82.50%, U91 80.81% → 82.67%. The paired 42-day block bootstrap (8 blocks,
descriptive after seeing data) 95% intervals for regret difference:
E10 [-0.360, -0.114] c/L, U91 [-0.327, -0.095] c/L; costly-wait rate
difference: E10 [-2.54, -0.53] pp, U91 [-2.15, -0.43] pp.

### The usual cheap station and rising cycle

On 2026 arrivals at historically low-priced stations (as known at arrival,
not a hindsight station ranking), E10 8,317 windows and U91 10,019:
E10 regret 2.280 → 2.189c/L; costly wait 8.80% → 7.85%. U91 regret
2.251 → 2.179c/L; costly wait 8.82% → 8.13%. Smaller gains than overall.
For rising market arrivals, E10 20,414 and U91 24,047, annual plus regime:
E10 regret 3.263 → 2.790, costly wait 15.84% → 12.12%; U91 regret
3.105 → 2.682, costly wait 15.17% → 11.73%. During falling markets
regret improved but the ≥10c costly-wait rate rose slightly for both grades.

A separate post-hoc one-hypothesis probe applied recent probability correction
only in rising contexts (otherwise unchanged Phase 2). 2026 objective
1.9702 → 1.8891; E10/U91 seven-day regrets 1.914 → 1.859 and 1.848 →
1.820. Earlier years were slightly worse. The stable annual-plus-regime
challenger is more promising; neither probe is a validated replacement.

## Independent evaluation

Frozen a *new secondary* numeric shadow checkpoint fitted 2019–June 2026 and
calibrated Jul–Nov 2026; exact portable verification errors <1.1e-7 on
5,000 historical rows. Model, source and historical new-feature prefix hashes
recorded in results/regime-freeze.json. The original Phase 3 protocol/model
remain untouched. Use Phase 3's verified future archive, immutable cohort,
prices and labels. Distinguish unseen Dec 2026 archive from strict prospective
Jan 2027 onward; fully matured windows only. Same 3, 5, 7 day purchase
comparison against Phase 2's original frozen shadow. Proposed research gate:
six full 42-day blocks, ≥1,000 windows per grade, ≥10% regret reduction at
7 days, no worse regret or expensive waiting at all three horizons, and
upper paired 95% regret interval below zero for both grades. No auto-deploy.
Current output PENDING_NO_MATURE_WINDOWS from actual historical archive;
no simulated validation or new accuracy claim.

The result is not proof of live intraday predictive accuracy; it covers
Brisbane E10/U91 only. Do not display exact odds on the homepage as calibrated
certainty. Discounts, actual tank constraints, route, fuel locks and live
report latency are outside this backtest. Do not advise waiting beyond user
safe fuel range. Notification schedule/tiering stays unchanged.

## Reproduce

From repository root with the verified Phase 1/2 research cache and matching
dependencies (Python 3.12.16, numpy 2.3.5, pandas 2.2.3, scikit-learn 1.8.0,
SciPy 1.17.0, PyArrow 25.0.1). See Phase 3 for data retrieval and reconstruction.

    python research/phase4/test_adaptive.py
    python research/phase4/adaptive.py
    python research/phase4/ablation.py
    python research/phase4/ablation.py --extend
    python research/phase4/rising_guard.py
    python research/phase4/regime_detail.py

Use committed challenger weights, never overwrite the already frozen artifact.
After Phase 3 holdout preparation and schedule export, score:

    python research/phase4/regime_shadow.py score

No future validation is available until new complete official CSVs are
published. Four synthetic mechanics tests pass (maturity lag, correction
prefix, expert decision prefix, new-feature prefix). Both frozen holdout
evaluators pass end-to-end on historical-only data, correctly returning pending.

Detailed metrics: results/summary.json, results/full-backtest.json.gz (complete
main run incl. calibration bins and configurations), results/ablation.json,
results/rising-guard.json and results/regime-detail.json. No raw station price
files committed.
