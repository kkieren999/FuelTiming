"""Rebuild the Brisbane E10/U91 historical replay from Queensland Treasury CSVs.

Run from the repository root with Python 3.10+. See DATA.md for provenance.
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import json
from datetime import date, datetime, timedelta
from pathlib import Path
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
START, END = date(2025, 1, 1), date(2026, 11, 30)
GRADES = {"e10": "E10", "unleaded": "U91"}
MAX_AGE = 30
DAY = timedelta(days=1)
AEST = timedelta(hours=10)  # Brisbane has no daylight saving time
HEADER = (
    "SiteId Site_Name Site_Brand Sites_Address_Line_1 Site_Suburb Site_State "
    "Site_Post_Code Site_Latitude Site_Longitude Fuel_Type Price TransactionDateutc"
).split()

# Pin each resource and its SHA-256 to prevent a truncated or revised archive
# from silently changing a published backtest.
DATASETS = {
    "2025": "7c07fdce-a5f0-4de0-8213-b8a31575a26d",
    "2026": "0dfad294-f852-45a5-b86f-986773745fe2",
}
# YYYY-MM: (resource ID, download name, SHA-256)
ARCHIVES = {
    "2025-01": ("3d3676f9-9ead-46cb-878b-e5c26f4b14d2", "fuel-prices-2025-01-changes-only.csv",
                "4f50fa6d403e7764f307123d3333528346c5fb30639ad008ec5c2b86cb6522c9"),
    "2025-02": ("7d7c353b-9fa9-4fd1-ba31-9b72bbe2262a", "fuel-prices-2025-02-changes-only.csv",
                "afea106791a5bbefb2574353634c2cb17efe6b38f250a5d0508ee48d771d621c"),
    "2025-03": ("f728d38c-8cc9-4ba8-851d-058d31a7affd", "fuel-prices-2025-03-changes-only.csv",
                "f121525e6c51f2f779b80e1de8d97d17cac835e361a4ee58bc96564af6ec93ab"),
    "2025-04": ("3acacd9c-aae8-4fef-ac5d-1e6381082776", "fuel-prices-2025-04-changes-only.csv",
                "9c89387715e7a011ea27639990668567744993f94d974120abeddaae54d6693d"),
    "2025-05": ("ac56a336-3fd9-4a52-bc94-696199c7c4d9", "fuel-prices-2025-05-changes-only.csv",
                "662e9a38ed02b9618e0738a64e6680725cf4e2e529a2ad18d7d7e818e9fa21b1"),
    "2025-06": ("4626f9b8-2864-41a4-b976-1b2b331fe7fc", "fuel-prices-2025-06-changes-only.csv",
                "afa3424812440d6fbf073334788eeb94f8bf26b84a28c14da28ca57f7b798b6c"),
    "2025-07": ("f2241890-2300-4edb-a982-274d77e9a542", "fuel-prices-2025-07-changes-only.csv",
                "9d163c54ef2860c1e98682676d3ad39036a0e64bf4459206d3dd80b5b1de2f06"),
    "2025-08": ("250ea960-842e-4649-8898-5e0b05a5860e", "fuel-prices-2025-08-changes-only.csv",
                "1486814f50db4193767c1feeac43c5916625cd1275e05a286ad88f0562256b84"),
    "2025-09": ("5656aa0d-9c48-4dc5-88c8-248676006a94", "fuel-prices-2025-09-changes-only.csv",
                "925d1d510682801f5fdbd3def8c8c0088284c39c0b0c912a6e7ab628819c8b25"),
    "2025-10": ("aca0be6a-7ad6-4bc4-a996-29ed4d4962e5", "fuel-prices-2025-10-changes-only.csv",
                "d6c1b4e90687561a9d29582ce96b3ccbe1f21f9069f4c7ecfa71adccbef9f1a6"),
    "2025-11": ("6c0f494f-ebd0-431c-8d38-f99316d1ec1f", "fuel-prices-2025-11-changes-only.csv",
                "7b40bea4b676fdc14fd975148ef495f303ee8e695a9e5f4465a062fc5f3eb5b0"),
    "2025-12": ("efba6a59-325b-44d5-8d73-06f5d10060f5", "fuel-prices-2025-12-changes-only.csv",
                "a6bd8f6e3da5e44359f21c12e96ea0d52c261238056f6501f011ce162e937f9c"),
    "2026-01": ("61a27cfa-9ec5-47cc-8ce5-274f2dcb1908", "fuel-prices-2026-01-changes-only.csv",
                "885afef4785785adca27480e62d95ad8a496964888e49fd817e5aa01df11c113"),
    "2026-02": ("f013457b-fd77-4cf0-91e7-28ef983d8c3c", "fuel-prices-2026-02-changes-only.csv",
                "abb4e814784fa4c14499fa0443fe61ea7ffc470d24c608e4f3578010bd61a9a6"),
    "2026-03": ("b4369776-476e-444a-b8a7-e354e18e48b0", "fuel-prices-2026-03-changes-only.csv",
                "fa459eb71219a57547406eb5fcf20c8c3b52a273cf4bcac71f147d47be33c109"),
    "2026-04": ("3584e9ca-0d92-4187-9f93-b60c41cb0c94", "fuel-prices-2026-04-changes-only.csv",
                "a7ea02628f12923cbf1ae0c1a961632fa0add639677b3824c1967e7edd2df46b"),
    "2026-05": ("e4a5b659-441a-4d05-bb66-e7405ca22ae0", "fuel-prices-2026-05-changes-only.csv",
                "9968e55472be0241d59acc7f6fba50291241adca38aa1bfc3b3661e38541f697"),
    "2026-06": ("82409c67-6333-4dce-a8f0-569735b45139", "fuel-prices-2026-06-changes-only.csv",
                "724285d1f28e84958bb4b7800f715935db8fcfd3e4d7103f85e88f745c301d91"),
    "2026-07": ("e5fe46df-32e3-4a5b-b380-0ed487153867", "queensland-fuel-prices-july-2026.csv",
                "e0a97766794bc9622130dc01fe4491e69e3980e7115017c7f221ba05b35b43f5"),
    "2026-08": ("420319e2-6518-4243-83a6-3c7769bd7e6c", "queensland-fuel-prices-august-2026.csv",
                "f29ef1902330dda47b1922866c89439945e3a5f0ee7750b0f05bdc9209194b57"),
    "2026-09": ("86d117fd-56c3-4ade-a8a4-13881912163f", "queensland-fuel-prices-september-2026..csv",
                "43af243409ac1a7772d2b2cbaa3291adf85c04481352413418fe91049cfd40a7"),
    "2026-10": ("bcee1b69-2eea-4cbb-a8c1-4253951f4c9f", "queensland-fuel-prices-october-2026.csv",
                "f0f10c7c7096f694ba7d22ba8a2496b8d1e97798bf3c1ab669aa4eabb708ee2a"),
    "2026-11": ("92666d04-099c-4943-81dc-3acdd435f513", "queensland-fuel-price-november-2026.csv",
                "abbf792baad28279dbe6a60cca6653f999c5321777d095b6cb10a8834857c80a"),
}


def source_file(cache: Path, month: str) -> Path:
    resource, name, expected = ARCHIVES[month]
    url = (f"https://www.data.qld.gov.au/dataset/{DATASETS[month[:4]]}/"
           f"resource/{resource}/download/{name}")
    path = cache / f"{month}.csv"
    if path.exists():
        data = path.read_bytes()
    else:
        print(f"Downloading {month}…", flush=True)
        with urlopen(url, timeout=120) as response:
            data = response.read()
    if hashlib.sha256(data).hexdigest() != expected:
        raise ValueError(f"Checksum mismatch for {month}. Check {path} and {url}")
    if not path.exists():
        path.write_bytes(data)
    return path


def cents(value: str) -> float | None:
    """Unavailable stock or implausible petrol quotes invalidate the prior price."""
    try:
        raw = int(value)
    except ValueError:
        return None
    return raw / 10 if 900 <= raw <= 3500 else None  # includes rejecting 9999


def read_month(path: Path, month: str, metadata: dict, reports: dict) -> None:
    with path.open(encoding="utf-8-sig", newline="") as file:
        rows = csv.reader(file)
        # One archive uses spaces instead of underscores in its header.
        if [s.replace(" ", "_") for s in next(rows, [])] != HEADER:
            raise ValueError(f"{path}: unexpected header")
        for row in rows:
            if not row:
                continue
            if len(row) != len(HEADER):
                raise ValueError(f"{path}:{rows.line_num}: unexpected fields")
            grade = GRADES.get(row[9].strip().lower())
            if not grade or not row[7] or not row[8]:
                continue
            lat, lng = float(row[7]), float(row[8])
            if not (-27.60 <= lat <= -27.35 and 152.92 <= lng <= 153.16):
                continue
            stamp = datetime.strptime(row[11], "%d/%m/%Y %H:%M") + AEST
            if stamp.strftime("%Y-%m") != month:
                raise ValueError(f"{path}:{rows.line_num}: unexpected local month")
            site = row[0].strip()
            if site not in metadata or stamp > metadata[site][0]:
                metadata[site] = stamp, {
                    "id": site, "name": row[1].strip(), "brand": row[2].strip(),
                    "address": row[3].strip(), "suburb": row[4].strip(),
                    "postcode": row[6].strip(), "lat": lat, "lng": lng,
                }
            day = stamp.date()
            values = reports.setdefault((site, grade), {})
            previous = values.get(day)
            price = cents(row[10])
            if previous is None or stamp > previous[0]:
                values[day] = (stamp, price)
            elif stamp == previous[0] and price != previous[1]:
                # Reports have minute precision. Never guess their order.
                values[day] = (stamp, None)


def series(values: dict, days: list[date], coverage: set[date]) -> list:
    result = []
    last = None
    for day in days:
        if day not in coverage:
            last = None
        elif day in values:
            last = values[day]
        if last is None or (day - last[0].date()).days > MAX_AGE:
            result.append(None)
        else:
            result.append(last[1])
    return result


def build_market(metadata: dict, reports: dict, start: date, end: date) -> dict:
    days = [start + DAY * i for i in range((end - start).days + 1)]
    coverage = {d for values in reports.values() for d in values}
    stations = []
    for site, (_, info) in sorted(metadata.items()):
        prices = {
            grade: series(reports.get((site, grade), {}), days, coverage)
            for grade in GRADES.values()
        }
        if any(any(xs) for xs in prices.values()):
            stations.append({**info, "prices": prices})
    return {"start": start.isoformat(), "end": end.isoformat(), "stations": stations}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, default=ROOT / ".data" / "raw")
    parser.add_argument("--output", type=Path, default=ROOT / ".data" / "market.json")
    args = parser.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)
    metadata, reports = {}, {}
    for month in ARCHIVES:
        read_month(source_file(args.cache, month), month, metadata, reports)
    market = build_market(metadata, reports, START, END)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    temp = args.output.with_suffix(".tmp")
    temp.write_text(json.dumps(market, separators=(",", ":"), allow_nan=False), encoding="utf-8")
    temp.replace(args.output)
    print(f"{len(market['stations'])} stations, {START} to {END} AEST → {args.output}")


if __name__ == "__main__":
    main()
