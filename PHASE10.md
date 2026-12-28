# Phase 10 — intelligent background Web Push (private simulation)

The phone deployment monitors the saved station and grade with the same
frozen Phase 6 / Phase 4 decision rule as the Phase 9 dashboard. The legacy
seven-day replay log remains separate; the local Next.js demo worker still
uses its original alerts. No live predictions, raw historical data or
model retraining are activated.

## Phone test

1. On the private site, choose a Brisbane E10/U91 favourite (Freedom Fuels
   Mt Gravatt E10 is supported). On iPhone/iPad use Safari → Add to Home
   Screen, open the installed icon and sign in if required; on Android use
   a supported HTTPS browser. Allow notifications.
2. Open **Alerts**. Choose the price outlook (24 hours to five simulated
   days), optionally enable Watch alerts, then explicitly enable background
   monitoring. An older registration requires a fresh opt-in. This starts
   a 24-hour monitoring window, not an indefinite subscription.
3. Optionally confirm your actual range in the dashboard before enabling
   **Use my current timing check**. This shares only that explicit
   confirmation, the existing bounded session and up to nine recent
   fuel-up timestamps. It never uses visit cadence to infer remaining fuel.
   Without this optional consent, alerts are market outlook only.
4. **Smart test in 10 seconds**: lock the phone after the confirmation. The
   Worker waits briefly then reads the saved encrypted subscription and
   re-evaluates the current frozen forecast. The test sends the model result
   (including Watch or lack of a fresh quote) marked Smart test; it does not
   alter automatic delivery claims or pretend an imaginary price changed.
   **Test in 10s** and **Send test** test transport only. A queued or
   provider-accepted message does not prove display on the phone.
5. For unattended monitoring, close the app. The linked scheduled Site
   task calls the shared job; the last completed run is visible when you
   reopen Alerts. The existing forecast check while open shares its claims.
   Scheduled runs may be late or miss five-minute simulated closes; they
   never send an expired signal as if current. The fast smart test is
   independent of the schedule.
6. Turn off alerts to delete the record and unsubscribe locally. Changing
   the selection requires explicit Save/Switch to redirect alerts. A newly
   logged fill or cleared personal check invalidates the shared timing plan
   when the phone next contacts the server. Monitoring never assumes the
   driver has enough fuel, including when a plan expires offline.

## Scheduled writer: owner-private Site only

The hosted Worker exposes POST /api/push/background (no user data or
arguments) and GET of the same route (last persisted aggregate run).
The private Site platform authenticates a service caller via the current
service access returned by Sites get_site. The runner obtains the service
access on each invocation, supplies it using the documented
OAI-Sites-Authorization bearer header and adds X-FuelTiming-Job: phase10.
Do not store, print or put any credential in a schedule or source. The
route rejects missing markers and cross-origin browser requests. Preserve
the owner-private Site access policy; this route is not intended for
anonymous/public hosting. Check GET after POST for persisted run status.
The job operates only on explicitly opted-in, unexpired devices; no
credentials or individual subscription data are returned.

The request-driven Worker does not provision a native Cloudflare cron;
use the linked Sites schedule, not a browser timer or service-worker
periodic sync. Call POST at the supported scheduler cadence. The 5-minute
simulated market is independent of this cadence. On a delayed run sample
the **latest** close from each browser's saved playback anchor (no historical
catch-up or expired sends). A seven-day demo cookie keeps both clocks
aligned through the deterministic 33-day playback repetitions.

The job checks up to 24 active devices per invocation, oldest checked
first, four at a time. A DB revision and atomic per-close claim prevent
duplicate foreground/background sends. A new Fill or Review state can
notify immediately; Watch is optional and only on state change, not on
every WAIT. Same-kind repeats within two simulated closes are suppressed.
Provider TTL is bounded by current simulated close and subscription expiry.
A known 429/5xx rejection gets one retry within the same close, never
after expiration; ambiguous connection failures aren't retried. 404/410
removes the subscription. Payload and lock-screen notification specify
simulated price and ask the user to check actual range/price. The service
worker does not show stale price details after payload expiry.

D1 migration adds nullable columns to legacy devices and creates a
single aggregate status row. Opted-in subscriptions and optional timing
plans are AES-GCM encrypted (random nonce, device-bound associated data,
HKDF domain separation from the existing server VAPID key). No credentials
or subscriber keys in source, browser API responses or logs. The encrypted
record expires after 24 hours; cleanup runs with the dispatcher and on
the affected browser's next status check. No auto-renew. Key rotation or
decrypt failure requires re-enabling. The fixture database is local-only.

## Verify

```sh
npm run check
npm test
npm run build
node hosted/verify.mjs
```

The tests run the deployed migration/query path in SQLite and use mocked
Web Push transport, actual frozen model outputs, close changes, same-close
concurrency, expired records, lock-screen test cancellation, and Phase 9
plan/clock semantics. Real device delivery is not established by these
tests. No historical/live predictive accuracy improvement is claimed.
