# Algorithm Phase 7 — Personalised Fuel Timing & My Fuel Card

**Research only · 24 December 2026.** Built on Phase 6, not a change to the
production algorithm, live site, price feed or alert schedule.

[Interactive offline preview](preview.html) · [Readable backtest](results/summary.json) ·
[All results, gzip JSON](results/full-backtest.json.gz) · [Locked selections](results/selected-policy.json)

On GitHub, download preview.html and open the downloaded file in a browser.
GitHub's file viewer shows source; the file is a self-contained interactive
preview, not a GitHub Pages deployment. Select a historical price example,
a synthetic driver routine and simulated safe waiting deadline. Tap
**I've filled up** or remove a stamp; the prediction and scorecard update
and the previous range confirmation is invalidated. The quote/model values
are actual out-of-fold historical Liberty Annerley daily-close examples;
visits and timing decisions in the demo are fictional. No personal data are
saved or sent. All prices are historical, not current advice.

## Decision

**Build and test the scorecard as an independent personal-intelligence layer.**
Do not yet promote a personalized price-buying policy. A scorecard is useful
for learning refill habits; evidence of additional price savings over a
non-personalized, cautious Phase 6 threshold is weak. The 2023 overall
development winner is Phase 4. The strongest development-selected *personal*
candidate is personal_soft_zero, which is the preview's experimental policy.
A uniformly more cautious Phase 6 control beats it in 2026. Preserve the
results rather than selecting candidates retrospectively.

## Method

Use the same Phase 6 historical data (95 official archive CSVs, 5,977,255
reports, Jan 2019–Nov 2026, 230 Brisbane stations, E10/U91). Rebuild exact
Phase 4 and Phase 6 daily-close out-of-fold policies (2023 dev and 2024,
2025, 2026 test) and assert exact Phase 6 outcomes against its archived
results. No use of the Phase 6 future freeze to score old dates. The same
causal 1–5 day cost model is trained before each historical period.

Synthetic driver simulation only: 100 synthetic users × seven behavior
profiles × two grades for each of four periods = 5,600 separate synthetic
user-periods. Assign a station with pre-period known/stable local quote
availability, independently of later prices. Generate actual habitual visit
intervals, with 210 days warmup, then a shopping arrival up to five days
before a simulated preferred refill date. Each driver supplies a 0–5 day
conservative simulated safe limit, which may differ from the routine date.
The policies receive only previous recorded stamps, current quote,
price forecasts and confirmed limit; they do not receive the eventual
preferred date or future prices. Some visits are unlogged (70% logging in
missing-stamp profile; 97% elsewhere). Top-ups represent genuine visits,
not necessarily full tanks. Complete 7-day historical windows and dynamically
locally cheap arrivals (exact Phase 5 definition) are required: 125,645
eligible paired opportunities out of 272,517 generated arrivals across all
four periods. A synthetic person can have multiple episodes and many share
the same market price paths. Not independent purchases/people.

The paired primary simulation is **open loop**: exogenous habitual visits
are recorded even when a simulated policy would buy earlier/later. This keeps
the purchase decisions comparable but does not model policy-induced changes
in fill frequency, fuel consumption, actual tank levels or cost per year.
No inference of tank safety from stamp data. The preferred refill date is
a simulated convenience preference, not the safe deadline or real
running-out-of-fuel prediction. The user must confirm actual range based on
their vehicle and planned driving.

Score all policies against the same observed minimum over the **original
confirmed** safe horizon, rather than rewarding a shorter buying window.
Price regret = paid minus lowest actual price (c/L); costly wait = paid
>=10c/L above arrival quote. Report paid c/L, within-2c success, wait days,
preferred-date misses (buying after the hypothetical preferred date), and
deadline violations. Balanced objective = equal grade/profile means of
regret + 20 * costly-wait rate + 2 * preferred-date miss rate. Penalties
are decision weights, not actual money. Price-only sensitivity drops the
last term. 11 predeclared policies are evaluated (buy immediately; Phase4;
Phase6; Phase6 hard routine clamp; two uniform cautious controls; five
personalized soft/hard variants). Choose overall winner and best personal
candidate on 2023 dev only; carry unchanged into evaluation. Post-hoc
cold-start stress omits all pre-period stamps on identical 2026 episodes.

