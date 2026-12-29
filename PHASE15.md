# Phase 15 — Intelligent vehicle profile

Device-local, no Queensland API or PlateAPI key required. The private dashboard continues to show clearly simulated prices; real fuel-up receipts must contain actual user-entered amounts. Phase 14 remains a shadow challenger and the deployed pricing/push model is unchanged.

## User experience

- Settings → **My vehicles**: add or edit a vehicle by name, fuel grade and usual purchase volume. Registration, state, manual make/model/year, tank capacity and manual fuel consumption are optional. Existing registration lookup remains strictly explicit and only available if configured. No other API is contacted to infer vehicle specifications.
- Add several vehicles, choose the active vehicle from Settings or the compact fuel card selector, and archive/restore a vehicle without deleting or assigning its history to another vehicle. Each has an independent fuel grade, usual purchase volume, visits, recorded spending and routine. Favourite station, discounts and market-alert choices are still shared device preferences.
- Dashboard → fuel-up plus stamp: optional odometer reading in whole kilometres alongside actual paid cents/L, exact purchase litres and full/partial indicator. Full tank means filled to full, not the number of litres purchased; exact volume never defaults to tank capacity. Real receipts are not populated with simulated pump prices. Receipt edits can correct litres, price, odometer and full/partial status.
- Settings and fuel card history show configured capacity, learned typical purchase size, refill interval, measured full-to-full consumption, optional indicative distance from a full tank, and recorded weekly/monthly cost. See the sample fuel card to try the 100% fictional illustrated receipts and odometer readings; they are never mixed with real visits.

## Learning policy

- Consumption is volume-weighted over up to the last six valid, complete full-to-full intervals: total litres purchased after the anchor full fill through and including the closing full fill, divided by odometer difference, multiplied by 100. Require at least two intervals before learned consumption appears. Both anchors need odometer readings; any partial fill within the interval must have exact litres, known tank status and no contradictory odometer. Missing full anchor, missing litres, impossible odometer, incompatible fuel systems, purchase over configured tank capacity plus 1 L, implausible consumption or distance under 50 km excludes that interval. No estimate if the data is insufficient and no optional manual estimate was entered.
- Petrol grades may mix in a petrol tank; diesel and LPG are kept separate from petrol. Only complete intervals matching the selected vehicle's fuel family are used. Unlogged refuels, inaccurate receipts and incomplete visit records can still bias the estimate; the app cannot independently detect them.
- A manually entered consumption rate is shown as manual until enough measured intervals exist. A full-tank distance is indicative capacity ÷ rate × 100, not fuel remaining, an instruction to drive that far, or permission to wait. The timing algorithm still requires the user's explicit safe waiting limit and can only shorten it; consumption, tank size, estimated distance and spending do not change the forecast verdict.
- Typical purchase uses the existing median of up to eight measured visits, at least three. Refill routine uses the existing recent visit interval estimator, at least five visits. The user may explicitly use the learned purchase volume instead of their configured estimates; this does not invent a receipt volume.
- Costs are recorded, not inferred: cents per litre after discounts × recorded litres. Weekly average uses a rolling 28 days ÷ 4, monthly average uses the last three complete Brisbane calendar months ÷ 3. A known prior visit at or before the window start and at least one priced receipt are required to display an average. Partial receipt counts are shown. Totals may understate actual spending if visits or amounts are unrecorded. Current calendar-month spend is also shown. No synthetic price-savings estimate is labelled as real savings.

## Preservation and privacy

The new garage uses `fueltiming.garage.v1`. The prior optional `fueltiming.vehicle-profile.v1` and global grade/volume preferences initialize the legacy `my-car` vehicle without rewriting its original identifier or deleting original profile storage. The existing `fueltiming.fuel-card.v1` remains the canonical local receipt store with distinct validated vehicle IDs; loading, editing, deleting and clearing only target the active vehicle, preserving other and archived vehicle history. The sample store remains separate. At most 30 vehicles may be created. Data and registration remain on this device; no cloud synchronisation or cross-device backup yet. Device storage may be cleared by the browser; Phase 16 addresses persistence/backup. Concurrent edits of the same vehicle from separate browser tabs are not guaranteed conflict-free.

Changing vehicles reselects the saved grade and estimated fill volume, ends the in-memory range check, and the existing opted-in background personal plan is invalidated on the next successful status request. The push server retains its existing anonymous vehicle alias and only receives opted-in confirmed limit + matched recent refill timestamps/session metadata, not garage IDs, registration, names, litres, odometer or receipts. Existing market subscriptions remain for their originally selected station/fuel; switch them explicitly via the bell. No background schedule changes.

## Verification

```sh
npm run check
npm test
npm run build
node hosted/verify.mjs
```

Focused tests cover legacy migration, optional registration, vehicle separation and archive/restore, duplicate/invalid inputs, same-time cross-vehicle receipts, deleting one vehicle's receipts without harming another, complete/incomplete full-to-full consumption with intermediate partials, distance and fuel-family validation, price and odometer edits, time-window cost coverage, range invalidation and anonymous push payload. Existing synthetic replay, alert and model validation tests are retained.
