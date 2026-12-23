# Queensland station catalogue and Brisbane historical prices

Adapted from **State of Queensland (Queensland Treasury)**, [Fuel price reporting 2025](https://www.data.qld.gov.au/dataset/fuel-price-reporting-2025) and [Fuel price reporting 2026](https://www.data.qld.gov.au/dataset/fuel-price-reporting-2026), licensed under [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). FuelTiming filtered and aggregated the original change reports. The analysis and recommendations are independent of the Queensland Government.

## Queensland station catalogue

The phone demo uses `data/queensland.json` for locations and the fuels each station has reported. It covers **1,825 Queensland site IDs and 7,294 site/fuel pairs** from January 2025 through November 2026. Prices on the demo are simulated. A historical report does not confirm that a station is still trading or that a fuel is currently in stock.

| Reported fuel | Code | Sites |
| --- | --- | ---: |
| e10 | E10 | 1,016 |
| Unleaded | U91 | 1,630 |
| PULP 95/96 RON | P95 | 998 |
| PULP 98 RON | P98 | 1,336 |
| Diesel | Diesel | 1,117 |
| Premium Diesel | PremiumDiesel | 1,019 |
| LPG | LPG | 126 |
| e85 | E85 | 49 |
| OPAL | Opal | 3 |

The importer uses the 23 checksum-verified monthly files below. It groups by SiteId, checks the QLD state field and screens coordinates against broad bounds that include the Torres Strait islands. It takes the latest valid location by transaction time. Source locations can be approximate. For example, the coordinates for Armbrust & Co General Store fall well outside the cluster of other sites labelled Cooktown. The catalogue retains the supplied point.

For each site and fuel, at least one posted price must fall within 50–500¢/L. This broad screening range allows for LPG and remote stations and excludes obvious errors and the 9999 stock-out code. The source files contain 1,829 distinct site IDs. One was in NSW and three Queensland IDs only reported stock-outs. The files combine 95 and 96 RON under one code. The catalogue contains no historical prices.

Rebuild with `python3 scripts/import_catalogue.py` from the repository root. The output SHA-256 is `513ee2609cfa49299e405e8d3715cfe88ad9dc4644b0e8e6ea70243fbafee83e`. Run `python3 -m unittest discover -s tests -p 'test_catalogue.py'` to check the importer and packaged data without a download.

## Brisbane historical replay

The packaged archive covers all **699 Brisbane calendar days from 1 January 2025 through 30 November 2026**. All 23 monthly files had price reports in the study area on every day. The area is a fixed rectangle from −27.60 to −27.35 latitude and 152.92 to 153.16 longitude. It covers part of metropolitan Brisbane and does not correspond to council boundaries.

| Grade | Sites with at least one usable close | Station-days with a known or carried price |
| --- | ---: | ---: |
| E10 | 183 | 122,375 |
| U91 | 219 | 147,926 |

The two grades overlap across **228 distinct sites**. The data describes posted prices. It contains no purchase volumes, driver payments, loyalty offers or price locks.

### Rebuild the replay from source

From the repository root, use Python 3.10+ with its standard library and the Node version in package.json.

```sh
python3 -m unittest discover -s tests -p 'test_import.py'
python3 scripts/import_qld.py
npm run data:pack
```

The importer downloads about 213 MB into `.data/raw/` the first time, then checks the SHA-256 of each cached monthly CSV against the pinned release. No API key is required. If a download fails, run the command again. If a checksum changes, check for a corrupted cache file or an upstream revision before updating the manifest. An incomplete or revised set of files cannot silently overwrite the local replay.

The intermediate file `.data/market.json` has SHA-256 `05ba8815ff7fa02084469a6adf3d6fbf3f48874ba4042d53d773cb0f71febe89`. The pack step validates the series lengths, identifiers and price values, then compresses the result into `data/brisbane.json.gz`. Ship that file and the statewide catalogue with the application.

### Interpret the replay

- The [source dictionary](https://www.data.qld.gov.au/dataset/fuel-price-reporting-2026/resource/2fc7161e-cf1f-4228-a1c7-141f0df99b4c) defines prices in tenths of a cent and timestamps in UTC. The importer converts prices to Australian cents per litre and timestamps to AEST (UTC+10) before assigning dates. The two fuel names are `e10` and `Unleaded`.
- Each series contains the last reported price for each local day, starting at array index zero on 1 January 2025. A price change earlier in the day may be invisible at the close. The files record transaction time, so this replay cannot reconstruct delivery latency or the exact order of updates in the same minute.
- A new price is carried forward until another report, for at most 30 additional days. There is no backward filling. A day with no reports anywhere in the study area breaks carry-forward. We chose the 30-day limit as a precaution against stale prices at sites that stop reporting.
- Unknown prices are `null`. This includes dates before the first report, out-of-stock code 9999, invalid values, conflicts in the final minute of a day and stale quotes. A later valid report restores coverage. The 90–350¢/L plausibility range is specific to the two petrol grades and this observation period. Review it before extending the date range.
- Site IDs join historical records. The name, address, brand and coordinates are from the latest matching observation for display. A site may have traded under another name during earlier periods. Confirm membership eligibility separately. Applying a modern discount to a historical price is a hypothetical scenario.
