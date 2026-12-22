# Running the station price board

## Try it while waiting for access

Use Node.js 22.13 or newer and npm. From the repository root, run

```sh
npm ci
npm run demo
```

Open [the price board](http://localhost:3000/prices). Each successful five-minute sync advances one simulated day. For a result in about 70 seconds, use `npm run demo:fast`. It sets `FUELTIMING_DEMO_FAST=1` and syncs every ten seconds. Both commands start the worker and dev server without Queensland API calls or credentials. Press Ctrl+C to stop both.

A fresh demo seeds 79 synthetic days (indices 0–78). The first sync adds **Day 80** (index 79). At Freedom Fuels Mt Gravatt the E10 **Fill up** alert starts at 169.9¢/L. The price jumps on Day 83. Refresh on Day 87 to see the alert move from **Pending** to **Hit** after seven complete closes.

| `FUELTIMING_MODE` | What opens at `/` | Data source |
| --- | --- | --- |
| `off` (default) | Historical replay | Bundled [Brisbane archive](DATA.md). No worker needed. |
| `demo` | `/prices` | Generated prices and availability at 228 archived Brisbane locations |
| `qld` | `/prices` | Reported E10 and U91 prices at Queensland stations available to the subscriber |

The live [forecast](MODEL.md) uses only observations from the Queensland worker. Neither [historical replay](http://localhost:3000/replay) nor simulated prices fill gaps. Retailers have up to 30 minutes to report changes. Check the pump before buying.

## How live forecasts become results

Forecasts cover only the Brisbane sample rectangle (latitude −27.60 to −27.35, longitude 152.92 to 153.16). Allow at least seven consecutive daily prices per station and grade, plus enough comparable stations. Each successful refresh recalculates the provisional intraday forecast.

At the first successful sync after midnight Brisbane time (AEST), the worker logs the previous day's final decision. The last successful snapshot before midnight must be under 30 minutes old at midnight, with a catalogue under 24 hours old. Monitor those final polls.

Only **Fill up** and **Watch** enter the scorecard. A hit requires any of the next seven daily closes to reach at least 10¢/L above the logged price. A missing day, absent quote or stock-out makes the week **Incomplete**, even after an early rise. Pending and incomplete alerts are excluded from accuracy and hit retention.

## Before enabling Queensland data

1. Register through [Fuel Prices Queensland](https://www.fuelpricesqld.com.au/#developers). Recheck the [licence](https://www.fuelpricesqld.com.au/documents/LimitedUseLicence.pdf?v=3) and [Direct API (OUT) guide](https://www.fuelpricesqld.com.au/documents/FuelPricesQLDDirectAPI%28OUT%29v1.7.pdf) against the terms you accepted. Keep data-consumer access private. Public display requires publisher status. Obtain specific written approval before providing data or derived products to a third party for publication.
2. Create `$FUELTIMING_DIR/qld-notices.txt` as UTF-8 plain text. Include the exact notices from clauses 4.2 and 4.3 of the accepted licence, replacing `[year]` with the applicable year, plus all supplied metadata. Check the year at rollover. This text goes to browsers. Keep secrets out. A missing, unreadable or blank file blocks display even if ingestion succeeds. The app cannot verify the wording.
3. Before publishing, prohibit republication, identify the data source and keep it distinct from other data. Respect privacy and direct-marketing restrictions. Avoid implying official endorsement. Plan for usage reporting and audits, including the current ten-business-day deadline for requested usage data. The app does not collect these metrics.

## Deploy on one host

Run two supervised, long-lived processes on one machine. SQLite needs local locking and access to its WAL files. Share one private, persistent volume outside `public/`. Avoid ephemeral functions and network shares.

```sh
npm ci --include=dev
npm run check
npm test
npm run build
```

Keep `tsx` installed for the worker. Give both services the same mode and absolute path. The default path `.data/prices` is relative to the working directory. For a rehearsal use `demo`.

```dotenv
FUELTIMING_MODE=qld
FUELTIMING_DIR=/var/lib/fueltiming
```

- **Worker** — For Queensland, inject the raw `QLD_FUEL_TOKEN` through the worker's secret manager. Run `npm run prices:sync` once, then `npm run prices:worker` for continuous updates. An immediate second run can log `skipped`.
- **Web** — Run `npm start` without the token. Both Next.js and the worker read `.env.local`, so use it only for shared non-secret settings. Keep the token out of builds, `NEXT_PUBLIC_*`, logs and source control.
- **Public access** — Keep the service private through verification. Use a TLS reverse proxy, rate-limit searches and honour `private, no-store`. Block automated extraction and never expose the database, backups or raw feed.

## Verify and monitor

Run these checks locally after approval. They read the saved snapshot without triggering an upstream request.

```sh
curl --silent --show-error --include 'http://localhost:3000/api/prices?station=61401545&grade=E10&radius=5'
curl --silent --show-error --include 'http://localhost:3000/api/prices?station=61401545&grade=U91&radius=5'
```

Require HTTP 200, `state=ready` and the expected `source`. HTTP 200 with `state=off` means updates are disabled. Confirm the notices appear on the board. Spot-check stations, fuel types, prices and timestamps against authorised reports. JSON prices use tenths of a cent per litre. The upstream value `9999` means unavailable.

`reportedAt` is the station's price report time. `checkedAt` is the most recent successful poll. Both use Unix milliseconds. Check the board displays Brisbane time and `checkedAt` advances after the next cycle. Monitor `validForMs` for impending expiry.

The Queensland worker refreshes the catalogue daily and polls prices every five minutes. Browser refreshes read the local snapshot. A shared SQLite lease prevents overlapping updates, including manual syncs and retries after failure. Allow the next scheduled attempt. The upstream price request has a separate one-minute minimum interval.

- **HTTP 400** — Check the station ID, grade and radius. Supported radii are 2, 5, 10 and 25 km.
- **HTTP 503** — `waiting` means no completed snapshot. For `unavailable`, check notices, configuration and directory permissions. `stale` hides prices once the last check reaches 30 minutes or the catalogue reaches 24 hours. The licence measures those publication deadlines from each change. Verify actual delivery times separately.
- **Worker failures** — Check access after upstream 401 or 403 responses. Investigate timeouts, data conflicts and coverage drops. A batch needs at least 90% of the previous reporting sites for each grade. Missing quotes disappear, and stock-outs count towards coverage. The decoder accepts whole tenths from 50 to 500¢/L plus the stock-out code. Review these guardrails against the first authorised samples. Failed updates preserve the previous complete snapshot until it expires. Never bypass the lease by deleting the database.

## Storage and rollback

Queensland keeps its existing `qld.sqlite` path. Regular and fast demos use `simulation.sqlite` and `simulation-fast.sqlite` respectively. Phase 2B ignores the old `demo.sqlite`. To start a fresh demo, choose a new private `FUELTIMING_DIR`. For example, on macOS or Linux, use `FUELTIMING_DIR=.data/example-1 npm run demo:fast`. Pick a different unused directory each time. Stop fast mode after testing because it stores a full day of prices and predictions every ten seconds.

Polls can miss intermediate changes. Monitor disk use and protect backups. Use a SQLite-aware backup or stop both processes before copying the database and sidecar files.

To withdraw live prices, stop the worker, set the web service to `FUELTIMING_MODE=off` and restart it. Confirm `/api/prices` returns `off` and `/` opens the archive. Revoke compromised credentials. Stop using licensed data and derived products if the agreement ends.
