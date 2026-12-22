# FuelTiming

**Should I fill up at my usual servo or wait?** FuelTiming replays the Brisbane petrol cycle and shows how often a warning would have worked at a particular station.

Phase 1 uses **historical daily closing prices** across 228 stations in a Brisbane sample, from 1 January 2025 to 30 November 2026. Choose E10 or U91. The app includes the archive, so no API key, database or account is needed. There are no live quotes or notifications.

![FuelTiming dashboard showing the latest archived E10 price, a comparison with Brisbane and a 45 L fill at Freedom Fuels Mt Gravatt](docs/overview.jpg)

[Mobile example](docs/mobile.jpg) · [Backtest screen](docs/backtest.jpg) · [Data coverage](DATA.md) · [Forecast rules](MODEL.md) · [Wallet assumptions](OFFERS.md)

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
4. Return to **Latest** and open **Backtest**. At this station, just **6 of 17** scored E10 alerts preceded a rise of at least 10¢/L within three days. Select an alert to inspect the evidence available that evening, including examples that failed.

## Explore your own scenario

- Search by station, suburb or postcode. Save favourites, filter by radius and compare prices. Distances are straight-line distances from the selected station. No travel costs are included.
- Select **My car** to save vehicles, tank sizes, fill amounts and preferred grades. The selected date, offers, favourites and vehicles stay in browser storage.
- Compare a station with the Brisbane sample median for up to a year. Hover or touch the chart to inspect a day. With a keyboard, focus the plot, use the arrow keys and press Enter to replay.
- Check which sites historically moved early, how often this station followed and how frequently similar days preceded a rise. These are descriptive observations. Neighbouring days can belong to the same price cycle.
- Use **Wallet** to test seven offers and a simulated 7-Eleven Fuel Lock. These affect the fill calculator and station ranking. They never redeem offers, link memberships or change the historical pump-price backtest.

## How useful were the warnings?

The table pools completed alerts and price rises across the sample. Precision is the share of alerts followed by a rise of at least 10¢/L within the next three closes. Recall is the share of qualifying rises caught. The simple rule watches for a regional rise while the selected site is still near its low. FuelTiming adds the station's historical response and the spread of the rise.

| Grade | Rule | Hits / alerts | Precision | Recall |
| --- | --- | ---: | ---: | ---: |
| E10 | FuelTiming | 1,251 / 3,472 | 36.0% | 32.7% |
| E10 | Simple | 1,789 / 6,620 | 27.0% | 46.8% |
| U91 | FuelTiming | 1,490 / 4,265 | 34.9% | 32.6% |
| U91 | Simple | 2,120 / 8,039 | 26.4% | 46.4% |

FuelTiming sent fewer false alerts in the replay and missed more rises. Most alerts still missed the target. This is an experimental historical evaluation. It cannot establish live performance or capture price moves within a day. Estimated savings compare buying at the alert close with waiting three days, including false alerts. Actual purchases are unavailable.

## Verify and reproduce

```sh
npm run check
npm test
npm run backtest
npm run backtest -- --station 61401545 --grade E10 --from 2026-01-01
python3 -m unittest discover -s tests -p 'test_import.py'
```

The optional browser test checks the app at three viewport sizes. With the app running, use a Python virtual environment with Playwright installed, run `python -m playwright install chromium`, then run `python tests/smoke.py http://localhost:3000`. To use an existing Chromium binary, set `CHROMIUM_PATH`.

The Next.js app and command-line evaluator use the same TypeScript engine. The browser loads a static JSON route generated from `data/brisbane.json.gz`. Python 3.10+ is only needed for the importer and Python tests. See [DATA.md](DATA.md) to regenerate the archive from the 23 monthly CSVs and [MODEL.md](MODEL.md) for thresholds, missing data, alert cooldowns and scoring.

## Data credit

Adapted from the State of Queensland (Queensland Treasury), [Fuel price reporting 2025](https://www.data.qld.gov.au/dataset/fuel-price-reporting-2025) and [2026](https://www.data.qld.gov.au/dataset/fuel-price-reporting-2026), under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). FuelTiming filters the sites and grades, converts timestamps to Brisbane time, and aggregates price changes into daily closes. Prices may carry forward for up to 30 days. The recommendations are independent of the Queensland Government.
