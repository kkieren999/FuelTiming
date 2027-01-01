# Provisional live timing estimates

The frozen Phase 6 tape is a simulated replay only. The public Pages app now runs a separate, auditable historical analogue model using the live snapshot and the existing real Brisbane daily-close archive (2025-01-01 through 2026-11-30). The archive's December-to-January gap stays unknown. It never predicts by looking up a simulated day.

## Method
- E10 and U91, matched station IDs inside the original Brisbane study rectangle, sufficient current comparable site coverage and complete historical five-close outcomes.
- Current reported pump quote, historical peers' lower quartile, median and 90th percentile, relative station price and spread determine comparable historical conditions; coordinates and report age are checked. Use the most recent 365 calendar days of available historical examples, at most 48 matches and no more than 3 days per week.
- Blend historical analogue event frequencies (40%) with that station's broader recent historical frequencies (60%). Smooth event counts with two pseudocounts. Estimated events: any of the next 1–5 daily closes at least 3¢/L lower or at least 10¢/L higher. Both events may occur. The expected end-of-window change is used only in the conservative price rule. Watch when evidence is mixed; a wait verdict requires low rise risk, substantial chance of savings and a negative estimated end change.
- Personal waiting limits are user-confirmed, never inferred from vehicle usage; the review expires at the price feed freshness deadline. The forecast disappears for stale/missing prices, mismatched station/grade, weak similar-day coverage or an archive more than 90 days old.
- Live daily station closes extend the Cycle chart; the model currently recomputes against incoming live prices but does not automatically retrain on live outcomes. Revalidate and refresh the archive before the 90-day age limit. No live push alerts or independent live performance claim.

## Exploratory historical check
Weekly 2026 origins, station-specific rolling previous-year training, complete future five-day windows; no future outcomes enter training. Daily-close archive only, not independently held-out model selection or live/intraday validation. Probability scoring uses mean Brier error over rise/saving events, horizons 1–5, on matched forecasts (lower is better).

| Grade | Eligible / matched origins | Historical analogue blend | Same-station baseline |
|---|---:|---:|---:|
| E10 | 8,154 / 7,362 | 0.124586 | 0.126673 |
| U91 | 9,872 / 8,855 | 0.123942 | 0.125401 |

Among the selected historical wait verdicts, 10¢ rises still occurred (E10 ~7.8%, U91 ~7.7%); the observed chance of a 3¢ fall was only about 38%. The comparison is exploratory, overlapping periods and stations are correlated, and estimates are not promises or validated live probabilities. Treat provisional outputs as decision support, not instructions to delay refuelling.

Reproduce: `node research/live-analogue/backtest.mjs` (Node 24, existing packaged archive). No credentials or live quotes are bundled.
