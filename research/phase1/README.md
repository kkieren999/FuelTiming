# FuelTiming algorithm development — Phase 1
**Historical research and baseline | 24 December 2026**

## Decision

Keep the production Fill up / Watch engine and simulated deployment unchanged. Phase 1 expands the historical evidence, audits the data, reproduces the current model, defines a decision-quality baseline, and identifies candidates for Phase 2. No new prediction model is trained or promoted in this phase.

The objective is to recommend when to buy at a driver's usual station, given a maximum safe wait, not simply to predict a price rise. For each feasible window, estimate (1) probability of an increase of at least 10¢/L, (2) probability of saving at least 3¢/L by waiting, and (3) the chance today's price is already within 2¢/L of the lowest price in that window. A Cycle Gauge should express position and uncertainty, not falsely assert an exact future trough.

## 1. Data inventory and quality

| Item | Count |
| --- | ---: |
| Official monthly CSV files, Jan 2019–Nov 2026 | 95 |
| Calendar days (AEST) | 2,891 |
| Raw source rows | 5,977,255 |
| Distinct eligible site IDs, including records with unusable prices | 1,912 |
| Deduplicated site/fuel/minute events | 5,967,109 |
| Last daily reports (including unavailable) | 4,314,736 |
| Valid or carried site/fuel/daily closes | 17,115,009 |
| Brisbane E10 sites / scorable 7-day windows | 185 / 463,699 |
| Brisbane U91 sites / scorable 7-day windows | 222 / 587,858 |

All 23 source SHA-256 checksums for 2025–26 matched the existing pinned importer. The other 72 files were downloaded and SHA-256 pinned in [source-manifest.json](results/source-manifest.json). There were no invalid or out-of-file-month timestamps in Queensland rows. The source provides transaction times (minute precision, UTC), not necessarily the time an API subscriber could observe a quote. It reports offered prices, not sales.

| Data quality issue | Rows |
| --- | ---: |
| Non-QLD | 3,817 |
| Unknown grade (one liquefied natural gas row) | 1 |
| Explicit stock-out (9999) | 45,454 |
| Other prices outside broad 20–500¢/L range or malformed | 2,427 |
| Rows in ambiguous same-site/fuel/minute price groups | 10,868 |

Prices are stored as integer tenths of a cent until daily panel creation. Convert UTC to AEST before selecting the final event per day. Stock-outs, invalid prices, conflicting same-minute quotes and days with zero reports in a region invalidate prior prices; a valid new report restores coverage. Otherwise carry at most 30 calendar days, no backward filling or interpolation. The 20–500¢/L research screen is deliberately broader than the production archive's 90–350¢/L modern petrol screen and may still retain reporting errors. Eleven monthly files needed Windows-1252 decoding, three had a leading '_id' column. Source schema is validated rather than silently skipped. Regional boxes are fixed research rectangles, not administrative boundaries; 'Other QLD' is a coverage bucket, not a unified petrol market. In lower-volume markets, a day with no reports can mean unchanged prices rather than feed outage; strict gap handling reduces and selects their sample (e.g., Cairns 325 zero-report days, Townsville 257). The regional findings are exploratory.

| Fuel | Historical sites with known closes | Known site-fuel days |
| --- | ---: | ---: |
| E10 | 1,061 | 2,467,673 |
| U91 | 1,712 | 3,861,279 |
| P95 | 1,161 | 2,387,054 |
| P98 | 1,401 | 3,141,573 |
| Diesel | 1,401 | 2,316,687 |
| Premium Diesel | 1,087 | 2,349,047 |
| LPG | 358 | 474,518 |
| E85 | 62 | 110,205 |
| Opal | 4 | 6,973 |

## 2. Existing engine: long-run baseline, not independent validation

Exact shipped replay reproduced E10 **2,075/2,743 = 75.65%** Fill up precision and **96.15%** hit retention, U91 **2,503/3,405 = 73.51%** and **96.57%** retention. Both years had been tuned; neither is a blind test.

Run the *unchanged* TypeScript engine on the expanded Brisbane archive, including earlier history for warm-up. Use earliest Brisbane metadata as fixed station coordinates (the engine needs static positions); actual historical region membership comes from as-of reports. This is not identical to the shipped archive (broader price screen, region/state validation, earlier warm-up, 230 vs 228 historical sites). Year-boundary outcomes must finish within their interval.

