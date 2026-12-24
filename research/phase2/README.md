# FuelTiming algorithm development — Phase 2
**61-feature point-in-time research models | 24 December 2026**

## Decision and status

**Promising dashboard buying model; no production change.** Select the regularised logistic two-head model for further independent testing. Retain the original Fill up / Watch notification tiers and schedule until a challenger meets both alert gates on new data. None of the tested alert classifiers met both gates in the 2026 historical replay. Do not advertise the logistic model's exact estimated probabilities: 2026 calibration is weak.

Phase 2 depends on [Phase 1](../phase1/README.md)'s 95 official monthly QLD CSVs, 5,977,255 raw reports and reconstructed as-of closing prices. Focus the initial model on **Brisbane E10 and U91**. Do not transfer it to other regions or diesel/premium grades yet. The website, deployed simulation and production TypeScript forecast are intentionally unchanged.

## 1. The decision we are predicting

Separate two tasks:
- **Dashboard decision:** With a user-specified safe maximum wait of 0–7 days, choose whether to buy the usual station's fuel now or wait and reassess. Train probabilities of any >=10¢/L increase and any >=3¢/L saving within each remaining horizon. The second head estimates the *opportunity* to save, not the amount of the saving. 1 minus the saving probability is a rough chance that no further 3¢ saving occurs, not the exact percentage through the economic cycle.
- **Push notification:** Keep the original engine's exact scheduled dates and its three-day cooldown, including Watch dates. Reclassify candidates only when a challenger passes both precision and original-hit retention gates. The original engine does not issue fresh alerts every day. The dashboard decision is evaluated independently and is not a proposal to send more alerts.

A driver who cannot safely wait must buy fuel regardless of predicted prices. No tank telemetry, driving assumptions, discounts, route costs, or actual purchases were available. This is a closing-price study; post-close recommendations are not guaranteed to be actionable intraday.

## 2. Feature engineering and data integrity

The feature builder aligns the Phase 1 replay's 230 static study-site IDs with the underlying change reports, including quote ages. For each grade, every feature is computed from information through that AEST daily close. 61 numeric features include:

| Group | Examples |
|---|---|
| Base | Current posted price, fuel grade |
| Own price | Recent drops, distance above rolling lows, rolling relative position, gap to market quartiles |
| Breadth | Fraction of OTHER comparable sites rising, reversal breadth, acceleration, market median slope, dispersion |
| Cycle age | Online reset age, elapsed quiet days, previous completed reset interval, trailing market position |
| Local | Prices and movement of 12 nearest other sites; available-count and median/minimum gaps |
| Station profile | Trailing 180-day jump rate, early-jump share, persistent cheapness |
| Cross fuel | Other grade's market breadth, reversal, same-site movement, regional trend |
| Intraday | Distinct site upward/downward >=10¢ changes, afternoon jumps, reporting activity and latest report hour |
| Freshness | Quote age, available sites, comparable history |
| Calendar | Weekday/month sin/cos |

Fixed geometry is earliest known Brisbane site coordinates, as in Phase 1's expanded benchmark. Local group membership is fixed nearest twelve sites (not the production classifier's nearest-ten *currently reporting* sites) with available current observations only; no site identifier as a predictor. It cannot reconstruct future station moves, intraday feed delivery lags or the actual willingness to sell a carried quote. Intraday aggregate features use time stamps at daily close, **not** early-morning availability. Previous price reports, not future station ranks, determine leading behavior. Imputation/scaling are fitted solely on the training sample; NaNs retained in feature construction.

Every outcome uses the same fully observed/carried seven-future-close windows across both strategies and all horizons. Outcomes cannot cross an evaluation partition's end. The source archives and preparation rules are those from Phase 1.

Verification: every feature matched the truncated first 1,200-day build for each grade; 8 tests include independent prefix invariance, future-label, maturity purge, portable inference, deadline and adaptive-threshold tests. 3,000 randomly selected real evaluation windows were independently recomputed using scalar price-label and buying-policy loops, including exact remaining-horizon indexing. The original engine's 2026 alert counts, regret and expensive-mistake rates match Phase 1. A stricter quote-age subset is independently reported.

