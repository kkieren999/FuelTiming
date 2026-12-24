# FuelTiming · My Fuel Card

A local, functional research prototype of the proposed digital stamp card.
This is not yet integrated into the production app and is not a signed Apple
or Google Wallet pass. Open **scorecard-preview.html** locally (self-contained,
no network required), or regenerate from source:

    node research/phase6/build-scorecard-preview.mjs
    node --test research/phase6/scorecard.test.ts research/phase6/scorecard.preview.test.mjs

The preview includes clearly labeled fictional demonstration visits. "Start my
card" clears the sample dataset and starts a separate local-only personal
card; sample visits never contaminate personal cadence. Add or remove stamps,
optionally record litres, price paid and full/partial fill. Personal-mode
records stay in this browser's localStorage, with a clear-card control; no
cloud account, location tracking, receipt upload or third-party access.
Browser storage can be unavailable/cleared, so these data are not durable
account records. No actual driver transactions were provided to the project.

## Integration plan

Dashboard: one tap **I filled up** (default now, choose station/fuel from
current favorite, optional details). Add a single stamp to My Fuel Card;
allow editing/deleting a mistaken entry. Show actual spend only where the
user entered litres and paid c/L; avoid inventing missing prices. Log full/
partial as optional, never assume full tank. Separate vehicle IDs so mixing
cars does not corrupt personal patterns. If user wants to record odometer
or receipt later, make it optional and explain purpose.

After five genuine recorded visits, use the median of the most recent up to
eight complete observed visit intervals and empirical 20th/80th percentile
routine window. Consistency = relative interval spread <=60% for a "regular"
routine; variable/insufficient history should show uncertainty rather than
a countdown. Missing visits and changed driving can make this wrong. Partial
fills still record actual visit cadence, but do not establish remaining fuel,
tank size, distance range or fuel consumption. It is a routine estimate, not
a prediction of when the driver will run out.

**Hard safety limit:** The dashboard must ask the driver to confirm how long
they can safely wait based on the actual gauge/range and planned driving.
A confirmation expires after 24 hours, when the user logs another fill, or
if they change vehicle. A known routine may shorten that confirmed horizon,
never extend it. If no current confirmation, show a check-range prompt rather
than a recommendation to wait. If user selects 0 days, advise filling now;
provide a way to revise when planned driving changes. Recalculate daily
using the price model, respecting the safe deadline exactly. A predicted
cheaper price does not justify driving past a safe fuel range.

Timing score: optionally record whether a real purchase was within 2c/L of
the observed same-station, same-fuel minimum for a pre-existing chosen
1–5-day session, only after its outcome matures. Need verified complete
quotes on a compatible observation clock. Do not compare discounted receipt
prices against unrelated pump quotes or give an intraday transaction a daily
close score without matching observations. Do not award incentives to refuel
more often; stamps reflect genuine visits rather than unlocking a prize or
pressuring a user to refuel unnecessarily.

## External digital wallet (later, optional)

An in-app card is simpler and fully under FuelTiming's control. A signed,
updateable mobile-wallet pass may then show visit count, last fill and
routine reminder, without exposing detailed receipts.

- [Apple Wallet store card pass](https://developer.apple.com/documentation/walletpasses/creating-a-store-card-pass)
  needs a registered pass type identifier and signing certificate.
  [Pass updates](https://developer.apple.com/documentation/walletpasses/send-an-updated-pass)
  need a registered authenticated web service and newly signed passes.
- [Google Wallet generic pass updates](https://developers.google.com/wallet/generic/use-cases/updates)
  use issuer-owned pass objects and permitted object updates. An issuer
  integration/credentials must be arranged before real provisioning.

Neither external wallet is connected or issued in Phase 6. Do not put user
transactions, receipt images, precise location or actual fuel level into
wallet metadata by default. This prototype passes module and DOM-stub
interaction tests; no live browser-render verification because local
Chromium executable is absent. Production integration and consent/privacy
review remain future work.

## Research validity

The Queensland CSVs contain *stations' reported prices*, not customers'
purchase frequency, litres, routes, remaining tank fuel or receipts. No
historical personalised cadence improvement is claimed. The actual historical
price backtest uses driver-supplied candidate deadlines of one through five
days. A future opt-in study should compare real logged intervals to prior
routine forecasts, report coverage/missing logs and median error, and then
measure realised fuel timing outcomes without encouraging unsafe waiting.
Only score a forecast made before the user's next known genuine visit.
