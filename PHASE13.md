# Phase 13 — Risk-adjusted fuel intelligence (shadow only)

## Decision

Keep the deployed Phase 6/9 personalised recommendation and Phase 10 alert rule unchanged. The Phase 13 overlay is implemented and available to test in the owner-private **Prediction lab** at `/validation`. Its thresholds are fixed for this experiment, not calibrated live probabilities. A challenger can only stop an existing WAIT; it never creates WAIT, changes a user's range or extends a review/deadline. No subscriber, receipt or vehicle data is transferred by the lab preview.

## Paired replay

- Original (previously examined) synthetic panel: 33 closes, 228 Brisbane stations, 10,550 complete station-grade arrivals; 706 excluded windows.
- New stress panel: 90 closes, the same frozen model and warm-up, 228 stations, 32,127 complete arrivals; 2,043 excluded windows. From simulated day 112 change the synthetic cycle clock to 1.25x for 45 closes, then 0.75x for 45 closes; add staggered 8¢ and 12¢ surges and 6¢ relief. The model's exports are hash-verified and inference at the first stress close matches an independently truncated prefix.
- Each arrival has ten paired scenarios (two routine profiles × 1–5 day confirmed limits), each with the same six complete station-grade model quotes. Original: 105,500; stress: 321,270. Not independent trials, drivers or historical holdout. The historical model was frozen through Nov 30, 2026, and available historical closes do not provide independent post-cutoff live/intraday inputs.
- Every policy follows the actual existing `recommend()` session until it fills, abstains (buys at that close in replay), reaches deadline, or a risk guard stops a WAIT. The baseline matches Phase 12.
- All policies apply at every eligible close. Decision evidence only uses the close and trailing 60 close slots (at least 30 observations, at least 80% coverage, last observation exactly quote). The observed 60-close minimum is not a forecast or guarantee.
- Four fixed challengers: next-close rise probability signal ≥15%; minimum worthwhile saving ($1 at 45 L) if observed price headroom is smaller and frozen saving-event probability <50%; cheap-station guard with ≥8% next-close rise signal or ≤2¢ gap and <45% saving signal; combined union plus expiring single-use offer protection. The 3¢ saving and 10¢ rise event probabilities are model signals, not calibrated guarantees of realized outcomes. No future label enters a decision. Separate minimum setting avoids changing the alternative-station discount threshold.
- Offer cohort assumes a fictional 7-Eleven fuel lock 12¢/L below arrival pump price on its last day, instead of a recurring 6¢/L Linkt offer (no stacking). On subsequent synthetic closes only the recurring offer is assumed. The combined guard can preserve the incremental lock edge when it is at least the hypothetical minimum dollar saving and observed headroom, and saving signal is weak. The lab also previews the user's saved offers against the current simulated quote, with explicit fictional expiry, without mapping the real wallet expiry onto accelerated demo days. No real discount availability promised.

## Findings (percentages, unless specified)

| Original replay | Current | Combined |
|---|---:|---:|
| Correct initial Wait (later >2¢ lower) | 64.37 | 69.21 |
| Actual purchase ≥10¢ above arrival | 2.22 | 0.09 |
| Correct initial Fill (within 2¢ of eventual window minimum) | 87.68 | 92.89 |
| Mean saving vs arrival (¢/L) | 2.259 | 3.046 |
| Near-best realized | 96.36 | 98.79 |
| Original correct Fills retained | 100 | 100 |
| Original correct Waits retained | 100 | 99.99 |

| New stress replay | Current | Combined |
|---|---:|---:|
| Correct initial Wait | 59.57 | 62.90 |
| Actual purchase ≥10¢ above arrival | 1.84 | 0.74 |
| Correct initial Fill | 73.80 | 78.26 |
| Mean saving vs arrival (¢/L) | 2.212 | 2.625 |
| Near-best realized | 83.58 | 85.16 |
| Original correct Fills retained | 100 | 100 |
| Original correct Waits retained | 100 | 99.88 |

The worthwhile-saving filter produces the same overall regular-price results as the combined rule. The hike-only branch has zero overrides at its fixed threshold in both panels. Do not claim incremental effectiveness from that branch. The cheap-station guard has some benefit but overlaps the value branch. In the new stress cheap cohort, correct Wait improves from 32.10% to 38.33%; costly waits 0.091% to 0.087%. Most Wait opportunities remain inaccurate, particularly with slower cycles; 54.51% of new slower-cycle Waits are correct vs 52.36%. For the hypothetical lock cohort in the stress panel, the combined guard reduces costly waits 4.80% to 3.45% and mean extra cost over immediate effective-price purchase from 2.580¢ to 1.616¢/L. It does not make waiting generally worthwhile with a lock. No deadline violations. 

Promotion gates: correct Wait ≥75%, costly wait <1%, correct Fill ≥90%, preserve ≥95% baseline correct Fills and ≥90% positive baseline mean saving. Original combined meets four of five; stress meets three of five. Do not promote based only on synthetic data. The stress thresholds were not tuned to improve this report. Full breakdowns, including horizons, grade, cheap vs others, slower/faster stress and hypothetical lock, are in `research/phase13/report.json` and the validation lab. Recalculate with:

```sh
set -o pipefail
node --import tsx research/phase13/stress-panel.ts | OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 python research/phase13/stress.py /tmp/phase13-stress.json.gz
node --import tsx research/phase13/backtest.ts /tmp/phase13-stress.json.gz
npm run check
npm test
npm run build
node hosted/verify.mjs
```

The stress file is a generated research intermediate, not shipped to the phone. The frozen report is served from the build; no Python inference, model training, or heavy replay in the browser. To progress: secure live Queensland fuel API access, log prospective shadow observations (including source timestamps), use a chronological post-freeze holdout with actual availability, test subgroup risk and calibrated event probabilities, then only promote after passing predeclared goals. The existing background dispatcher remains unchanged.