## 3. Chronological model development (retrospective, not a blind test)

Train two pooled-grade binary heads, with horizon 1–7 as an additional feature, on <=150,000 deterministic station-day/horizon draws from each fit window. No random split into training and validation days. Fit a separate Platt calibration curve per head/horizon on <=70,000 earlier calibration station-days; enforce nested event probabilities via cumulative maximum across horizons after calibration. The station-day subsample addresses runtime, not independence. Logistic model uses median imputation plus missingness indicators and standardised L2 regularisation. Histogram gradient-boosted trees use 80 iterations and fixed settings; the adaptive/recent variant uses only a two-year fit window.

Model selection and purchase-rule search use only May–December 2023 development outcomes; fit through 2022 and calibrate Jan–Apr 2023. For each of 2024, 2025 and 2026, refit from available prior history through June of the prior year, calibrate July–December of the prior year, then evaluate that calendar year (2026 through Nov). In every fit, calibration and evaluation window purge the last seven decision dates so outcomes mature inside that window. All candidates retain the development-chosen purchase policy and alert parameters in later folds. Earlier evaluation years can train later models, as in real rolling-origin prediction. These historical years were already explored in Phase 1, so this is **not an independent external validation**. No claim of prospective accuracy.

### Individual feature tests

Development-only seven-day regularised logistic models, evaluated on 89,030 complete May–Dec 2023 station-days across both grades. Add each group to the base price/grade model, then separately remove each from the full model. AP = average precision (area-summary of precision-recall ranking; higher better), not alert hit rate. Brier and calibration diagnostics are saved. Correlated groups can substitute for one another; this is not causal feature importance or evidence of independent predictive signals.

| Features | Rise AP | Saving AP |
|---|---:|---:|
| Base price and grade only | 0.403 | 0.779 |
| + cross fuel | 0.700 | 0.854 |
| + own price position | 0.688 | 0.865 |
| + breadth | 0.620 | 0.872 |
| + intraday movement | 0.582 | 0.843 |
| + cycle age | 0.522 | 0.799 |
| + local peers | 0.487 | 0.832 |
| + freshness | 0.422 | 0.786 |
| + calendar | 0.406 | 0.770 |
| + station profile | 0.371 | 0.752 |
| **All 61 features** | **0.839** | **0.904** |

Omitting own-price features from all reduced rise AP from 0.839 to 0.776, while removing cross-fuel or local features reduced it only slightly (other features already encode overlapping signals). Removing some features like freshness or intraday marginally improved development rise AP: these features should not be assumed useful on unseen data. Calendar alone added almost no rise-ranking lift. Cross-grade moves are often simultaneous, not proof of causal leading behavior. The group tests are for scientific diagnosis; the frozen model family selection used full features, not a post-hoc ablation subset.

## 4. Buy-or-wait policy

For each possible purchase day, let h be the number of days the driver can still safely wait. Compare calibrated *scores* for >=3¢ saving within h, >=10¢ rise within h and >=10¢ rise tomorrow. Search a predeclared development grid of score thresholds and risk weights, choosing minimum mean cost regret + 10¢ penalty per expensive wait averaged across both grades and 3/7-day deadlines. The selected logistic policy is:
```
Fill up when saving_score(h) - rise_score(h) - 3 * rise_score(1) <= 0;
otherwise Wait, and reassess tomorrow.
If h = 0, purchase at the deadline.
```
The weight on tomorrow's hike helps avoid waiting through an abrupt reset. The formula uses probabilities as scores; it is not expected-dollar maximisation or proof of calibrated confidence. Future prices are never part of a decision. The policy must not recommend extending the safe window. A live implementation should abstain if prices/market evidence are inadequate; the portable research helper guards missing current price and fewer than 20 comparable sites. The retrospective matched-window policy uses all known Phase 1 closes for fair comparison. The protective abstention guard itself is not separately scored as a live workflow.

Three model candidates, same matched 2026 E10 seven-day sample:

