# Cloudflare live collector (staging)

This separate Worker uses the authorised Queensland Direct API (OUT) v1.7 and D1. It does not change the simulated dashboard, the frozen prediction model, or the existing Node/SQLite worker. There is no public live-data route; the `fetch` handler returns a staging message only.

## Configuration

- Database binding: `DB`, schema in `schema.sql`. Apply the schema before deployment.
- Secret: `QLD_FUEL_TOKEN`. Enter the raw token in the Cloudflare Worker dashboard as a **Secret**. Never put the value in source, a client bundle, a URL, or logs. Preserve secret bindings on code-only uploads.
- Cron: `*/5 * * * *`. Leave the public Worker endpoint disabled while staging. The collector uses a database lease with a one-minute minimum request spacing; catalogue calls occur at most once a day.
- Upstream host is fixed; redirects are rejected. Only the documented region and catalogue methods are called. HTTP 401 or 403 pauses upstream requests. A malformed/low-coverage snapshot never overwrites the last successful price snapshot.
- D1 holds private, bounded, chunked raw responses and a compact catalogue index. Each successful refresh atomically replaces the current snapshot. No historical archive is being collected by this version. `sync_status` stores aggregate connection and validation information.

## Checks

Run `node --test cloudflare-live/worker.test.mjs` (Node 22.13 or newer) for the local simulated feed, D1-like transaction adapter and validation checks. These tests do not call Queensland or transmit credentials.

Inspect only aggregate status after deploying: `SELECT state,last_attempt,last_success,catalogue_at,station_count,grade_count,price_count,reporting_sites,stockouts,invalid_count,newest_report_at,error_code FROM sync_status WHERE id=1`. Timestamps are Unix milliseconds. Never expose the raw feed, credentials or D1 API publicly.

## Before enabling public display

Confirm publisher status and accepted licence, required attribution/disclaimer and metadata, and usage reporting. Implement limited, rate-controlled app-facing responses with stale-data protection and prohibit further publication. Do not return the raw snapshot. Keep simulation and historical replay visibly distinct. Add real daily-close observations for live forecast evaluation; do not present unverified simulated forecasts as real live recommendations.
