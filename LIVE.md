# Running the station price board

## Try it while waiting for access

Use Node.js 22.13 or newer and npm. From the repository root, run

```sh
npm ci
npm run demo
```

The [Queensland station catalogue](DATA.md) uses the fuel codes `E10`, `U91`, `P95`, `P98`, `Diesel`, `PremiumDiesel`, `LPG`, `E85` and `Opal`. Use these exact values in the `grade` URL parameter. The live adapter resolves fuel IDs by name from the supplied catalogue. The expanded mapping has been tested with offline fixtures and still requires confirmation after API approval.

Open [the price board](http://localhost:3000/prices). Each successful five-minute sync advances one simulated day. For a result in about 70 seconds, use `npm run demo:fast`. It sets `FUELTIMING_DEMO_FAST=1` and syncs every ten seconds. Both commands start the worker and dev server without Queensland API calls or credentials. Press Ctrl+C to stop both.

A fresh demo seeds 79 synthetic days (indices 0–78). The first sync adds **Day 80** (index 79). At Freedom Fuels Mt Gravatt the E10 **Fill up** alert starts at 169.9¢/L. The price jumps on Day 83. Refresh on Day 87 to see the alert move from **Pending** to **Hit** after seven complete closes.

| `FUELTIMING_MODE` | What opens at `/` | Data source |
| --- | --- | --- |
| `off` (default) | Historical replay | Bundled [Brisbane archive](DATA.md). No worker needed. |
| `demo` | `/prices` | Generated prices and stock-outs across the nine fuel types at 1,825 Queensland locations |
| `qld` | `/prices` | Reported prices for recognised Queensland fuel types available to the subscriber |

The live [forecast](MODEL.md) uses only observations from the Queensland worker. Neither [historical replay](http://localhost:3000/replay) nor simulated prices fill gaps. Retailers have up to 30 minutes to report changes. Check the pump before buying.

## Demo push notifications

**Scope.** Only `FUELTIMING_MODE=demo` enables Web Push. Demo price generation works offline. Actual notification delivery needs internet access to the browser’s push service. Each notification says Demo and can appear on a lock screen. A tap opens the relevant station and grade on the current board. The price may have changed since the alert.

**Device setup.** Try a regular browser window on [localhost](http://localhost:3000/prices). For another device, use a trusted HTTPS origin serving both the app and `/sw.js`. A phone’s localhost points to the phone. On iPhone and iPad with iOS or iPadOS 16.4 or newer, open the HTTPS site in Safari, choose Share → Add to Home Screen, then launch the icon. See [WebKit’s installation guidance](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/). If notifications are blocked, check browser site permissions, OS notifications and Focus settings. Reopen Alerts after changing permissions.

**Consent.** Opening the board never prompts. Choose the station and grade, open Alerts, select whether to include Watch, then choose Turn on alerts. Fill up is always included. Only one station and grade are saved per subscription in a demo database. Opening other stations does not move your subscription. Selecting Switch alerts here replaces it. Send test requests a fixed message, limited to one per endpoint every 30 seconds. Acceptance by a push service does not guarantee display.

**Delivery.** Keep the worker running. It checks for newly eligible subscriptions every ten seconds in the regular demo and every two seconds in fast mode, and after a successful price refresh. A new subscription can receive the current day's qualifying signal. The worker skips historical alerts, Wait, Monitor and expired prices. The activation window and push lifetime end at the next scheduled simulated day. The three-day model spacing remains in place.

The worker claims each endpoint, station, grade and simulated day in SQLite before sending. It allows up to three attempts for transient errors while the same signal is current, and removes expired subscriptions on HTTP 404 or 410. A crash after claiming can lose a delivery. Ambiguous provider failures can lead to repeated attempts. Notification tags help the browser replace duplicates. Use the regular demo for device checks because ten seconds is a short delivery window.

**Privacy and operations.** The web app and worker share a generated VAPID key pair in `$FUELTIMING_DIR/demo-vapid.json`. Protect this directory, its backups and the SQLite files, which contain private subscription endpoints and keys. Keep the key pair stable. To change the contact sent to providers, set `FUELTIMING_PUSH_SUBJECT` to a contact URL or mailto URI for both processes. The default is the project GitHub URL. The API exposes the public key and requires the browser subscription to read or change its preference. Preserve the original Host header through a proxy. The demo supports common Google, Mozilla, Apple and Windows push endpoints and caps subscriptions at 500 per database. Keep the demo private.

Choose **Turn off alerts** before changing demo directories, switching modes or discarding the browser profile. This removes the subscription from the active demo database and unsubscribes the browser. A hashed delivery marker can remain until a subsequent cleanup. The fast and regular demos store subscriptions separately. Old databases and backups may retain earlier subscriptions. Deleting only the VAPID key file breaks existing subscriptions. A new installation may require turning off the old browser subscription and opting in again.

## How live forecasts become results

Forecasts and demo alerts cover only E10 and U91 in the Brisbane sample rectangle (latitude −27.60 to −27.35, longitude 152.92 to 153.16). Allow at least seven consecutive daily prices per station and grade, plus enough comparable stations. Each successful refresh recalculates the provisional intraday forecast.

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