| Candidate | Mean regret | Expensive waits |
|---|---:|---:|
| Production engine | 3.989¢/L | 15.99% |
| Regularised logistic | **1.914¢/L** | **6.54%** |
| Expanding boosted trees | 2.330¢/L | 8.98% |
| Recent (2-year) boosted trees | 2.539¢/L | 9.02% |

Logistic won the *2023 development objective* (0.402 vs 0.455 and 0.482); it was not selected because it happened to do better in 2026. Expanding trees did better on some later years, so retain them as a future challenger. A simpler model is useful when price behavior changes.

## 5. Historical decision-quality results

Each scenario begins at a station's closing price. Score the first predicted buy day at that day's close or buy on the deadline. Same station and complete future closes, no switching or discounts. Regret = paid price minus hindsight cheapest close over the allowed days, including today; expensive wait = paid >=10¢/L above arrival. Expensive-wait metric is zero for buy-now by definition; it does not imply buy-now is cheapest. The champion policy buys on its next actual Fill up alert (not Watch), otherwise on deadline. All original scheduled alerts, including ones with incomplete subsequent outcomes, are included in decision replay.

### Seven-day maximum wait, each historical fold

| Year | Fuel | Matched arrival windows | Old regret | New regret | Old expensive waits | New expensive waits |
|---|---|---:|---:|---:|---:|---:|
| 2024 | E10 | 61,981 | 3.69¢ | 0.82¢ | 8.60% | 0.92% |
| 2024 | U91 | 74,761 | 3.58¢ | 0.90¢ | 8.32% | 0.67% |
| 2025 | E10 | 62,147 | 2.70¢ | 0.85¢ | 6.33% | 1.16% |
| 2025 | U91 | 74,994 | 2.62¢ | 0.84¢ | 6.20% | 0.90% |
| 2026 | E10 | 56,580 | 3.99¢ | 1.91¢ | 15.99% | 6.54% |
| 2026 | U91 | 68,336 | 3.98¢ | 1.85¢ | 16.28% | 6.20% |

### 2026 by waiting horizon

| Fuel | Max wait | Old regret | New regret | Relative reduction | Old expensive waits | New expensive waits |
|---|---:|---:|---:|---:|---:|---:|
| E10 | 3d | 2.07¢ | 1.05¢ | 49.4% | 6.74% | 3.40% |
| E10 | 5d | 3.09¢ | 1.52¢ | 50.7% | 12.27% | 5.72% |
| E10 | 7d | 3.99¢ | 1.91¢ | **52.0%** | 15.99% | 6.54% |
| U91 | 3d | 2.06¢ | 1.00¢ | 51.6% | 6.72% | 3.13% |
| U91 | 5d | 3.08¢ | 1.46¢ | 52.6% | 12.43% | 5.34% |
| U91 | 7d | 3.98¢ | 1.85¢ | **53.6%** | 16.28% | 6.20% |

At seven days, expensive-wait risk decreased 59.1% for E10 and 61.9% for U91 relative to champion. Within 2¢ of the best available closing price increased from 68.8% to 80.7% and from 68.6% to 80.8% respectively. The selected model bought after an average of 4.29 and 4.21 days, not a blanket recommendation to wait seven days. Mean paid price changed from 195.84 to 193.76¢ for E10 (about $0.93 on 45L relative to champion) and 198.36 to 196.22¢ for U91 (about $0.96). The averages across arbitrary overlapping historical arrivals are not promised savings per real fill.

In 2026 E10 the buy-immediately and weekday controls had regret 5.17 and 5.54¢/L respectively. The approximate simple breadth control had 4.54¢/L (uses the Phase 2 trailing-floor feature and comparable-count definition, so not identical to Phase 1). Among the stricter subset where all eight quotes in each window are at most seven days old, E10 regret is 4.42 -> 2.06¢/L, expensive waits 18.43% -> 7.04% (45,690 windows). U91 regret 4.49 -> 2.01¢ and expensive waits 19.06% -> 6.80% (54,390 windows). Direction holds, though stricter freshness selects more active station histories.