| Evaluation window | E10 Fill up precision | E10 original hits retained | U91 Fill up precision | U91 original hits retained |
| --- | ---: | ---: | ---: | ---: |
| 2019–23 | 94.54% | 98.49% | 94.91% | 98.88% |
| 2024 | 92.14% | 91.02% | 92.00% | 93.06% |
| 2025–26 | 81.31% | 95.94% | 79.80% | 95.98% |
| 2026 (Jan–Nov) | 75.73% | 94.84% | 73.52% | 94.76% |
| Full expanded archive | 91.01% | 96.75% | 91.00% | 97.39% |

The full-period result hides substantial drift. Do not market it as future accuracy. The 2026 E10 model has 808 hits out of 1,067 Fill up alerts. U91 has 958/1,303. Using the same complete seven-day outcomes as a denominator, 2026 E10 hits by 3/5/7 days were 441/664/808 (41.33%/62.23%/75.73%), U91 514/760/958 (39.45%/58.33%/73.52%). A temporal prefix audit verified that truncating all prices after 22 Feb 2024 preserved all 6,848 E10 and 8,926 U91 scheduled alert dates and tiers through that date with static metadata fixed. This checks one leakage mode; it does not establish model generalisation or eliminate selection bias.

## 3. Where cycles work

Define a descriptive reset proxy: at least 10% and three of at least 20 comparable stations rise >=10¢/L from their own four-close low, after >14 quiet days. This is a reproducible market-movement proxy, not an official cycle boundary or economic causal model. For a reset, measure the median market-price rebound from the lowest market median in the prior three days through onset to the highest median in the next ten days. All cycle statistics use posted-price site weighting, not volume weighting.

| Region (U91) | Sites | Reset proxies | Median days between | Median rebound |
| --- | ---: | ---: | ---: | ---: |
| Brisbane | 222 | 71 | 36 | 39.8¢ |
| Gold Coast | 136 | 70 | 37 | 40.0¢ |
| Sunshine Coast | 67 | 67 | 35 | 28.4¢ |
| Toowoomba | 46 | 47 | 51 | 26.0¢ |
| Townsville | 59 | 15 | 141 | 13.8¢ |
| Cairns | 42 | 11 | 108 | 16.0¢ |

Brisbane P95/P98 each have 71 resets with ~38¢/L median rebound. Brisbane standard diesel has 8 reset proxies; premium diesel 9. Avoid transferring the petrol sawtooth model to diesel, rural stations or sparse fuels without market-specific validation. Brisbane E10 inter-reset median rose from 35 days in 2019–23 to 40.5 in 2024 and 42 in 2025–26 (middle half 37–49.75 days in 2025–26). Cycle age is informative but cannot be an exact countdown.

## 4. Day of week is weaker than the cycle

66,336 complete E10 station-weeks (Monday–Sunday, all seven prices present) let each station-week contribute equally to every weekday. Average price deviation from its own weekly mean, in cents/L:

| Period | Mon | Tue | Wed | Thu | Fri | Sat | Sun |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2019–23 | +0.18 | +0.05 | -0.21 | -0.31 | -0.14 | +0.10 | +0.33 |
| 2024 | -0.37 | -0.01 | +0.09 | +0.14 | +0.07 | +0.05 | +0.03 |
| 2025–26 | +0.09 | +0.11 | +0.00 | +0.05 | -0.23 | -0.11 | +0.09 |
| All | +0.08 | +0.06 | -0.11 | -0.16 | -0.14 | +0.04 | +0.22 |

Monday was best in 2024, not consistently. The day-of-week mean differences are tiny compared with ~40¢/L cycle-reset rebounds. A weekday-only strategy is insufficient.

## 5. The strongest signal tested: price-rise breadth conditional on your station being near its own low

Condition on the station's current close being within 3¢/L of its trailing 14-day low, with all 14 closes available. Market breadth = fraction of OTHER stations with 4 complete closes that are now >=10¢/L above their own trailing four-close low. Require >=20 other stations. Compare only windows with all seven future closes; outcomes do not enter the signal. Historical station-days are correlated, not independent samples or alert episodes.

| Breadth (Brisbane E10) | Eligible windows 2019–26 | Rise >=10¢ within 7 days | Save >=3¢ by waiting up to 7 days | Price now within 2¢ of best |
| --- | ---: | ---: | ---: | ---: |
| <5% | 233,051 | 13.0% | 63.0% | 35.4% |
| 5–15% | 29,628 | 64.5% | 12.5% | 86.6% |
| 15–30% | 19,701 | 87.4% | 4.3% | 95.0% |
| >=30% | 8,934 | 90.3% | 2.2% | 97.5% |