## Can the card predict when a driver usually needs fuel?

2026: 30,690 eligible opportunities across 1,029 of 1,400 simulated
users; 100% scorecard estimate coverage due to the 210-day warmup, 73.1%
with a regular routine. Median of the last 4–8 logged visit intervals vs
a fixed 7-day interval from the same most recent logged stamp.

| Synthetic refill pattern | 2026 scored episodes | Fixed weekly MAE (days) | Scorecard MAE (days) |
|---|---:|---:|---:|
| Frequent | 7,225 | 2.98 | **0.68** |
| Weekly | 3,976 | 0.92 | **0.85** |
| Fortnightly | 2,050 | 7.37 | **1.56** |
| Irregular | 2,775 | 4.43 | **3.98** |
| Partial top-ups | 5,176 | 2.33 | 2.48 |
| Changed routine | 5,605 | 2.33 | **1.42** |
| Missing stamps | 3,883 | 3.44 | 3.68 |
| All | 30,690 | 2.97 | **1.88** |

36.8% reduction in simulated arrival-time next-visit MAE (1.09 days).
Regular-only MAE 1.45 vs 2.94 days. Empirical q20–q80 interval covers only
59.5% of actual synthetic next visits; not a calibrated guarantee.
Skipped logs and partial fills are important failure modes. No real-user
predictive accuracy is established. Cold-start same 2026 episodes: 87.9%
estimated, 65.6% regular, insufficient history falls back to Phase 6; all
estimated MAE 1.83 vs 2.88 days. These assumptions are deliberately
challenging but no claim they represent actual Brisbane drivers.

## Policy selection

Lower balanced objective is better. Price-only and convenience sensitivity,
profiles, grade, deadlines, paired results and all 11 strategies are
included in the machine-readable results.

| Strategy | 2023 dev | 2024 | 2025 | 2026 |
|---|---:|---:|---:|---:|
| Buy now | 2.8289 | 2.9880 | 2.4874 | 2.1173 |
| Phase 4 | **1.2254** | 1.2067 | 1.2154 | 2.5539 |
| Phase 6 | 1.2373 | 1.0928 | 1.0974 | 2.1068 |
| Phase 6 hard routine cap | 1.6820 | 1.6465 | 1.4627 | 1.9230 |
| Phase 7 soft personal | 1.2365 | 1.0823 | 1.0851 | 2.0640 |
| Uniform lower threshold | 1.2606 | 1.0635 | 1.0674 | **1.8825** |

The personal rule uses a stricter wait threshold (0 vs 1) only when a
regular logged routine predicts the preferred next refill is <=1 day
away. It does not force a purchase simply because a routine is near.
In 2026, soft personal objective is 2.0% lower than Phase 6, but the simple
uniform cautious control is 10.6% lower and beats the personal challenger.
Price-only balanced objective: Phase 6 1.3890, personal 1.3729, uniform
1.2551. The price-only objective worsens for personal vs Phase 6 in
2024 and 2025. This is not sufficient evidence to promote personal rules.

### 2026 all eligible episodes, both grades (unweighted episode rates)

| Strategy | Mean regret c/L | Costly wait | Within 2c of best | Missed preferred date | Beyond confirmed limit |
|---|---:|---:|---:|---:|---:|
| Phase 6 | .8676 | 2.574% | 89.61% | 35.96% | 0 |
| Phase 7 soft personal | .8614 | 2.509% | 89.67% | 34.55% | 0 |
| Uniform lower threshold | .8188 | 2.124% | 90.07% | 31.38% | 0 |
| Phase 6 hard routine cap | 1.3261 | 1.502% | 83.61% | 13.66% | 0 |
| Buy now | 2.0945 | 0% | 76.06% | 0% | 0 |

Personal changes 905 of 30,690 purchase dates vs Phase 6. Net 20 fewer
costly waits (790 to 770); 0.006c/L less average regret; 1.40 percentage
point fewer missed preferred dates. Eight 42-day paired market blocks:
personal-minus-Phase6 regret CI [-0.0304,+0.0163] c/L (includes zero),
costly-wait rate CI [-0.1774,-0.0061] percentage points. These are descriptive
retrospective intervals over shared simulated price paths, not independent
real-user proof.