Paired 42-day contiguous market-block bootstrap (8 blocks in 2026, 1000 resamples) estimates E10 regret difference −3.29 to −0.94¢/L, U91 −3.32 to −0.89¢/L (approximate 95% intervals). Expensive-wait rate change −16.08 to −4.12 percentage points in E10; −16.47 to −4.51 in U91. Blocks and grades are correlated; these do not establish independent out-of-sample performance.

### Favorite stations (2026 E10, seven-day max wait)
| Station | Complete windows | Old regret | New regret | Old expensive waits | New expensive waits |
|---|---:|---:|---:|---:|---:|
| Freedom Fuels Mt Gravatt | 292 | 3.03¢ | 0.80¢ | 17.12% | 2.40% |
| Liberty Annerley | 299 | 4.01¢ | 2.05¢ | 15.05% | 11.04% |

Illustrative selected success, **historical**: Liberty Annerley on 27 July 2026 was 174.5¢/L; the new policy waited one day, then selected Fill up at the same 174.5¢ close on 28 July. Champion buying policy eventually paid 187.5¢/L, difference 13¢ (about $5.85 on 45 L). This is a deliberately selected example of a favorable decision, not a representative result or live price. The whole-station metrics above include all successes and failures.

## 6. The notification problem remains unsolved

Seven-day Fill up precision = count of selected alert dates followed by a >=10¢ rise within seven closes / all selected scored alerts; retention = selected correct alerts / all correct original scheduled alerts, including Watch. Do not call generic ML AP or decision regret alert accuracy. Target >=75% precision and >=95% retention **simultaneously per grade**. The 2026 baseline had 808 hits / 1,067 Fill up from 852 total correct original E10 dates; U91 958/1,303 from 1,011 original correct dates.

Global seven-day score reclassification (including optional blend with original tier) selected expanding trees on 2023 dev alone and retained >=97% of original dev hits. Separately tested classifiers trained only on alert dates (dev-selected recent trees), grade thresholds adapted to a trailing 120-day history (90/120/180 chosen on 2023 dev), and a monthly refit with trailing mature 90-day thresholds (dev-selected recent trees). The latter two were exploratory responses to observed drift; therefore not blind experiments. Threshold fits use only warnings whose full outcomes are available by the decision close, include the original-tier option and never change the scheduled dates. All thresholds are recorded.

| 2026 approach | E10 precision | E10 retention | U91 precision | U91 retention |
|---|---:|---:|---:|---:|
| Existing tiers | 75.73% | 94.84% | 73.52% | 94.76% |
| Global score, dev-selected boosted | 68.57% | 74.53% | 66.39% | 70.13% |
| Dedicated ranker, dev-selected recent trees | 66.98% | 59.04% | 70.86% | 69.04% |
| Adaptive thresholds (120-day) | 69.46% | 93.43% | 69.57% | 82.99% |
| Monthly classifier refits | 69.68% | 82.28% | 70.24% | 84.27% |

No approach qualifies for replacing existing alerts. A hindsight-only threshold sweep of the dedicated ranker's 2026 scores estimated best possible precision at >=95% retention (within the tested score/tier blends): E10 75.70%, U91 72.20%. This is **not a deployable backtest** because it uses 2026 outcomes to choose thresholds. It suggests the U91 ranking itself—not just a cutoff—is weak. July 2026 alone contained 94 incorrect E10 Fill up dates (163/257 hits) and 115 U91 misses (179/294 hits); some other months had no scheduled Fill up alerts. Risk is clustered around price episodes. Pursue new cycle-reset/leader reliability and genuine intraday data before changing alerts rather than curve-fitting these months.

## 7. Probability calibration caution

The selected logistic seven-day rise Brier score in 2026 is 0.181 (E10) and 0.183 (U91), with 22.7% underlying rise prevalence, so worse than a hindsight constant-prevalence reference (~0.176). Expected calibration error is about 12.3–12.7 percentage points (10 equal-width bins). Seven-day saving Brier is 0.223/0.225 with 42% prevalence; ECE ~12.4–12.9 pp. Tomorrow rise scores have base rate ~2% and are noisy. These scores can still contribute to useful *decisions* when combined, but do not yet justify exact customer-facing probabilities or precise countdowns.

