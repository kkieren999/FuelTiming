# FuelTiming

**Should I fill up at my usual servo or wait?** FuelTiming replays the Brisbane petrol cycle. It separates **Fill up** alerts from **Watch** alerts and shows how often the price at your station rose by at least 10¢/L within a week.

Phase 1 uses **historical daily closing prices** across 228 stations in a Brisbane sample, from 1 January 2025 to 30 November 2026. Choose E10 or U91. The app includes the archive, so no API key, database or account is needed. There are no live quotes or notifications.

![FuelTiming dashboard showing the latest archived E10 price, a comparison with Brisbane and a 45 L fill at Freedom Fuels Mt Gravatt](docs/overview.jpg)

[Fill up example](docs/mobile.jpg) · [Watch example](docs/watch.jpg) · [Backtest screen](docs/backtest.jpg) · [Data coverage](DATA.md) · [Forecast rules](MODEL.md) · [Wallet assumptions](OFFERS.md)

## Run locally

Use Node.js 22.13 or newer and npm. From the repository root, run

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). For a production build, run `npm run build` followed by `npm start`.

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

The optional browser test checks the app at three viewport sizes. With the app running, use a Python virtual environment with Playwright installed, run `python -m playwright install chromium`, then run `python tests/smoke.py http://localhost:3000`. To use an existing Chromium binary, set `CHROMIUM_PATH`.

The Next.js app and command-line evaluator use the same TypeScript engine. The browser loads a static JSON route generated from `data/brisbane.json.gz`. Python 3.10+ is only needed for the importer and Python tests. See [DATA.md](DATA.md) to regenerate the archive from the 23 monthly CSVs and [MODEL.md](MODEL.md) for thresholds, missing data, alert cooldowns and scoring.

## Data credit

Adapted from the State of Queensland (Queensland Treasury), [Fuel price reporting 2025](https://www.data.qld.gov.au/dataset/fuel-price-reporting-2025) and [2026](https://www.data.qld.gov.au/dataset/fuel-price-reporting-2026), under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). FuelTiming filters the sites and grades, converts timestamps to Brisbane time, and aggregates price changes into daily closes. Prices may carry forward for up to 30 days. The recommendations are independent of the Queensland Government.