| Confirmed maximum | Eligible | Phase 6 costly wait | Phase 7 soft personal |
|---|---:|---:|---:|
| 24h | 3,566 | .589% | .505% |
| 2d | 6,122 | 1.274% | 1.209% |
| 3d | 7,173 | 2.649% | 2.621% |
| 4d | 6,088 | 3.351% | 3.252% |
| 5d | 6,318 | 4.701% | 4.622% |
| 0d | 1,423 | 0% | 0% |

The confirmed deadline distribution differs from Phase 6's all-horizon
station-day replay, so do not compare aggregate rates directly to those
Phase 6 published tables. 24h means daily-close to daily-close.

### Liberty Annerley (separate simulated cohort)

490 synthetic users × different behaviors, 22,532 mature paired episodes.
These reuse the same single-station daily observations; they are not 22,532
real purchases. Phase 6 vs personal: costly wait 2.539% vs 2.521%;
within-2c 93.24% vs 93.28%; mean regret .5805 vs .5772 c/L; missed preferred
date 35.13% vs 33.53%. Uniform conservative control lowers risk to 2.343%.
No observed benefit from hard cap sufficient to offset price regret in
the price-only objective. No violation of simulated safe deadlines.

## Algorithm / scorecard implementation

- personalized.ts consumes validated Phase 6 horizon-specific risk-penalized
  cost values plus Phase 4 current decisions. It uses the Phase 6 stamp card
  and cadence estimator; unknown/variable history falls back, unsupported
  or stale forecasts cannot recommend WAIT.
- User must supply a current conservative 0–5 day confirmation; wrong car,
  expired/future confirmation, changed vehicle, intervening fill,
  stale quote or missing forecast cannot imply waiting.
- Current confirmation ages; no waiting beyond the original session's
  absolute deadline; daily reconfirmation required. After waiting one
  daily close, use Phase 4 remaining-horizon policy, matching the Phase 6
  cost target. Driver may choose to fill at any time.
- Timing Score = percentage of *scored* genuine visits within 2c/L of the
  verified observed minimum for the pre-existing comparable session.
  No matched outcome means unscored, no invented score. Keep discounted
  receipt price separate from pump quote; no incentive to refuel more often.
- preview.html embeds the actual TypeScript engines stripped to JS,
  historical examples generated from the exact replay and synthetic stamps.
  UI is isolated from production, no accounts or third-party Wallet passes.

## Reproduce

Run from repository root using the same Phase 2 data already prepared as
in Phases 3–6. No raw official data or simulated individual-history files
are committed.

    python research/phase7/replay.py
    python research/phase7/simulate.py
    python research/phase7/demo_data.py
    python research/phase7/package_results.py
    node research/phase7/build-preview.mjs
    python -m unittest discover -s research/phase7 -p 'test_*.py'
    node --test research/phase6/scorecard.test.ts research/phase7/personalized.test.ts research/phase7/preview.test.mjs

18 tests passed (3 Python, 15 Node); Python/TS policy parity across 396
combinations. DOM-stub interaction test verifies actual generated preview
behavior, not browser-render appearance. Research lock fingerprints code,
results and the parent Phase 6 archive.

## Next evidence gate

Collect opt-in real-user stamps, explicitly confirmed deadlines and
observed completed buying sessions; measure missing visits, median error,
forecast interval coverage, user-identified preference/urgency and price
outcomes. Evaluate prospective official prices for supported grades.
Compare the locked personalized candidate with the uniformly more cautious
rule on paired outcomes, both price-only and driver-convenience metrics.
Require no confirmed-deadline violations, improved price metrics without
degrading convenience and a demonstrable benefit over generic caution
before live promotion. Simulate a separate consumption/fuel-purchase closed
loop with known capacity/consumption assumptions to understand feedback
from buying early. Regulatory/consent and privacy review before tracking
actual user history. Do not infer fuel remaining from cadence.
