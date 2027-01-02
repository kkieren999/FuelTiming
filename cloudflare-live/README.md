# Cloudflare live collector and adaptive learner

This separate Worker uses the authorised Queensland Direct API (OUT) v1.7 and D1. It does not change the simulated dashboard, the frozen prediction model, or the existing Node/SQLite worker. The public endpoint exposes only curated display records and selected station forecasts, gated by the publisher configuration. Raw data and learner state remain private.

## Configuration

- Database binding: `DB`, schema in `schema.sql`. Apply the schema before deployment.
- Secret: `QLD_FUEL_TOKEN`. Enter the raw token in the Cloudflare Worker dashboard as a **Secret**. Never put the value in source, a client bundle, a URL, or logs. Preserve secret bindings on code-only uploads.
- Collector cron: `*/5 * * * *`. Preserve it on every deployment. The collector uses a database lease with a one-minute minimum request spacing; catalogue calls occur at most once a day. A temporary catalogue failure does not stop price polls. The last validated station directory may be used for up to 49 hours (one additional day plus scheduling grace); price snapshots still expire after 30 minutes. The original catalogue timestamp stays unchanged and FuelTiming indicates when the directory is more than a day old. Unknown station/fuel IDs and insufficient price coverage are rejected exactly as before.
- Upstream host is fixed; redirects are rejected. Only the documented region and catalogue methods are called. HTTP 401 or 403 pauses upstream requests. A malformed/low-coverage snapshot never overwrites the last successful price snapshot.
- D1 holds private, bounded, chunked raw responses and a compact catalogue index. Each successful refresh atomically replaces the current snapshot. The public display keeps 100 days of daily closes; the private trainer maintains up to 400 days of quality-filtered Brisbane E10/U91 daily closes. `sync_status` stores aggregate connection and validation information.

## Checks

Run `node --test cloudflare-live/worker.test.mjs` (Node 22.13 or newer) for the local simulated feed, D1-like transaction adapter and validation checks. These tests do not call Queensland or transmit credentials.

Inspect only aggregate status after deploying: `SELECT state,last_attempt,last_success,catalogue_at,station_count,grade_count,price_count,reporting_sites,stockouts,invalid_count,newest_report_at,error_code FROM sync_status WHERE id=1`. Timestamps are Unix milliseconds. Never expose the raw feed, credentials or D1 API publicly.

## Before enabling public display

Confirm publisher status and accepted licence, required attribution/disclaimer and metadata, and usage reporting. Implement limited, rate-controlled app-facing responses with stale-data protection and prohibit further publication. Do not return the raw snapshot. Keep simulation and historical replay visibly distinct. Add real daily-close observations for live forecast evaluation; do not present unverified simulated forecasts as real live recommendations.

## Automatic learning

Apply `learning-schema.sql` before uploading the learner-enabled Worker. Modules are `worker.mjs`, `public-board.mjs`, `learning.mjs` and `learning-seed.mjs`. Preserve the existing secret, D1, rate-limit and public configuration bindings. Additional Cron Triggers: `15,45 14 * * *` for E10 (00:15/00:45 Brisbane); `20,50 14 * * *` for U91 (00:20/00:50 Brisbane). The extra invocation catches delayed collection or retries; each grade processes a previously unprocessed close only once. No additional licensed upstream calls.

The historical seed is generated solely from the packaged CC BY Brisbane archive:
`node scripts/generate-learning-seed.mjs data/brisbane.json.gz cloudflare-live/learning-seed.mjs`.
This is a different adaptive model from the original nearest-analogue forecast: a station prior (60%) and relative-price/market-spread regime prior (40%) are updated with new private station and regime sufficient statistics (90-day half-life; 60 station / 40 regime effective historical prior observations). Training requires six consecutive acceptable Brisbane daily closes: the origin and all five future closes. No fabricated December prices or stockouts. Validation uses an origin-time deterministic rotating subset of 16 stations per grade; a minimum of eight must have complete outcomes. It scores each forecast against actual later daily closes, before adding that day's matured outcomes. Grade promotion requires 21 scored dates in the latest 42 days, Brier improvement of at least 0.002 vs the frozen seed benchmark, no material rise-event Brier degradation, and ≤5% degradation in price-change MAE. This is a prospective gate against the frozen seed benchmark, not a proof of improvement over the original exact historical analogue. Candidate forecasts are additionally withheld if the selected site has <20 effective live examples, the cohort/price is inadequate, or the trainer is stale. Historical analogue remains the fallback while valid; no guarantee of accuracy or new automatic push alerts.

Training tables and origin predictions are private. Only grade-level training/validation status and a single selected-station forecast are added to the existing rate-limited dashboard response. No raw training export, model credentials or extra location tracking. The seed is not the live dataset. Check `SELECT grade,day,status_json FROM learning_state` for learning updates. If candidate validation is held or the trainer stops collecting, the existing historical policy remains available until its original age limit. Minimum five new daily closes plus further scored dates are needed before eligibility; a failed validation may keep the model provisional indefinitely.