**Drift matters.** For the 15–30% breadth band, seven-day rise frequency was 92.8% in 2019–23, 86.2% in 2024, 72.1% in 2025–26. At the same time, when it was below 5%, further 3¢ savings were possible on 61.3% of recent near-low days. Distinguish 'near local low' from 'no more meaningful savings'. Do not translate historical frequencies directly into today's calibrated probabilities. Shortening the carry horizon to seven days still shows the same directional pattern (all years E10 rise frequency 14.8%, 77.2%, 93.7%, 97.6% across the bands), but selects a smaller sample with active reports. See [sensitivity](results/quote-age-sensitivity.json).

Freedom Fuels Mt Gravatt (E10, all years): near low plus breadth <5% gave 170/1,465 (11.6%) seven-day rises and 68.9% chances to save 3¢ by waiting. Breadth >=15% gave 143/152 (94.1%) rises; no day in that band had a future price 3¢ lower. Liberty Annerley: 13.2% vs 84.9% rise frequency (1,316 vs 192 comparable days). Some recent station/band buckets are tiny (Freedom had just 8 eligible high-breadth E10 days in 2025–26); shrink station-level risk estimates toward local/market priors.

## 6. Intraday leadership is changing

Use original event timestamps, not just daily closes. For each reset proxy, inspect the first reported single >=10¢/L increase from the previous valid quote at each station (previous <=30 days old) in a window from 3 days before onset through 10 days after. Compute median hours from the earliest such event in the window; same-minute ties are not ordered. This ranks observed timing among participating movers, not causal influence or true market leadership. Era-specific names/brands at the event are used; brand changes and differing station counts complicate comparisons. Minimum 20 moves and 8 distinct reset windows per displayed group. Among 49 older and 22 recent Brisbane E10 reset windows, examples of earlier movers by median lag:

| 2019–23 | Median hours | Moves | 2024–26 | Median hours | Moves |
| --- | ---: | ---: | --- | ---: | ---: |
| 7-Eleven Ascot | 30.6 | 46 | EG Ampol Keperra | 53.7 | 20 |
| Ampol Foodary Toowong | 46.5 | 30 | BP Port of Brisbane | 58.4 | 20 |
| Ampol Foodary Hamilton | 47.0 | 46 | 7-Eleven Keperra | 70.9 | 20 |

Existing 20-move filter favours established, frequent reporters. The earliest event can be an unrelated price change; these summaries are candidates for *walk-forward* leader reliability research, not rules to hardcode, nor a proof that one brand initiates a reset.

## 7. Decision quality, not just hit rate

Simulate a driver arriving at each station's closing price on each day, who can buy that day or wait at most 3 or 7 days. Same complete 7-day price windows for every policy, same station, fixed amount; no station switching, discounts, travel or actual tank data. The hindsight minimum across the allowed days is an oracle only for scoring, never a decision input. Regret = paid price minus that hindsight minimum. Expensive wait mistake = paid price >=10¢/L above the starting price.

Fixed baselines: (a) buy now; (b) first Monday or Tuesday, otherwise buy at deadline; (c) buy on first day that the station is <=3¢ from its trailing low, other-market breadth >=10%, >=20 comparable others and market median >=5¢ above the target, otherwise deadline; (d) buy on first actual **Fill up** alert day from the shipped engine with history warmed up, otherwise deadline. We compute the actual alert schedule WITHOUT screening on future label completeness so the policy cannot exploit future availability. Cooldown days are not treated as new alerts.

Brisbane E10, all years, 7-day maximum wait, 463,699 matched windows:

| Policy | Mean price paid | Mean regret | Within 2¢ of best | Expensive wait mistakes |
| --- | ---: | ---: | ---: | ---: |
| Buy immediately | 171.14¢ | 6.37¢ | 40.2% | 0% |
| Wait for Mon/Tue | 171.36¢ | 6.59¢ | 43.7% | 5.18% |
| Simple breadth rule | 168.84¢ | 4.08¢ | 85.2% | 11.54% |
| Existing Fill up / deadline | 168.20¢ | 3.43¢ | 86.8% | 9.69% |

Existing engine beats the simple challenger. Its average advantage over buy-now (2.95¢/L or ~$1.33 on 45 L) is historical, not a promised saving; expensive-wait tail risk is material. Short horizons reduce risk. For 2026 alone its 7-day mean regret is 3.99¢/L (E10) and 3.98¢/L (U91); expensive-wait mistakes are 15.99% and 16.28%. This is the relevant difficult baseline for a new predictor.

## 8. Pass/fail gates for Phase 2 and subsequent independent validation

