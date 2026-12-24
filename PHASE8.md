# Phase 8 — Personalised timing & My Fuel Card (phone test)

Open the owner-only [FuelTiming phone demo](https://fueltiming-brisbane.racingelm2048.chatgpt.site/prices?tab=dashboard). The existing five tabs, favourites, prices, maps, discounts and seven-day push alerts remain unchanged. The Dashboard has a personal timing hero and My Fuel Card.

## Testing
- Choose a Brisbane E10 or U91 station and **Set waiting limit**. Confirm 0–5 days based on your actual gauge and planned driving. Zero days always means fill before the safe deadline, even if a cheaper price is predicted. Check the existing **Cycle outlook** separately.
- **Try sample routine** loads six explicitly fictional weekly visits. The sample card shows a score only for complete, comparable previously observed simulated price windows. Add/delete a sample stamp to see cadence change; exit sample mode to get back to your actual card. Sample visits are never saved with actual fills.
- **I've filled up** records a real visit (today or a past date). Actual price paid, litres, station association and full/partial fill are optional. Fuel type is the dashboard's selected fuel. After five recorded visits the median of up to eight recent intervals and 20th–80th percentile interval bounds inform routine/regularity. View or remove individual visits, or clear your local history.
- Actual visits persist only in the browser's local storage (including after a reload on the same origin); no server, tracking, account sync, external Wallet pass, or receipt collection. Sample mode and waiting confirmations are session-only. Logging, deleting or replacing history invalidates the confirmation. Remember that an installed home-screen app and ordinary browser can have separate storage.
- The actual card's timing score is deliberately unscored until matched, verified real pump price windows are available. It never compares real paid prices with generated pump prices. Optional paid price is user-entered, not copied from the demo.

## Algorithm wiring and limits

`lib/fuel-card.ts` and `lib/personal-timing.ts` port the Phase 6/7 research scorecard and personal decision engine into the app. The best development-selected personal research challenger (`personal_soft_zero`) is used for phone testing, not automatically promoted as the best price model. The Phase 7 overall development winner was Phase 4, and a uniform cautious policy beat the personalised challenger in the 2026 simulation.

**Simulated-input adapter, not the frozen Phase 6 price model.** The Queensland feed is still unavailable. The exact Phase 6 88-feature price estimator does not run against the phone demo's limited simulated price history. `lib/dashboard-personal.ts` instead estimates a transparent demo-only 1–5-day wait cost using similar preceding complete simulated price sequences, all matured by the current simulated close. A simple demo previous-close rule is the continuation/fallback. This is not Phase 4's trained teacher or Phase 6's calibrated cost estimates. A persistent difference from the simulated Queensland median is a demo eligibility proxy only; it is not the Phase 5 trailing 180-day local-nearest-peer criterion. The unchanged seven-day Fill up cycle alert acts as a conservative guard. Unsupported stations/grades and missing or stale quote/history cannot produce wait advice. Do not interpret demonstration output as calibrated live advice or historical research accuracy.

On complete demo-supported data, the ported Phase 7 decision rule uses the user-confirmed range, a regular recent stamp cadence, and the demo horizon inputs. A regular routine close to its next predicted visit tightens the wait threshold; it does not establish remaining range. No WAIT without a current valid confirmation; a waiting session has an absolute deadline and a later confirmation cannot extend it. The user can explicitly clear a timing check when plans change; any WAIT is at most one **daily horizon**, then confirm actual range again. The UI explains that simulated time is accelerated and the user must not rely on test prices to delay filling. No push behavior changes.

## Checks

```sh
npm run check
npm test
npm run build
node hosted/verify.mjs
```

The test suite includes the previous Phase 6/7 scorecard and policy parity fixtures, demo adapter checks, and existing prices/maps/alerts tests. Real-world validation needs the live feed, correctly implemented as-of features, and opt-in actual visits; this integration does not replace the research freezes or alter them.
