# FuelTiming

[**Open FuelTiming on GitHub Pages**](https://kkieren999.github.io/FuelTiming/)

- **Today** gives a one-to-five-day outlook for supported Brisbane E10 and U91 stations. Open **Why this advice?** to change the forecast period and inspect the estimates. The dial compares the current pump price with recorded closes.
- **Stations** compares prices after discounts. Enter extra kilometres, fuel use and time to account for detours. Bookmarks are local to this browser. Use the bell separately to set a price rise alert for one station.
- **My Fuel** starts in semi-automatic mode. One tap logs a visit without guessing litres or spend. Switch to passive for price tracking alone or detailed to record receipts and odometer readings. Vehicle and visit history stay on this device.
- **Wallet** compares offers and any existing 7-Eleven Fuel Lock you enter. It does not purchase or redeem offers.

To check the public site with Node 24, run `npm ci`, `npm run check`, `npm test`, `node --test cloudflare-live/worker.test.mjs` and `node public-live/build.mjs`. The Pages workflow deploys `dist/public-pages` on a successful push to `main`.

## Private demo and historical replay

[**Open the private phone demo**](https://fueltiming-brisbane.racingelm2048.chatgpt.site) · [Cycle](https://fueltiming-brisbane.racingelm2048.chatgpt.site/prices?tab=cycle) · [Stations](https://fueltiming-brisbane.racingelm2048.chatgpt.site/prices?tab=stations) · [Phone testing guide](HOSTED.md)

**Should I fill up at my usual servo or wait?** Compare fuel prices across Queensland and check your usual station’s price history. The demo includes 1,825 reporting sites and nine fuel types from the [Queensland catalogue](DATA.md). Forecasts and the historical backtest remain specific to E10 and U91 in the Brisbane study area.

The private phone demo uses **simulated prices**. Sign in as the site owner. In **Stations**, the map labels the five cheapest prices in view. The fixed panel shows up to three cards. Tap a dot or label to put that station first and tap **×** to clear the selection. Drag down to hide the cards and give the map more space. Tap **Show stations** or pull the handle up to bring them back. Manage offers in **Wallet → My discounts**. The map and station cards automatically use your discounted prices. Tap the star beside a price to make that station your **Dashboard** favourite. Tap the filled star to clear it or another star to switch. **Undo** reverses the last change. Tap a card for fill costs without changing your favourite. The choice stays in this browser. Manage push alerts separately with the bell. Open **Cycle** to compare simulated pump prices with the Queensland median for that fuel. Set a Fuel Lock in **Wallet** and your usual fill size in **Settings**. The full price comparison board and historical replay are still available from Settings.

To test Phase 10 smart push notifications, open the bell and select **Turn on background alerts**. Choose **Smart test in 10 seconds** and lock your phone. For iPhone or iPad, first add the site to your Home Screen and launch it from the icon. The server evaluates the actual frozen model even when the app is closed. See [Phase 10](PHASE10.md) for opt-in expiry, the scheduled dispatcher and testing.

## Phase 9: reliable timing decisions

The personalised dashboard now anchors its daily-close forecast slots to an absolute waiting limit and requires a fresh review rather than resetting the clock on each refresh. See [Phase 9 reliability and paired backtest](research/phase9/README.md). The private demo still uses the unchanged frozen Phase 6 model and simulated prices.

## Try Phase 2C push notifications

Use Node.js 22.13 or newer. From the repository root, start the app and its price worker together.

```sh
npm ci
npm run demo
```

Open the [price board](http://localhost:3000/prices) in a browser with Web Push. The demo generates prices for historically reported fuels at 1,825 Queensland locations and needs no Queensland token. **Notifications are real and prices are simulated.** Allow notifications only on a device you want to test.

1. Choose your station and grade. Open **Alerts** with the bell and optionally tick **Also send Watch alerts**. The default is **Fill up** only.
2. Select **Turn on alerts**, allow the browser prompt and try **Send test**. Leave the demo process running. You can close the tab.
3. On the first simulated day, try **Freedom Fuels Mt Gravatt · E10** for Fill up or **BP Tingalpa · E10** for Watch. Each day lasts five minutes. Tap a notification to reopen the matching station and grade.
4. Choose **Alerts → Turn off alerts** to unsubscribe. Changing the board alone leaves your saved choice in place. **Switch alerts here** replaces it.

[Set up alerts](docs/alerts.jpg) · [Manage alerts](docs/alerts-on.jpg) · [Device support and troubleshooting](LIVE.md#demo-push-notifications)

## Watch a simulated week in about 70 seconds

Stop the regular demo with Ctrl+C and run `npm run demo:fast`. It has its own history and alert preferences. A fresh demo starts on simulated Day 80 with 79 days of generated history. Alerts in fast mode can arrive 30 seconds apart.

1. At **Freedom Fuels Mt Gravatt**, look for **Fill up** on E10 at **169.9¢/L**. Open **Prediction log** and expand the Day 80 alert.
2. Leave the tab open. One day passes every ten seconds. On Day 83, the price jumps to **202.9¢/L**. On Day 87 the full week is available, so the log marks the alert **Hit** with three days of warning.
3. Select **Brisbane sample** and filter the recent examples to **Watch**. Open an alert to read its original reason, see its outcome or visit the station.

These generated prices demonstrate how the app works. They cannot establish forecasting accuracy or guide a real purchase. Use `npm run demo` for a slower tour with five minutes per day. Each demo resumes its own saved history. See the [operator guide](LIVE.md) for a fresh start.

![Station price comparison with simulated E10 prices at Freedom Fuels Mt Gravatt](docs/prices.jpg)

[Mobile Fill up](docs/price-mobile.jpg) · [Mobile Watch](docs/simulated-watch.jpg) · [Prediction log](docs/prediction-log.jpg) · [Setup and operator guide](LIVE.md)

**After publisher approval**, configure the [web service and worker](LIVE.md#deploy-on-one-host) on a shared persistent local disk. Only the worker needs the Queensland token. The dashboard hides expired prices and signals. In Queensland mode, Brisbane forecasts are provisional until the daily close. The authenticated feed and real-world performance still need verification. Push is disabled in Queensland mode and historical replay.

## Historical replay

Choose **Historical replay** on the dashboard or run `npm run dev` with the default settings for the archive alone. This uses daily closes from 1 January 2025 to 30 November 2026. The replay and backtest stay separate from incoming prices. For a production build, run `npm run build` followed by `npm start`.

[Replay overview](docs/overview.jpg) · [Fill up example](docs/mobile.jpg) · [Watch example](docs/watch.jpg) · [Backtest screen](docs/backtest.jpg) · [Data coverage](DATA.md) · [Forecast rules](MODEL.md) · [Wallet assumptions](OFFERS.md)

## Try a real price jump

1. Start at **Freedom Fuels Mt Gravatt** with **E10**. Click **Replay**, choose **Mid-Sep 2025** and confirm 15 September.
2. The station closed at **167.9¢/L**. FuelTiming suggested filling up because 26 of 170 comparable stations had already risen by at least 10¢/L and this station was still at its recent low.
3. Advance two days. The close on 17 September was **193.9¢/L**. That 26¢ difference would have cost **$11.70 more on 45 L** before discounts.
4. Return to **Latest** and open **Backtest**. Across the full archive, **13 of 15 Fill up alerts** at this station preceded a rise of at least 10¢/L within seven days. Neither Watch alert did.
5. Inspect the two Watch alerts. On 30 January 2025 nearby prices were falling alongside the Brisbane median. On 20 May 2026 some stations were already cutting prices after a widespread rise.

## Explore your own scenario

- Search by station, suburb or postcode. Save favourites, filter by radius and compare prices. Distances are straight-line distances from the selected station. No travel costs are included.
- Select **My car** to save vehicles, tank sizes, fill amounts and preferred grades. The selected date, offers, favourites and vehicles stay in browser storage.
- Compare a station with the Brisbane sample median for up to a year. Hover or touch the chart to inspect a day. With a keyboard, focus the plot, use the arrow keys and press Enter to replay.
- Check which sites historically moved early, how often this station followed and how frequently similar days preceded a rise. These are descriptive observations. Neighbouring days can belong to the same price cycle.
- Use **Wallet** to test seven offers and a simulated 7-Eleven Fuel Lock. These affect the fill calculator and station ranking. They never redeem offers, link memberships or change the historical pump-price backtest.

## How useful were the warnings?

The **Original** column includes every scheduled alert with seven subsequent daily closes. Each alert keeps its original station and date. FuelTiming checks how the price compares with the rest of Brisbane, whether the rise is fading and what nearby stations are doing. It marks weaker signals **Watch** and keeps the rest as **Fill up**.

In **Backtest**, switch between **This station** and **Brisbane sample**. Filter by **Fill up** or **Watch** and select any alert to replay its decision.

Each cell shows hits / scored alerts and the percentage that hit. A hit requires at least one of the next seven daily closes to reach 10¢/L above the alert price.

| Grade | Original | Fill up | Watch |
| --- | ---: | ---: | ---: |
| E10 | 2,158 / 3,443 (62.68%) | 2,075 / 2,743 (75.65%) | 83 / 700 (11.86%) |
| U91 | 2,592 / 4,227 (61.32%) | 2,503 / 3,405 (73.51%) | 89 / 822 (10.83%) |

For E10, acting only on Fill up alerts would have avoided **617 of 1,285 false alerts** while keeping **96.15% of the original hits**. The trade-off was 83 correct warnings moved to Watch. Keep enough fuel for your next trip even when the app suggests watching prices.

We used both years to tune the rules. These are historical results, and live accuracy remains untested. The archive cannot show changes within a day or what drivers actually paid.

## Verify and reproduce

```sh
npm run check
npm test
npm run backtest
npm run backtest -- --station 61401545 --grade E10 --from 2026-01-01
npm run --silent backtest -- --grade E10 --station 61401545 --json --audit
npm run backtest -- --legacy
python3 -m unittest discover -s tests -p 'test_import.py'
```

With `npm run demo` running, the optional browser tests check both screens at three viewport sizes. In a Python virtual environment with Playwright installed, use the following commands. Set `CHROMIUM_PATH` to use an existing Chromium binary.

```sh
python -m playwright install chromium
python tests/prices_smoke.py http://localhost:3000
python tests/smoke.py http://localhost:3000/replay
```

Run `npm run build` then `python tests/push_smoke.py` for the isolated push workflow. It starts its own local server, uses a simulated browser subscription and passes a push event through the Chromium service worker. The Node tests exercise encrypted delivery against a mock provider. Neither test sends a notification to a real device.

The Next.js app and command-line evaluator use the same TypeScript engine. The browser loads a static JSON route generated from `data/brisbane.json.gz`. Python 3.10+ is only needed for the importer and Python tests. See [DATA.md](DATA.md) to regenerate the archive from the 23 monthly CSVs and [MODEL.md](MODEL.md) for thresholds, missing data, alert cooldowns and scoring.

## Data credit

Adapted from the State of Queensland (Queensland Treasury), [Fuel price reporting 2025](https://www.data.qld.gov.au/dataset/fuel-price-reporting-2025) and [2026](https://www.data.qld.gov.au/dataset/fuel-price-reporting-2026), under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). FuelTiming filters the sites and grades, converts timestamps to Brisbane time, and aggregates price changes into daily closes. Prices may carry forward for up to 30 days. The recommendations are independent of the Queensland Government.