An exploratory causal monthly Platt recalibration of frozen 2026 coefficients using prior 90 days of matured labels worsened E10 rise Brier to 0.206 and U91 to 0.208, and increased seven-day policy regret to 3.47/3.38¢. Short recent windows contain few independent price cycles and can overreact; keep original frozen curves for the research candidate. Do not cherry-pick the latest test year to choose a new feature set or thresholds.

## 8. Gate status and next phase

| Historical 2026 gate | Result |
|---|---|
| Reduce regret >=20% | Pass in retrospective test: 52.0% E10 / 53.6% U91 |
| Reduce expensive waits >=25% | Pass in retrospective test: 59.1% / 61.9% |
| >=75% Fill up precision AND >=95% original correct alerts retained for both grades | **Fail; preserve existing notifications** |
| Reliable calibrated probability display | **Not yet** |
| Independent real-world verification | **Not yet** |

For Phase 3, freeze the selected family, feature definitions, policy and baseline. Validate on later unseen reporting months and shadow live data after API approval; ideally cover several independent reset episodes and changing regimes. Compare champion and candidate on matched windows and tiers, report cycle-block uncertainty, calibration, horizon-specific regret, expensive waits, coverage/abstention, station/region/grade transfer and timing. Investigate a properly calibrated next-day jump hazard and a cost/quantile model of how much can still be saved (not just occurrence), using forward-only training. Introduce a cycle gauge only after adequate calibration; wording can emphasize qualitative decision/uncertainty rather than unsupported numeric countdowns. Preserve safe wait limits, stale-data warning and actual discounts handled independently.

## 9. Code and reproducibility

From repository root after [Phase 1 preparation](../phase1/README.md), with Python 3.11+ and Node version from package.json. All raw files, matrices and joblib weights are local in ignored .data directories. The source manifest in Phase 1 pins the exact CSVs. The JSON weights committed here are portable numeric model artifacts, not executable pickles or production code. The replay checkpoint was evaluated in 2026; the separate shadow checkpoint trained through June 2026 and calibrated Jul–Nov 2026 is for later genuinely unseen months, **not** the weights used to claim the 2026 result. Both were checked on 10,000 rows against scikit-learn at all horizons (max absolute error <1.4e-7). Shadow checkpoint has no independent test yet. Do not load untrusted joblib files.

```sh
python -m pip install -r research/phase2/requirements.txt
python -m unittest discover -s research/phase2 -p 'test_*.py'
python research/phase2/features.py
npm ci
node --import tsx research/phase2/export_schedule.ts
python research/phase2/train.py
python research/phase2/ablation.py
python research/phase2/alert_rank.py
python research/phase2/adaptive_alert.py
python research/phase2/monthly_alert.py
python research/phase2/export_model.py
python research/phase2/decision_audit.py
python research/phase2/recalibrate.py
```

Primary outputs:
- [Model-selection metadata](results/model-selection.json), [development](results/development.json), [2024](results/walk-forward-2024.json), [2025](results/walk-forward-2025.json), [2026](results/walk-forward-2026.json)
- [Feature group diagnostics](results/ablation.json), [decision audit/freshness/favorite stations](results/decision-audit.json)
- [Scheduled re-ranker](results/alert-rank-results.json), [adaptive thresholds](results/adaptive-alert-results.json), [monthly alert refit](results/monthly-alert-results.json), [monthly recalibration](results/recalibration-results.json)
- [Replay weights](results/replay-model-2026.json), [future shadow weights](results/shadow-model.json)

Data lineage and licence: adapted from State of Queensland (Queensland Treasury), [Fuel Price Reporting 2019–2022](https://www.data.qld.gov.au/dataset/fuel-price-reporting-2019-2022), [2023](https://www.data.qld.gov.au/dataset/fuel-price-reporting), [2024](https://www.data.qld.gov.au/dataset/fuel-price-reporting-2024), [2025](https://www.data.qld.gov.au/dataset/fuel-price-reporting-2025), [2026](https://www.data.qld.gov.au/dataset/fuel-price-reporting-2026), CC BY 4.0. Phase 1 documents cleaning, exclusions and source hashes. All reported metrics are independent analysis, not Queensland Government predictions.
