# Cloudflare live collector and adaptive learner

This separate Worker uses the authorised Queensland Direct API (OUT) v1.7 and D1. It does not change the simulated dashboard, the frozen prediction model, or the existing Node/SQLite worker. The public endpoint exposes only curated display records and selected station forecasts, gated by the publisher configuration. Raw data and learner state remain private.

## Configuration

- Database binding: `DB`, schema in `schema.sql`. Apply the schema before deployment.
- Secret: `QLD_FUEL_TOKEN`. Enter the raw token in the Cloudflare Worker dashboard as a **Secret**. Never put the value in source, a client bundle, a URL, or logs. Preserve secret bindings on code-only uploads.
- Collector cron: `*/5 * * * *`. Preserve it on every deployment. The collector uses a database lease with a one-minute minimum request spacing; catalogue calls occur at most once a day.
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
