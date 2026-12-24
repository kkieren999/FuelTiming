# PetrolMate API assessment — 24 December 2026

## What is documented

The public [Home Assistant API documentation](https://admin.petrolmate.com.au/home-assistant)
describes a JSON area lookup at `GET https://petrolmate.com.au/api/v1/stations/area`.
Required coordinates, default 5 km radius, maximum 25 km, default 30 and
maximum 50 stations. Documented 60 requests/minute/IP; periodic area lookups,
not bulk extraction. The example returns station ID, name, brand, address,
suburb, state, lat/lng and per-fuel price (c/L), type and updated timestamp.
ULP corresponds to U91; E10, premium grades, diesel and other listed grades
can be mapped. The station ID belongs to the provider namespace, not
necessarily the official government site ID.

The [widget API](https://admin.petrolmate.com.au/widget) documents state-level
aggregates, not a local station history. The [trends methodology](https://admin.petrolmate.com.au/price-trends)
says it aggregates the official Australian government reporting feeds, with
general synchronization at 6 am and noon AEST, plus NSW/VIC morning boost
windows. This is a **published source schedule, not a tested Queensland SLA**.
Polling the area API more often does not imply fresher incoming QLD prices.
The documentation reviewed did not identify a publicly supported downloadable
station-level historical change endpoint, a provider historical retention
guarantee or a commercial developer plan. Do not infer these from charts.

## Critical permission boundary

[Terms of service](https://admin.petrolmate.com.au/terms), acceptable use:
the general terms require prior written permission for automated access and
commercial use. Although the area API is specifically offered for personal
Home Assistant use, that does not grant rights to run a commercial competitor,
systematically archive its data, or use it for paid push notifications or
model training. The API rate limit is a technical maximum, not a license.

**No PetrolMate request, automated polling, scraping, bulk data collection or
model training using its data was performed.** No API key, secret or provider
identity guesses are committed. `petrolmate_adapter.py` is an offline schema
normalizer tested on synthetic records; it refuses to normalize unless written
permission is confirmed. It does not implement an HTTP fetcher and marks all
quotes not forecast-ready. This is deliberately not deployed.

## How it could help (after permission)

1. A temporary permissioned local-map price input while the official QLD
   live API awaits approval, with clearly marked provider timestamp and age.
2. Cross-check current prices, coordinates and brands against the official
   station catalogue; never assume two providers' numeric station IDs match.
   Require a verified ID crosswalk using name/address/location and operator
   records; retain time-varying names for the same government station.
3. Expand prototype coverage into other Australian states once permitted;
   retrain/validate each distinct regional cycle separately. No national
   pooling without proof that it improves decisions.
4. Compare quote timeliness, coverage, false price discrepancies, source
   update vs retrieval timestamps, and capture of the first actual local
   hike against the official data before allowing its quotes into models or
   notifications. Score paired matured outcomes, not just current snapshot
   agreement. Timezone/meaning of the published `updated` field must be
   confirmed; the example omits an offset. A fetch timestamp is not the
   underlying retailer transaction timestamp.

It would not inherently improve the existing historical forecasting labels:
both providers ultimately source Queensland government price reporting.
A twice-daily copy may miss intraday changes, potentially losing the strongest
early-warning signals. It cannot backfill 2019–2026 training history merely
by polling current prices. Preserve official historical CSVs as the training
truth; do not merge delayed quotes with second-resolution change events or
reconstruct missing changes.

## Permission request questions (not sent)

Ask PetrolMate for written approval for FuelTiming's intended commercial
app/website, backend caching/polling, price display/attribution, storage of
historical quotes, derived forecasting/ML and push notifications. Confirm
available station-history endpoint, bulk access if any, QLD sync cadence,
timestamp semantics, stable identity crosswalk, acceptable per-app cadence,
cost, SLA and retention/redistribution rights. No user action required until
a real provider integration is desired.

Primary production route remains [Queensland Treasury fuel price data](https://www.treasury.qld.gov.au/research-and-publications/fuel-price-data/)
and [official data-consumer registration](https://www.fuelpricesqld.com.au/);
Treasury explicitly invites app developers to access the aggregation system
under its terms, then sends security tokens on signup. The historical
[2026 dataset](https://www.data.qld.gov.au/dataset/fuel-price-reporting-2026)
is published monthly under CC BY 4.0. Continue pursuing direct live approval.
