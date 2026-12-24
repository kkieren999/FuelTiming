# Algorithm Phase 3 — expected saving and next-day hike risk

**Status (24 December 2026): research complete; independent validation pending.**
No deployment, production forecast change, notification change or simulation
as a substitute for actual prices.

## Decision

Keep the Phase 2 logistic buying policy as the shadow candidate. The new
dedicated next-day hazard model ranks hike risk better, but the joint
savings/hazard policy is not better at saving drivers money in the most recent
year. Do not promote it or change the original scheduled Fill up/Watch alerts.

## Historical experiment

Reconstructed 95 official Queensland monthly CSVs, Jan 2019–Nov 2026, containing
5,977,255 raw reported rows. Evaluated E10 and U91 within the 230-site historical
Brisbane cohort. Use the 61 Phase 2 point-in-time features as of AEST daily
close, including cycle age, peer rises, local price gaps, intraday reporting,
and station history. An observation is scorable only if its current price and
all seven future daily closes are valid under Phase 1's data rules.

- Target 1: expected maximum nonnegative saving versus today's quote over
  the next 1–7 closes. This is an **opportunity**, not a promise that the driver
  can capture the lowest future price. HGB regression, random sampled horizon
  during training, nonnegative monotone predictions.
- Target 2: dedicated next-day event of at least 10c/L above today's close.
  HGB classifier, chronological Platt calibration. No future information in
  features.
- Decision: wait only when expected opportunity exceeds threshold + cost ×
  next-day hazard. Recalculate at each subsequent daily close and force the
  purchase by the driver's deadline. Missing predictions trigger buy, not wait.
- Fit through Dec 2022; calibrate Jan–Apr 2023; select threshold/risk cost on
  May–Dec 2023 only using mean regret + 10 × expensive-wait rate, equally
  weighted by 3/7-day horizons and both grades. Selected [0, 120], i.e. a
  decision penalty, not a prediction of a 120c price hike. Rolling-origin
  tests in 2024/25/26 fit through June of the prior year and calibrate July–Dec.
  Use the same seven-day-mature windows for every horizon.
- All archive dates have been explored previously. These are historical
  development results, not a new blind prospective test.

### Seven-day buying performance (c/L above hindsight cheapest close)

| Year | Grade | Phase 2 | Phase 3 challenger | Challenger change |
|---|---|---:|---:|---:|
| 2024 | E10 | 0.820 | 0.743 | −0.077 |
| 2024 | U91 | 0.898 | 0.732 | −0.166 |
| 2025 | E10 | 0.854 | 0.848 | −0.006 |
| 2025 | U91 | 0.843 | 0.866 | +0.023 |
| 2026 | E10 | 1.914 | 2.348 | +0.434 |
| 2026 | U91 | 1.848 | 2.341 | +0.494 |

2026 (Jan–Nov) matched station-day windows, E10 56,580 and U91 68,336:

| Metric | E10 original | E10 Phase 2 | E10 challenger | U91 original | U91 Phase 2 | U91 challenger |
|---|---:|---:|---:|---:|---:|---:|
| Mean regret (c/L) | 3.989 | 1.914 | 2.348 | 3.983 | 1.848 | 2.341 |
| Paid ≥10c/L more than starting price | 15.99% | 6.54% | 8.04% | 16.28% | 6.20% | 8.32% |
| Within 2c/L of cheapest attainable daily close | 68.77% | 80.74% | 74.27% | 68.58% | 80.81% | 74.23% |

The forecast horizon matters. For E10, Phase 2 vs challenger regret at 3, 5,
7 days: 1.048 vs 1.044, 1.523 vs 1.708, 1.914 vs 2.348. For U91:
0.996 vs 1.033, 1.459 vs 1.688, 1.848 vs 2.341.

### Next-day risk

Average precision (area-like ranking summary over the precision-recall curve;
not the percentage of correct notifications):

| Year | E10 Phase 2 → challenger | U91 Phase 2 → challenger |
|---|---:|---:|
| 2024 | 0.291 → 0.350 | 0.275 → 0.338 |
| 2025 | 0.298 → 0.311 | 0.277 → 0.294 |
| 2026 | 0.0763 → 0.0983 | 0.0735 → 0.0941 |

2026 base rate ~2.05%. Brier score improved from 0.02018 to 0.01989 E10
and 0.02050 to 0.01995 U91. Ranking improved in all six year/grade pairs,
but risk still weak in 2026: no justification for a reliable notification,
nor for displaying exact calibrated probabilities without independent testing.
The 7-day remaining-savings forecast has ~5c/L mean absolute error in 2026 on
both grades; a naive no-savings forecast has 5.17/5.10c/L MAE. So a precise
numeric savings prediction is not yet trustworthy as a dashboard headline.

