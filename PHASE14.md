# Phase 14 — Adaptive cycle intelligence (shadow only)

## Hypothesis and protocol

Phase 13 reduced severe waiting losses but remained weak at identifying worthwhile waiting opportunities in a slowly declining cycle. This phase experiments with two additional causal indicators, on top of the Phase 13 combined guard. The production dashboard recommendation and background push policy stay unchanged. The challengers cannot originate a WAIT or alter an existing confirmed range, deadline or review schedule.

- **Momentum:** the current close is within 8¢/L of the trailing 28-close minimum, 3-day and 6-day net movements are non-increasing, the last three day decline is at most 1¢/L, seven-close range at most 6¢/L, the recent six-day average decline times the remaining horizon is less than the greater of 2.001¢/L or the fill-size-adjusted minimum worthwhile saving, and the frozen model saving-event signal is below 50%. It stops an existing WAIT, not a guarantee of a bottom.
- **Similar windows:** compare station/grade-local past closes within the trailing 90 close slots using a fixed additive scaled distance in 28-day price gap, 3- and 6-day change, 28-day range and flat streak; retain distance ≤2.4. Only prior complete future paths of the same horizon, ending strictly before the decision close, may contribute. Nearest matches are spaced by more than the greater of horizon and two closes, up to 12; require ≥5 separated matches from ≥2 distinct 21-close blocks. These are descriptive frequencies, not independent trials or calibrated probabilities. Stop an existing WAIT if ≤20% of matches had a >2¢ saving and either mean positive best-price savings <75% of the worthwhile threshold or ≥20% had a ≥10¢ rise, with a weak frozen saving signal. If no matches, keep Phase 13 advice.
- **Combined:** either guard, after Phase 13. No fitting, scaling or tuning based on the new stress outcome.

We compare the currently deployed model, Phase 13, each additional branch and combined at 45 L and $1 minimum worthwhile saving. All are paired with the same preferred station, fuel grade, initial quote, one- through five-day maximum confirmed horizon and both no-history/regular-due driver profiles. The actual production recommendation and session are called each close; abstentions buy at that close in the replay. Guard decisions only stop existing WAIT, so no additional sessions or new WAITs occur. Evaluate actual purchase prices, 10¢+ costly waits vs arrival, near-best, correct Fill (arrival within 2¢ of eventual window low), correct Wait (later opportunity >2¢), and original correct Wait retained (vs Phase 12 and Phase 13). Only complete six-close matched paths included. No discounts, travel costs, or real user receipts in this benchmark. Real wallet expiry is intentionally out of scope (Phase 13 tests it separately).

- Original 33-close demo, previously studied.
- Phase 13 90-close stress, previously studied, including slower-cadence block.
- **New 100-close prolonged cycle (synthetic days 202–301):** use prior Phase 13 stress as warm-up after day 112; first 50 closes at 0.48x speed, next 50 alternating pauses and cut periods, staggered 10¢ and 14¢ surges, 4¢ relief, selected stock-outs. Fixed deterministic schedule, not tuned to the model output. Frozen Phase 6 and Phase 4 model hashes are verified, and predictions on the first stress close match independent truncated-prefix inference. The price features use at most the trailing 90 closes; no future paths enter the current forecast.

Promotion requirements stay ≥75% correct Wait, <1% costly waits, ≥90% correct Fill, ≥95% prior correct Fill and Wait retention, ≥90% of positive Phase 13 average savings, zero deadline violations, and independent post-freeze live validation. Overlapping synthetic windows are **not** independent historical trials. 

## Reproduction

```sh
set -o pipefail
node --import tsx research/phase13/stress-panel.ts | OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 python research/phase13/stress.py /tmp/phase13-stress.json.gz
node --import tsx research/phase14/slow-panel.ts | OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 python research/phase13/stress.py /tmp/phase14-slow.json.gz
node --import tsx research/phase14/backtest.ts /tmp/phase13-stress.json.gz /tmp/phase14-slow.json.gz
npm run check
npm test
npm run build
node hosted/verify.mjs
```

The generated raw stress data is not shipped to the browser. The validation report is served through a private endpoint; the lab lets the owner compare replay, station cohort, fuel grade, waiting horizon and model, and test the current simulated station with a hypothetical range and the saved fill volume. This does not change settings or issue alerts.

