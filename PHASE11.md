# Phase 11 — personalised fuel intelligence

## Test on a phone
1. Dashboard → My Fuel Card → **View history** → **Try sample performance**.
   Sample receipts are fictional and use the selected station's simulated daily
   closes. They are saved separately on this device. Exit sample mode to access
   the real card; reopening the sample keeps its prior history. Reset sample
   regenerates fictional receipts for the currently selected station.
2. Tap the score or View history; compare **This month** and **All time**.
   Monthly stamps reset on the Brisbane calendar; lifetime receipts and their
   comparisons remain. A positive comparison is simulated savings, a negative
   comparison is extra spend. Sample values are not actual savings.
3. Add a stamp. Full tank still works without volume; optionally add receipt
   litres, or use Enter litres. A simulated sample can prefill the replay price.
   Real visits never prefill simulated prices; enter the receipt's paid price.
4. Edit an old receipt with its pencil button. A recorded spend requires both
   paid cents/litre and litres. Timing uses the original comparable pump quote,
   not a discounted paid price. No missing amounts are estimated.
5. With at least five visits, the app learns refill cadence using the existing
   Phase 8 policy. With at least three measured fills, it learns typical
   purchased litres (median of up to eight most recent measured fills).
   In the real card explicitly choose **Use X L for future estimates** to update
   the existing usual-fill setting. Sample outlook uses the sample learned
   volume without changing the actual setting. Cadence is never a tank gauge,
   and Phase 6/9 purchase logic and Phase 10 background monitoring are unchanged.

## Definitions and limitations
Timing score is the percentage of scored sample fills within 2 cents/litre
of the minimum of seven consecutive observed simulated station/grade closes,
ending on and including the purchase close. No future-day oracle. A complete
matching seven-close window and comparable undiscounted pump quote are needed.
It measures recent price competitiveness, not proximity to an unobserved
future minimum. New sample stamps capture evidence only when the board still
matches the close shown in the logger. A changed/stale close earns no score.

Simulated timing comparison in AUD = (seven-close mean pump price minus fill
pump price) times recorded volume, with conversion from cents to dollars.
Sum signed comparisons, rounded to cents per fill, including higher-cost
purchases. Never equate discount savings with timing savings or use default
fill size for receipt totals. Missing evidence/volume is excluded, with counts
visible in the performance view. Actual recorded spend = paid cents/L ×
recorded litres, rounded to cents per receipt. It may differ by receipt
rounding. No score or price savings for genuine records until verified matching
live price history is integrated. Data is browser-local, not synced between
devices. Sample storage is isolated from personal storage and push consent.
