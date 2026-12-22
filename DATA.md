# Brisbane historical prices

Adapted from **State of Queensland (Queensland Treasury)**, [Fuel price reporting 2025](https://www.data.qld.gov.au/dataset/fuel-price-reporting-2025) and [Fuel price reporting 2026](https://www.data.qld.gov.au/dataset/fuel-price-reporting-2026), licensed under [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). FuelTiming filtered and aggregated the original change reports. The analysis and recommendations are independent of the Queensland Government.

The packaged archive covers all **699 Brisbane calendar days from 1 January 2025 through 30 November 2026**. All 23 monthly files had price reports in the study area on every day. The area is a fixed rectangle from −27.60 to −27.35 latitude and 152.92 to 153.16 longitude. It covers part of metropolitan Brisbane and does not correspond to council boundaries.

| Grade | Sites with at least one usable close | Station-days with a known or carried price |
| --- | ---: | ---: |
| E10 | 183 | 122,375 |
| U91 | 219 | 147,926 |

The two grades overlap across **228 distinct sites**. The data describes posted prices. It contains no purchase volumes, driver payments, loyalty offers or price locks.

## Rebuild from source

From the repository root, use Python 3.10+ with its standard library and the Node version in package.json.

```sh
python3 -m unittest discover -s tests -p 'test_import.py'
python3 scripts/import_qld.py
npm run data:pack
```

The importer downloads about 213 MB into `.data/raw/` the first time, then checks the SHA-256 of each cached monthly CSV against the pinned release. No API key is required. If a download fails, run the command again. If a checksum changes, check for a corrupted cache file or an upstream revision before updating the manifest. An incomplete or revised set of files cannot silently overwrite the local replay.

The intermediate file `.data/market.json` has SHA-256 `05ba8815ff7fa02084469a6adf3d6fbf3f48874ba4042d53d773cb0f71febe89`. The pack step validates the series lengths, identifiers and price values, then compresses the result into `data/brisbane.json.gz`. Only the compressed derivative needs to ship with the application.

## Interpret the replay

- The [source dictionary](https://www.data.qld.gov.au/dataset/fuel-price-reporting-2026/resource/2fc7161e-cf1f-4228-a1c7-141f0df99b4c) defines prices in tenths of a cent and timestamps in UTC. The importer converts prices to Australian cents per litre and timestamps to AEST (UTC+10) before assigning dates. The two fuel names are `e10` and `Unleaded`.
- Each series contains the last reported price for each local day, starting at array index zero on 1 January 2025. A price change earlier in the day may be invisible at the close. The files record transaction time, so this replay cannot reconstruct delivery latency or the exact order of updates in the same minute.
- A new price is carried forward until another report, for at most 30 additional days. There is no backward filling. A day with no reports anywhere in the study area breaks carry-forward. We chose the 30-day limit as a precaution against stale prices at sites that stop reporting.
- Unknown prices are `null`. This includes dates before the first report, out-of-stock code 9999, invalid values, conflicts in the final minute of a day and stale quotes. A later valid report restores coverage. The 90–350¢/L plausibility range is specific to the two petrol grades and this observation period. Review it before extending the date range.
- Site IDs join historical records. The name, address, brand and coordinates are from the latest matching observation for display. A site may have traded under another name during earlier periods. Confirm membership eligibility separately. Applying a modern discount to a historical price is a hypothetical scenario.