## Prediction performance

Apply `performance-schema.sql` before deploying. Include the added `performance.mjs`, `performance-seed.mjs`, and `performance-original.mjs` modules. Preserve existing bindings and schedules; add E10 cron `25,55 14 * * *` (00:25/00:55 AEST), U91 cron `30,59 14 * * *` (00:30/00:59 AEST), so the performance job is isolated from price collection and training. At the most recent completed close, after the same-date training job, save prospective original and candidate predictions for a fixed panel of eight stations per grade. Panel selection uses only the historical archive (four station relative-price quartiles, two geographically dispersed examples in each). It is not a complete Queensland-wide audit or a measurement of user's personal fills.

Regenerate reference data and exact historical-model JS with Node 24:
`node scripts/generate-performance-seed.mjs data/brisbane.json.gz cloudflare-live`.
The original model uses the same trailing 365-day feature examples and eligibility including archive's 90-day expiry; the seed contains only historical CC BY material, not licensed live prices.

Score saved forecasts after their five actual future daily closes, excluding gaps, stockouts and thin-market windows. On retry, unique origin and score keys prevent double counting; never reconstruct a missed forecast with a later model. Probability error is the mean Brier loss across rise/saving and five horizons, mean price error the MAE across those horizons. Five-close Fill Up/Wait benefits compare origin price with fifth-close price, including negative benefits; a win requires a strictly better pump price. Watch is excluded from decision benefits. These are shadow model decisions, not users' confirmed fuel-range recommendations or realised savings. The adaptive model is scored even if its separate promotion gate has not yet passed. Use paired scores on the same cases when available, otherwise label comparisons unavailable; an expired original model abstains. Aggregate 30-/90-day outcomes by completion date. The independent scorecard does not change the existing model-promotion gate.

`GET /api/performance` uses the existing publisher/CORS/rate-limit checks and exposes bounded grade-level aggregates only; per-station stored forecasts, closes and credentials stay private. Score rows retained 400 days. The public Settings page displays a collecting state until real results mature; no simulated results.



## Live Web Push (public Pages)
Apply `push-schema.sql` and provision a unique `PUSH_CONFIG` secret: JSON with a P-256 VAPID publicKey (base64url raw point), privateJwk, and random 32-byte base64url storageKey. Preserve this secret across deployments (rotating it invalidates subscriptions). Do not place it in Git or the Pages bundle. Include `live-push.mjs` when uploading the Worker. The Pages build publishes the scoped service worker and historical-only station reference files. No upstream API credentials or live prices are published in these files.

Replace the two performance cron expressions with `25,30,55,59 14 * * *` (same original execution times); add `2-59/5 * * * *` for private alert scans. Preserve collection and both training schedules. Four oldest devices checked per scan, capped at 48 subscriptions (up to about one hour per full rotation). Alerts use the validated adaptive model when available, otherwise the identical historical analogue and freshness/coverage gates from the public dashboard. Historical references are derived only from the existing CC BY archive. Default: 20% probability of a 10¢/L increase within five daily closes; options 20, 35, 50% within one to five closes. No forecast or stale data means no alert. Risk must dip five percentage points below the threshold to re-arm; at least 24 hours between automatic attempts. Delivery is best-effort and provider acceptance does not prove a device displayed it. Failed/ambiguous automatic attempts are not retransmitted to avoid duplicates. Expired browser subscriptions are removed on HTTP 404/410. No background calls to the Queensland API beyond the existing collector.

The public route is origin/publisher/rate limited; only fixed test and price-risk messages, validated push-provider HTTPS endpoints, no arbitrary messages. Browser subscriptions are encrypted at rest, identified by a digest of their endpoint and keys, and removed on opt-out. Test sends are device/day/global limited. The service worker has no live-price cache. The user must opt in from a supported browser (on iOS, the installed Home Screen web app); the test button confirms provider acceptance, not device receipt.

## Catalogue outage recovery
For existing databases, apply these two additive columns once if absent:
```sql
ALTER TABLE sync_status ADD COLUMN catalogue_error_code TEXT;
ALTER TABLE sync_status ADD COLUMN catalogue_failure_at INTEGER NOT NULL DEFAULT 0;
```
New databases include these columns in schema.sql. Include feed-policy.mjs in the Worker upload. Catalogue- and price-freshness are independent. The successful catalogue timestamp changes only after atomic validation/replacement. Catalogue error codes persist separately from the price collector's error_code until the next successful catalogue refresh; auth errors still pause collection and a rate limit does not trigger an immediate additional call. The four daily catalogue endpoints are attempted together once per 24 hours. After a transient failure, continue the existing five-minute price polling schedule using the prior validated directory, not cached prices. If the directory is absent or >=49h old, withhold data until a valid refresh. No changes to schedules, secret, public access requirements, or upstream call frequency.
