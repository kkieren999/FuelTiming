# Phase 8 — Personalised timing & My Fuel Card (phone test)

Open the owner-only [FuelTiming phone demo](https://fueltiming-brisbane.racingelm2048.chatgpt.site/prices?tab=dashboard). The existing five tabs, favourites, prices, maps, discounts and seven-day push alerts remain unchanged. The Dashboard has a personal timing hero and My Fuel Card.

## Testing
- Choose a Brisbane E10 or U91 station and **Set waiting limit**. Confirm 0–5 days based on your actual gauge and planned driving. Zero days always means fill before the safe deadline, even if a cheaper price is predicted. Check the existing **Original 7-day alert** separately.
- **Try sample routine** loads six explicitly fictional weekly visits. The sample card shows a score only for complete, comparable previously observed simulated price windows. Add/delete a sample stamp to see cadence change; exit sample mode to get back to your actual card. Sample visits are never saved with actual fills.
- The dashed **+** circle in My Fuel Card records a real visit (today or a past date). Actual price paid, litres, station association and full/partial fill are optional. Fuel type is the dashboard's selected fuel. After five recorded visits the median of up to eight recent intervals and 20th–80th percentile interval bounds inform routine/regularity. One stamp appears for each visit in the current Brisbane calendar month, followed by a single + circle. At the start of a new month the displayed stamps reset to one + circle; prior visits remain in month-grouped View history and the personalised model continues to use full saved history with its existing recent-cadence rule. Backdated visits appear in their actual calendar month. View or remove individual visits, or explicitly clear your local history.
- Actual visits persist only in the browser's local storage (including after a reload on the same origin); no server, tracking, account sync, external Wallet pass, or receipt collection. Sample mode and waiting confirmations are session-only. Logging, deleting or replacing history invalidates the confirmation. Remember that an installed home-screen app and ordinary browser can have separate storage.
- The actual card's timing score is deliberately unscored until matched, verified real pump price windows are available. It never compares real paid prices with generated pump prices. Optional paid price is user-entered, not copied from the demo.

## Algorithm wiring and limits

`lib/fuel-card.ts` and `lib/personal-timing.ts` port the Phase 6/7 research scorecard and personal decision engine into the app. The best development-selected personal research challenger (`personal_soft_zero`) is used for phone testing, not automatically promoted as the best price model. The Phase 7 overall development winner was Phase 4, and a uniform cautious policy beat the personalised challenger in the 2026 simulation.

**Updated: frozen Phase 6 model on simulated data.** See [Phase 6 integration](PHASE6-INTEGRATION.md) for the exact model, causal simulation warm-up, local cohort, validation and coverage. The temporary previous-close estimator and cheap-station proxy have been removed. Simulated historical and intraday reporting assumptions differ from the actual Queensland feed; no live-model promotion or real-world accuracy claim is made.

On complete demo-supported data, the ported Phase 7 decision rule uses the user-confirmed range, a regular recent stamp cadence, and the frozen Phase 6 horizon inputs. A regular routine close to its next predicted visit tightens the wait threshold; it does not establish remaining range. No WAIT without a current valid confirmation; a waiting session has an absolute deadline and a later confirmation cannot extend it. The user can explicitly clear a timing check when plans change; any WAIT is at most one **daily horizon**, then confirm actual range again. The UI explains that simulated time is accelerated and the user must not rely on test prices to delay filling. No push behavior changes.

## Checks

```sh
npm run check
npm test
npm run build
node hosted/verify.mjs
```

The test suite includes the previous Phase 6/7 scorecard and policy parity fixtures, demo adapter checks, and existing prices/maps/alerts tests. Real-world validation needs the live feed, correctly implemented as-of features, and opt-in actual visits; this integration does not replace the research freezes or alter them.

## Cycle Dial dashboard

The phone dashboard shows the selected station/grade's current simulated
price, applying the best eligible enabled offer or lock from the same quote
logic used by the stations list. A discreet label identifies the discount.
The dial still locates the **undiscounted pump price** within its observed
trailing 60-day pump-price range; forecast probabilities and threshold
amounts likewise remain based on undiscounted prices. It uses only daily closes through the current quote, ignores
stock-outs, requires at least 30 calendar days and 80% valid closes, and
abstains for mismatched or thin history. When the range is flat, there is no
needle. The bottom/top 20% of the observed price span is labelled near
bottom/peak (or near recent low/high when the cycle model is out of scope).
This is a descriptive gauge, never a forecast of the absolute bottom.

The **Today or later?** card combines the former range verdict and Price
Outlook into one decision card. A discreet "When do you need fuel?" control
opens the existing safe waiting confirmation dialog; the personalised
recommendation uses the same frozen Phase 6/7 policy and Phase 4 fallback
as before. Until the user confirms, there is no recommendation to wait.
It shows the actual
matched frozen probabilities of a rise >=10¢/L and saving >=3¢/L over the
effective decision horizon (1–5 days). The dollar amounts are those thresholds
multiplied by the saved typical fill size in Settings (e.g. 45 L gives $1.35+
savings and $4.50+ extra cost), before discounts; not expected costs,
conditional averages or guaranteed savings. Both events may occur in the same
period. Before a positive waiting limit is confirmed, the next 24 hours is
informational only. It abstains from displaying probabilities on missing,
stale or mismatched forecasts, retaining the relevant availability message and
safe waiting control where applicable. No weights, thresholds, push alerts, station
selection, discounts or scorecard data are changed. The dashboard has only three primary cards: My Fuel Card, Cycle Dial and Today
or later?. Last fuel-up and routine details and the sample toggle are in fuel-up
history. The original 7-day alert, price history, state median and prediction
log are available in Cycle; fill estimate and discounted alternatives are in
Wallet; typical fill size and replay/data information remain in Settings.
Cards are compact with natural scrolling for small screens, large text, long
station names, or expanded content. The dashboard toolbar contains one compact station-brand and fuel-type control. It opens a centred modal for the favourite station and any of the nine fuel types, with Queensland station search and a map shortcut. Apply both changes together with Done; closing the modal leaves preferences as they were. Fuel-only changes keep the saved favourite and the active station (including notification links); only an explicitly selected station is saved as the new favourite. The station name appears underneath its displayed price in Cycle Dial. Other tabs retain their selectors.

## One-tap fuel-up entry and vehicle profile

A new fuel-up is dated at submission using the real timestamp (Brisbane
calendar grouping remains unchanged). The selected station and grade are
captured at opening; choosing another station clears the suggested price and
association. Full tank is a one-tap tile and does not invent litres. The
partial-fill tile requires the actual litres. A fresh, matching Queensland
API pump quote can prefill the editable price and is kept separately from
the amount actually paid. While the hosted board is simulated, the real
fuel card only displays the demo quote as a labelled reference and leaves the
paid-price input empty; explicit Sample Fuel Card mode can prefill simulated
prices without saving them to actual history.

Settings > My vehicle accepts plate and state/territory, stores the confirmed
profile on the device, and offers the appropriate official registration check
for manual verification. Optional automatic lookup is wired to PlateAPI's
documented lookup endpoint (https://plateapi.com.au/docs/), through the
server-only PLATEAPI_KEY secret and explicit Find vehicle tap. No key is
included or purchased. Without one the service makes no external request.
Responses omit VIN, ownership and other unrelated metadata, reject sandbox
results, and require the user to review details before saving. Review the
provider's plan, terms and privacy obligations before enabling it or making
the site public; shared API proxy/resale is not covered by the free plan.
The registration profile does not change the existing fuel history or model,
and never infers actual fuel remaining from vehicle specifications.