1. Keep the last engine as a frozen champion. No changes to production notifications in this PR.
2. Develop predictors using walk-forward, cycle-blocked validation: training strictly before validation, matured outcomes only, 7-day purge at boundaries, no global brand/leader ranks or post-event trough features in training. Group correlated station-days within market cycles for confidence intervals; score E10 and U91 separately.
3. Test candidate features: local breadth and rate of acceleration, trailing cycle age/distribution, distance to own and regional cycle low, actual intraday time-to-follow, reversal/fading indicators and data freshness/coverage, cross-grade signals. Compare simple rules, regularised logistic/discrete-time hazard models, then calibrated gradient boosting. Train a separate downside/savings model; treat diesel and sparse markets separately.
4. Preregister target metrics: >=75% seven-day Fill up precision, >=95% retention of original *correct scheduled alert dates* and report distinct-rise coverage, median lead time, 3/5/7-day precision, count of alerts and missed rises. On the same 2026-style purchase windows, aim for >=20% reduction in regret vs production and >=25% relative reduction in expensive-wait mistakes (E10: <=3.19¢ mean regret and <=11.99% expensive waits; U91: <=3.19¢ and <=12.21%). Report calibration/reliability and Brier score, precision-recall, coverage/abstention, and savings/travel/discount assumptions separately. These are goals, not achieved results.
5. Historical data have now been looked at or used in aggregate; 2024 and the older archive can support chronological *retrospective* comparisons, but we cannot claim a blind test. Lock thresholds/model and evaluate on future data not seen here (e.g., next complete reporting months and approved live feed). Shadow mode before changing dashboard or push decisions. Show uncertainty and freshness; if the user cannot safely wait, recommend buying what is needed regardless of model preference.

The desired gauge should answer: **How close to the bottom? How much could I still save? How likely is a spike before I need to fill?** Do not display a confidently precise countdown until calibration and independent evaluation justify it.

## Reproduce

Python 3.11+; from repository root. Prefer a virtual environment. Downloads are about 794 MiB (raw CSVs), plus generated Parquet/NPZ. No API approval is needed. .data is already ignored by the app. Do not commit all raw data or local generated arrays.

```sh
python -m pip install -r research/phase1/requirements.txt
python -m unittest discover -s research/phase1 -p 'test_*.py'
python research/phase1/download.py
python research/phase1/prepare.py
python research/phase1/analyse.py
python research/phase1/analyse.py --age 7 --core-only
python research/phase1/deep_dive.py
npm ci
node --import tsx research/phase1/baseline.ts > .data/phase1/prepared/baseline.json
node --import tsx research/phase1/baseline.ts data/brisbane.json.gz > .data/phase1/prepared/shipped-baseline.json
```

Outputs:
- [Source manifest](results/source-manifest.json), [data audit](results/data-audit.json) — per-month provenance, checksum and quality counts.
- [Unchanged engine baseline](results/baseline.json), [shipped archive baseline](results/shipped-baseline.json) — precision, retention, horizon counts, decision quality and prefix audit.
- [E10 diagnostics](results/diagnostics-E10.json), [U91 diagnostics](results/diagnostics-U91.json) — regional and period results, breadth bands, daily timing, price regret, intraday leaders.
- Other grade diagnostics files in results (P95, P98, Diesel, PremiumDiesel, LPG, E85, Opal).
- [Deep dive](results/deep-dive.json) — cycle gaps, age bands, matched weekdays and two favourite-station case studies.
- [Quote-age sensitivity](results/quote-age-sensitivity.json) — same core study with a 7-day cap.

## Sources and limitations

Adapted from State of Queensland (Queensland Treasury), [Fuel Price Reporting 2019–2022](https://www.data.qld.gov.au/dataset/fuel-price-reporting-2019-2022), [2023](https://www.data.qld.gov.au/dataset/fuel-price-reporting), [2024](https://www.data.qld.gov.au/dataset/fuel-price-reporting-2024), [2025](https://www.data.qld.gov.au/dataset/fuel-price-reporting-2025), [2026](https://www.data.qld.gov.au/dataset/fuel-price-reporting-2026), CC BY 4.0. [Source column explanation](https://www.data.qld.gov.au/dataset/fuel-price-reporting-2026/resource/2fc7161e-cf1f-4228-a1c7-141f0df99b4c). FuelTiming processes the reported prices, aggregates, and derives measurements independent of the Queensland Government. Reported timestamp is not feed latency, daily close is not intraday availability, 30-day carry may be stale, samples are not independent, and historical results do not establish future forecast accuracy. No inference is made about which operator actually influenced another's prices.
