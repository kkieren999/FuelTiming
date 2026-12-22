# Running the station price board

## Try it while waiting for access

Use Node.js 22.13 or newer and npm. From the repository root, run

```sh
npm ci
npm run demo
```

Open [the price board](http://localhost:3000/prices). The command seeds SQLite, starts a five-minute update loop and launches the Next.js development server. Check Freedom Fuels Mt Gravatt again after five minutes to see a simulated change. Press Ctrl+C to stop both processes. No Queensland API requests or credentials are needed.

| `FUELTIMING_MODE` | What opens at `/` | Data source |
| --- | --- | --- |
| `off` (default) | Historical replay | Bundled [Brisbane archive](DATA.md). No worker needed. |
| `demo` | `/prices` | Generated prices and availability at 228 archived Brisbane locations |
| `qld` | `/prices` | Reported E10 and U91 prices at Queensland stations available to the subscriber |

The [historical replay](http://localhost:3000/replay) stays separate in all modes. Only the archive runs the [forecast and backtest](MODEL.md). The board makes no live predictions and sends no alerts. Retailers have up to 30 minutes to report changes. Check the pump before buying.

## Before enabling Queensland data

1. Register through [Fuel Prices Queensland](https://www.fuelpricesqld.com.au/#developers). Recheck the [licence](https://www.fuelpricesqld.com.au/documents/LimitedUseLicence.pdf?v=3) and [Direct API (OUT) guide](https://www.fuelpricesqld.com.au/documents/FuelPricesQLDDirectAPI%28OUT%29v1.7.pdf) against the terms you accepted. Keep data-consumer access private. Public display requires publisher status. Obtain specific written approval before providing data or derived products to a third party for publication.
2. Create `$FUELTIMING_DIR/qld-notices.txt` as UTF-8 plain text. Include the exact notices from clauses 4.2 and 4.3 of the accepted licence, replacing `[year]` with the applicable year, plus all supplied metadata. Check the year at rollover. This text goes to browsers. Keep secrets out. A missing, unreadable or blank file blocks display even if ingestion succeeds. The app cannot verify the wording.
3. Before publishing, prohibit republication, identify the data source and keep it distinct from other data. Respect privacy and direct-marketing restrictions. Avoid implying official endorsement. Plan for usage reporting and audits, including the current ten-business-day deadline for requested usage data. The app does not collect these metrics.

## Deploy on one host

Run two long-lived processes under a supervisor on the same machine. Give both the same mode and absolute path to a private, persistent local volume. The default path `.data/prices` is relative to the working directory. Keep it outside `public/`. SQLite needs local file locking and access to its WAL files. Avoid ephemeral functions, network shares and separate databases per replica.

```sh
npm ci --include=dev
npm run check
npm test
npm run build
```

Keep `tsx` from the development dependencies installed for the worker. Configure both services with these runtime settings, using a directory accessible to the service accounts. To rehearse deployment without credentials, change `qld` to `demo`.

```dotenv
FUELTIMING_MODE=qld
FUELTIMING_DIR=/var/lib/fueltiming
```

- **Worker** — Inject only the raw subscriber token as `QLD_FUEL_TOKEN` through the worker's secret manager. Run `npm run prices:sync` once in that environment, then `npm run prices:worker` for continuous updates. An immediate second run can log `skipped`.
- **Web** — Run `npm start` without the token. Both Next.js and the worker read `.env.local`, so use it only for shared non-secret settings. Keep the token out of builds, `NEXT_PUBLIC_*`, logs and source control.
- **Public access** — Keep the service private through verification. Use a TLS reverse proxy, rate-limit searches and honour `private, no-store`. The board returns a selected site, local statistics and up to 15 results. It provides no bulk download. Restrict automated extraction and never expose the live database, backups or raw feed.

## Verify and monitor

Run these checks locally after approval. They read the saved snapshot without triggering an upstream request.

```sh
curl --silent --show-error --include 'http://localhost:3000/api/prices?station=61401545&grade=E10&radius=5'
curl --silent --show-error --include 'http://localhost:3000/api/prices?station=61401545&grade=U91&radius=5'
```

Require HTTP 200, `state=ready` and the expected `source`. HTTP 200 with `state=off` means updates are disabled. Confirm the notices appear on the board. Spot-check stations, fuel types, prices and timestamps against authorised reports. JSON prices use tenths of a cent per litre. The upstream value `9999` means unavailable.

`reportedAt` is the station's price report time. `checkedAt` is the most recent successful poll. Both use Unix milliseconds. Check the board displays Brisbane time and `checkedAt` advances after the next cycle. Monitor `validForMs` for impending expiry.

The worker refreshes the catalogue daily and polls prices every five minutes. An open tab rereads the local snapshot once a minute and when it becomes visible. Refreshing in a browser never calls Queensland directly. A shared SQLite lease prevents overlapping updates, including manual syncs and retries after failure. Allow the next scheduled attempt. The upstream price request has a separate one-minute minimum interval.

- **HTTP 400** — Check the station ID, grade and radius. Supported radii are 2, 5, 10 and 25 km.
- **HTTP 503** — `waiting` means no completed snapshot. For `unavailable`, check notices, configuration and directory permissions. `stale` hides prices once the last check reaches 30 minutes or the catalogue reaches 24 hours. The licence measures those publication deadlines from each change. Verify actual delivery times separately.
- **Worker failures** — Check access after upstream 401 or 403 responses. Investigate timeouts, data conflicts and coverage drops. A batch needs at least 90% of the previous reporting sites for each grade. Missing quotes disappear, and stock-outs count towards coverage. The decoder accepts whole tenths from 50 to 500¢/L plus the stock-out code. Review these guardrails against the first authorised samples. Failed updates preserve the previous complete snapshot until it expires. Never bypass the lease by deleting the database.

## Storage and rollback

`demo.sqlite` and `qld.sqlite` store separate catalogues, snapshots and observed reports. Polls can miss intermediate changes. Monitor disk use and protect backups. Use a SQLite-aware backup or stop both processes before copying the database and sidecar files.

To withdraw live prices, stop the worker, set the web service to `FUELTIMING_MODE=off` and restart it. Confirm `/api/prices` returns `off` and `/` opens the archive. Revoke compromised credentials. Stop using licensed data and derived products if the agreement ends.
