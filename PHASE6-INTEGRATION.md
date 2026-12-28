# Frozen Phase 6 inference — simulated phone demo

The dashboard no longer uses the Phase 8 nearest-history demo estimator or its
cheap-station proxy. It uses the original portable research model from commit
`883de59bc60b4b1038db00f3ae831e3029b8de4c` on
`research/algorithm-phase-6`. Experimental only: independent prospective
validation is pending and Queensland live API access is not yet available.

## What runs
- The Phase 2 causal feature builder (61 features), Phase 4 adaptive features (8),
  Phase 5 station features (19) and horizon are evaluated in their original
  order and precision. The original `short_shadow.inference` runs the exact
  frozen HGB short-cost model, calibrated rise/save heads (including the
  dedicated 24-hour rise head), and monotone event postprocessing. No model is
  retrained on synthetic inputs. Frozen Phase 4 logistic weights and policy are
  used for the continuation and non-cheap fallback, as in the research.
- The exact Phase 5 cheap cohort requires >=60 comparable days within the
  trailing 180 and >=60% of quotes within 2¢/L of the lowest of the 12 nearest
  other stations, with >=5 reporting peers. No station is forced into this
  cohort just because it is a favourite. Phase 6's risk-penalised wait-one-then-
  teacher cost is compared with its original 1¢/L threshold; the Phase 7
  personal-soft-zero rule tightens that to zero if a regular refill routine is
  due within one day. The risk radar is separate from the purchase rule.
- Synthetic price observations are the existing simulator's unchanged pump
  prices, with a 365-day deterministic prehistory (only for feature warm-up).
  Model scope is the existing Brisbane geographic bounding box: 236 catalogue
  sites, 183 E10 sellers and 219 U91 sellers. This is the simulated market
  universe, not necessarily the same active cohort as the historical archive.
  Fixed fictional calendar: day 79 = 24 Dec 2026; weekday/month features use
  this calendar, not the date the demo is opened. Simulated offered grades
  report once daily at 18:00 AEST (zero price/stockout if unavailable); quote
  age is zero at a daily close. Only adjacent observed close changes become
  synthetic up/down events. Real intraday events are not available. Twelve
  nearest neighbours use original coordinate geometry. Data and calendar are
  assumptions, not evidence about real station behaviour.
- Inference is precomputed for the existing repeating 33-day hosted simulation
  (days 79–111), because synthetic inputs are deterministic and the Worker
  does not have Python. The original model and source code are committed, and
  the generated data contains exactly the float32 inference outputs, not a
  substitute model or hand-authored estimates. Worker returns only the selected
  station's current forecast, never future demo prices/forecasts. A quote/grade/
  day mismatch, insufficient market coverage, missing or stale input, or an
  unsupported grade/region returns no model advice. SQLite demo requests
  outside days 79–111 also abstain. No model output is used on a real QLD board.
- The original 7-day Fill up/Watch prediction log is unchanged. The hosted Phase 10 push alerts use the updated Phase 9 timing policy and frozen Phase 6/Phase 4 forecasts (see [Phase 10](PHASE10.md)).
  Dashboard exposes model-only test probabilities in the **Today or later?**
  card. The probabilities estimate occurrence within the horizon of >=10¢/L
  hike or >=3¢/L saving, not confidence or promised savings. Dollar amounts
  multiply these unchanged thresholds by the typical fill size in Settings,
  before discounts; Phase 9 corrects the decision clock without changing frozen model weights or thresholds. See [Phase 9 reliability](research/phase9/README.md).
  Confirm safe range before requesting a personal WAIT recommendation.
  One demo day advances every five minutes, so a simulated waiting session
  moves to the Phase 4 rule on the next simulated day and cannot pass its
  waiting deadline. Restarting the replay invalidates the prior timing check.

## Reproduce and validate
Use Python dependencies pinned in `research/phase2/requirements.txt`.
The copied research modules are the exact inference dependencies; full
training, freeze and real-archive scoring are on the pinned research branch,
not runnable as full research experiments from this limited app checkout.

```sh
node --import tsx scripts/phase6-demo-panel.ts | python scripts/build-phase6-demo.py
npm run check
npm test
npm run build
node hosted/verify.mjs
```

Model SHA-256: `40b7ee2737e1e98c2ecf2d2bac530b151ad9891af3ec4d73dcd8f8587cb3f466`.
Phase 4 SHA-256: `75d3d1b3c03148aee6775c6a03db81eb91ab4e173fc1f573d5cddbd10b3270bd`.

Frozen artifact export recorded zero maximum error vs fitted sklearn model for
cost, rise, rise1 and save. Generation checks exact feature/cohort/prediction
prefix parity after truncation at days 79 and 95, and current pump-price
consistency throughout the replay. 5,967 E10 plus 7,139 U91 forecasts; 486 E10
and 530 U91 station-days qualify for the consistently-cheap cohort. Stockout
rows omitted. Build verifies the model hashes, scope, replay dimensions and
every generated current quote. Original history/alerts tests remain intact.
These counts are coverage checks, NOT real-world accuracy estimates.

Once the approved live API arrives, build an as-of daily/intraday snapshot
pipeline, compare feature tensors against the frozen research pipeline, handle
missing reports, run shadow predictions and compare prospective actual outcomes
before promoting live recommendations.