The 2026 replay using Phase 2's portable exported weights exactly reproduced
all 12 matched (horizon × grade × baseline) policy records in Phase 2's
walk-forward archive. Six synthetic mechanical tests passed; the frozen
historical archive rebuild matched both feature arrays and all 26,361 alert
schedule entries. The evaluator returned PENDING_NO_MATURE_WINDOWS.

## Frozen independent test

The November 2026 CSV was the latest complete published month at freeze.
We freeze the **Phase 2 shadow-model.json**, not the 2026 replay-only model.
It was fitted through June 2026 and calibrated July–Nov 2026. Hashes of its
weights, feature code, production baseline, all historical source files (via
the locked manifest), station cohort and historical feature/schedule prefix
are in results/freeze.json. Future stations cannot alter this frozen cohort.
No new label is used to adjust the decision rule.

Two distinct future reports:

1. Unseen monthly archive: decision dates beginning 1 Dec 2026, when the
   official December CSV becomes available. This is newly available data,
   but dates before the freeze are not strictly prospective.
2. Strict prospective: decision dates beginning 1 Jan 2027, after the
   model/protocol freeze. Allow seven further days of outcomes; exclude
   incomplete maturity windows at each archive end.

Success gates for both E10 and U91: at least 20% regret reduction and 25%
costly-wait reduction versus the original algorithm at each 3/5/7-day wait
horizon; both paired 95% block-bootstrap 7-day difference intervals wholly
below zero. Require at least 1,000 scorable windows per grade and six full
42-day contiguous market blocks with valid observations on each day before
passing the gate. The earliest possible mature date is in September 2027;
earlier results remain provisional. The final gate does not auto-deploy the
model. Alert precision/retention are separately reported for the unchanged
original tiers. The prior goal remains ≥75% precision and ≥95% retention
for any new notification candidate; this phase changes neither the schedule
nor tiers.

## Reproduction

From repository root, with the Phase 1/2 research dependencies installed. This
run used Python 3.12.16, numpy 2.3.5, pandas 2.2.3, scikit-learn 1.8.0,
scipy 1.17.0, pyarrow 25.0.1 and Node 24.24.0. Feature fingerprints require
the same numerical stack; if a hash changes, stop and diagnose, not refreeze.
Raw data, prepared data, and predictions are local under ignored .data.

    python research/phase1/download.py
    python research/phase1/prepare.py
    python research/phase2/features.py
    node --import tsx research/phase2/export_schedule.ts
    python research/phase3/test_phase3.py
    python research/phase3/challenger.py

Use the committed freeze rather than running `frozen.py freeze` again.
On the original archive, the following performs the real pipeline end-to-end
and must return PENDING_NO_MATURE_WINDOWS:

    python research/phase3/frozen.py prepare
    node --import tsx research/phase2/export_schedule.ts .data/phase3/holdout/market.json.gz .data/phase3/holdout/schedule.json
    python research/phase3/frozen.py score

Once (and only once) December is published, extend the local verified cache:

    python research/phase3/ingest.py --end 2026-12
    python research/phase1/prepare.py --end 2026-12
    python research/phase3/frozen.py prepare
    node --import tsx research/phase2/export_schedule.ts .data/phase3/holdout/market.json.gz .data/phase3/holdout/schedule.json
    python research/phase3/frozen.py score

Repeat with the latest officially published **complete** month. Keep the
same frozen checkpoint and code. The ingest checks the official CKAN
metadata, exact months, checksums and resource identity. The evaluator
rebuilds labels, checks historical hashes, scores only fully observed windows
and records new source hashes. Persist each monthly evaluation result
separately; do not overwrite the committed baseline status. If the official
dataset changes historical content, stop and investigate rather than
silently adjusting the test.

## Limitations and next work

- AEST daily-close observation is not an anytime intraday live forecast.
  Prices are reconstructed under a 30-day maximum report-age rule and gaps
  are masked; the true live feed and historical archive can differ.
- Historical cohort is Brisbane E10/U91, not all Queensland or all fuels.
  Station-days are clustered and overlapping, not independent drivers.
- No driver should wait beyond their own safe fuel range. Discounts, detours,
  fuel locks, tank size and atypical station shutdowns are not model inputs.
- Investigate using the dedicated hazard solely as a separate risk feature and
  better calibrating it across market regimes. Pre-register any new policy;
  avoid tuning it using untouched holdout months. For now, the strongest
  supported dashboard recommendation remains Phase 2's dynamic buy/wait
  decision, with no exact savings or percentage claims until validated.
