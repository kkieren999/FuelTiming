"""Build the Queensland demo site and fuel catalogue from pinned price reports.

Run python3 scripts/import_catalogue.py from the repository root. See DATA.md.
"""
from __future__ import annotations

import argparse
import csv
import json
from datetime import datetime
from pathlib import Path

if __package__:
    from .import_qld import AEST, ARCHIVES, HEADER, ROOT, source_file
else:
    from import_qld import AEST, ARCHIVES, HEADER, ROOT, source_file


FUELS = {
    "e10": "E10",
    "unleaded": "U91",
    "pulp 95/96 ron": "P95",
    "pulp 98 ron": "P98",
    "diesel": "Diesel",
    "premium diesel": "PremiumDiesel",
    "lpg": "LPG",
    "e85": "E85",
    "opal": "Opal",
}


def read_reports(path: Path, month: str, metadata: dict, offered: dict) -> None:
    """Keep location changes and historical fuel availability independent."""
    with path.open(encoding="utf-8-sig", newline="") as file:
        rows = csv.reader(file)
        if [s.replace(" ", "_") for s in next(rows, [])] != HEADER:
            raise ValueError(f"{path}: unexpected header")
        for row in rows:
            if not row:
                continue
            if len(row) != len(HEADER):
                raise ValueError(f"{path}:{rows.line_num}: unexpected fields")
            if row[5].strip().upper() != "QLD":
                continue
            fuel = FUELS.get(row[9].strip().lower())
            if not fuel:
                raise ValueError(f"{path}:{rows.line_num}: unmapped fuel {row[9]!r}")
            site = row[0].strip()
            if not site.isascii() or not site.isdigit() or len(site) > 15:
                raise ValueError(f"{path}:{rows.line_num}: invalid site ID")
            stamp = datetime.strptime(row[11], "%d/%m/%Y %H:%M") + AEST
            if stamp.strftime("%Y-%m") != month:
                raise ValueError(f"{path}:{rows.line_num}: unexpected local month")
            # Only retain valid QLD locations. A bad later location cannot
            # overwrite an earlier one or move a map pin to a default point.
            if site not in metadata or stamp > metadata[site][0]:
                try:
                    lat, lng = float(row[7]), float(row[8])
                except ValueError:
                    lat = lng = 0.0
                if -29.25 <= lat <= -9 and 137.95 <= lng <= 153.7 and row[1].strip():
                    metadata[site] = stamp, {
                        "id": site, "name": row[1].strip(), "brand": row[2].strip() or "Unknown",
                        "address": row[3].strip(), "suburb": row[4].strip(),
                        "postcode": row[6].strip(), "lat": lat, "lng": lng,
                    }
            # A posted price is evidence that the site offered the fuel at
            # least once. Stock-out reports (9999) alone are not evidence.
            try:
                price = int(row[10])
            except ValueError:
                continue
            if 500 <= price <= 5000:
                offered.setdefault(site, set()).add(fuel)


def catalogue(months: dict[str, Path]) -> list[dict]:
    metadata, offered = {}, {}
    for month, path in sorted(months.items()):
        read_reports(path, month, metadata, offered)
    return [
        {**metadata[site][1], "fuels": [fuel for fuel in FUELS.values() if fuel in offered[site]]}
        for site in sorted(offered.keys() & metadata.keys())
    ]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, default=ROOT / ".data" / "raw")
    parser.add_argument("--output", type=Path, default=ROOT / "data" / "queensland.json")
    args = parser.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)
    sites = catalogue({month: source_file(args.cache, month) for month in ARCHIVES})
    counts = {fuel: sum(fuel in site["fuels"] for site in sites) for fuel in FUELS.values()}
    if not all(counts.values()):
        raise ValueError(f"Missing fuel coverage: {counts}")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    temp = args.output.with_suffix(".tmp")
    temp.write_text(json.dumps(sites, separators=(",", ":"), ensure_ascii=False, allow_nan=False)
                    + "\n", encoding="utf-8")
    temp.replace(args.output)
    print(f"{len(sites)} sites, {sum(counts.values())} site/fuel pairs. {counts}")


if __name__ == "__main__":
    main()