## Results and decision

The combined challenger meets all numeric targets **only on the already-examined original synthetic replay**. It is not robust on the new prolonged-cycle panel. Keep Phase 14 in the Prediction Lab; **no production model promotion or notification changes**.

| Original 105,500 scenarios | Deployed | Phase 13 | Momentum | Analogue | Combined |
|---|---:|---:|---:|---:|---:|
| Correct Wait % | 64.37 | 69.21 | 70.49 | 74.19 | 75.11 |
| Costly wait % | 2.22 | 0.093 | 0.093 | 0.093 | 0.093 |
| Correct Fill % | 87.68 | 92.89 | 93.56 | 94.64 | 94.88 |
| Phase 13 correct Wait retained % | 100 | 100 | 100 | 99.92 | 99.92 |
| Net mean saving (¢/L) | 2.259 | 3.046 | 3.038 | 2.813 | 2.808 |

| Phase 13 stress 321,270 scenarios | Deployed | Phase 13 | Momentum | Analogue | Combined |
|---|---:|---:|---:|---:|---:|
| Correct Wait % | 59.57 | 62.90 | 64.53 | 63.88 | 65.02 |
| Costly wait % | 1.838 | 0.739 | 0.719 | 0.737 | 0.719 |
| Correct Fill % | 73.80 | 78.26 | 79.51 | 78.94 | 79.67 |
| Phase 13 correct Wait retained % | 100 | 100 | 99.72 | 99.74 | 99.51 |
| Net mean saving (¢/L) | 2.212 | 2.625 | 2.618 | 2.607 | 2.602 |

| New prolonged-cycle stress 365,270 scenarios | Deployed | Phase 13 | Momentum | Analogue | Combined |
|---|---:|---:|---:|---:|---:|
| Correct Wait % | 36.63 | 38.38 | 38.94 | 40.11 | 40.07 |
| Costly wait % | 1.887 | 1.432 | 1.375 | 1.364 | 1.347 |
| Correct Fill % | 74.25 | 75.62 | 75.41 | 76.25 | 75.70 |
| Phase 13 correct Wait retained % | 100 | 100 | 96.37 | 96.56 | 93.66 |
| Net mean saving (¢/L) | 0.887 | 1.054 | 1.020 | 0.981 | 0.952 |

Retention is the overlap of Phase 13 correct Wait alerts with the tested policy, divided by Phase 13 correct Wait alerts; therefore the deployed model retains 100% of Phase 13's correct Waits. All policies retain 100% of deployed correct Fill alerts; all have zero deadline violations. The original/previous stress baseline metrics reproduce Phase 12/13. Across all panels 79,204 complete arrivals, 4,412 excluded arrivals, 792,040 overlapping paired scenarios, 228 stations. Analogue evidence supports only 22.8% (original), 6.1% (Phase 13 stress), and 21.4% (new stress) of all station-grade-close-horizon slots; the remaining slots abstain on this branch.

On the original consistently cheap cohort, combined correct Wait goes from 69.09% to 83.32%, zero costly waits, 100% of prior correct Waits retained; average price benefit falls from 0.643¢ to 0.596¢/L. In the new prolonged cheap cohort, combined precision improves from 19.63% to 29.54%, but correct Wait retention falls to 83.64% and average savings fall to 0.153¢/L. On the previously studied slower block, combined correct Wait improves 54.51% to 57.42%, costly waits 1.305% to 1.263%, and original correct Wait retention vs Phase 13 is 99.73%. The analogue-only challenger is the most promising for additional experiments on genuinely prolonged cycles because it improves precision while retaining 96.56% of Phase 13's correct overall Waits in new stress; however, it fails the core accuracy and costly-wait gates. The missing support and large performance gap indicate a regime shift, not a reason to keep adjusting thresholds on recycled synthetic panels.

Next: do a prospective live shadow evaluation and causal station/network cycle-regime features, using post-freeze Queensland price events and true reporting cadence once live access is approved. Compare against the existing simple strategy and preserve confirmed range, real-world effective savings and alert coverage. Do not promote because one synthetic pattern exceeds 75%.
