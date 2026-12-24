"""Download official monthly QLD fuel price CSVs, verify cache with SHA-256.

The first download records a source manifest. Subsequent runs refuse changed bytes.
The CKAN resource metadata is not necessarily a cryptographic checksum.
"""
import argparse
import calendar
from concurrent.futures import ThreadPoolExecutor, as_completed
import hashlib
import json
from pathlib import Path
import re
import time
from urllib.request import urlopen

DATASETS = ("fuel-price-reporting-2019-2022", "fuel-price-reporting",
            "fuel-price-reporting-2024", "fuel-price-reporting-2025",
            "fuel-price-reporting-2026")
BASE = "https://www.data.qld.gov.au/api/3/action/package_show?id="
MONTH_RE = re.compile(r"\b(" + "|".join(calendar.month_name[1:]) + r")\s+(20\d{2})\b", re.I)

def sha256(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()

def read_metadata(slug, cache):
    path = cache / (slug + ".json")
    if not path.exists():
        with urlopen(BASE + slug, timeout=60) as response:
            obj = json.load(response)
        if not obj["success"]:
            raise ValueError(slug)
        path.write_text(json.dumps(obj["result"]), encoding="utf-8")
    return json.loads(path.read_text(encoding="utf-8"))

def collect(cache, start, end):
    out = {}
    for slug in DATASETS:
        for resource in read_metadata(slug, cache)["resources"]:
            if resource.get("format", "").lower() != "csv":
                continue
            m = MONTH_RE.search(resource["name"])
            if not m:
                raise ValueError("Unrecognized CSV name: " + resource["name"])
            month = f"{m[2]}-{list(calendar.month_name).index(m[1].title()):02d}"
            if not start <= month <= end:
                continue
            if month in out:
                raise ValueError("Duplicate resource for " + month)
            out[month] = {"month": month, "dataset": slug, "resource_id": resource["id"],
                          "name": resource["name"], "url": resource["url"]}
    expected = [f"{y}-{m:02d}" for y in range(int(start[:4]), int(end[:4])+1)
                for m in range(1,13) if start <= f"{y}-{m:02d}" <= end]
    if sorted(out) != expected:
        raise ValueError(f"Missing months: {sorted(set(expected)-set(out))}")
    return out

def download(entry, raw, known):
    month = entry["month"]
    path, tmp = raw / (month+".csv"), raw / (month+".part")
    if not entry["url"].startswith("https://www.data.qld.gov.au/"):
        raise ValueError("Unexpected download host")
    prior = known.get(month)
    if prior and prior["resource_id"] != entry["resource_id"]:
        raise ValueError("Resource identity changed for "+month)
    if not path.exists():
        for attempt in range(3):
            try:
                with urlopen(entry["url"], timeout=90) as response, tmp.open("wb") as f:
                    length=response.headers.get("Content-Length")
                    count=0
                    while b := response.read(1024*1024):
                        f.write(b);count+=len(b)
                    if length and count!=int(length):
                        raise ValueError("Incomplete response for "+month)
                # Fail closed if the server returned an HTML error or a partial file header.
                with tmp.open("rb") as f:
                    header = f.readline().lower()
                    if b"siteid" not in header or b"price" not in header:
                        raise ValueError(f"Not a price CSV: {month}: {header[:100]!r}")
                if prior and sha256(tmp) != prior["sha256"]:
                    raise ValueError("Checksum changed for "+month)
                tmp.replace(path)
                break
            except Exception:
                tmp.unlink(missing_ok=True)
                if attempt == 2:
                    raise
                time.sleep(2**attempt)
    digest = sha256(path)
    if prior and digest != prior["sha256"]:
        raise ValueError("Checksum changed for "+month)
    return {**entry, "bytes": path.stat().st_size, "sha256": digest}

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--cache", type=Path, default=Path(".data/phase1"))
    p.add_argument("--start",default="2019-01")
    p.add_argument("--end",default="2026-11")
    p.add_argument("--workers",type=int,default=6)
    p.add_argument("--lockfile",type=Path,default=Path(__file__).parent/"results"/"source-manifest.json",
                   help="Pinned source hashes distributed with this research")
    args=p.parse_args()
    args.cache.mkdir(parents=True,exist_ok=True)
    raw=args.cache/"raw"; raw.mkdir(exist_ok=True)
    manifest=args.cache/"manifest.json"
    known={x["month"]:x for x in json.loads(manifest.read_text())} if manifest.exists() else {}
    locked={x["month"]:x for x in json.loads(args.lockfile.read_text())} if args.lockfile.exists() else {}
    for m,k in known.items():
        if m in locked and (k["sha256"],k["resource_id"])!=(locked[m]["sha256"],locked[m]["resource_id"]):
            raise ValueError("Cache manifest disagrees with pinned source: "+m)
    entries=collect(args.cache,args.start,args.end)
    failures={}
    expected={**known,**locked}
    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        fs={pool.submit(download,e,raw,expected):m for m,e in entries.items()}
        for f in as_completed(fs):
            m=fs[f]
            try:
                known[m]=f.result()
                temp=manifest.with_suffix(".tmp")
                temp.write_text(json.dumps([known[k] for k in sorted(known)],indent=2)+"\n")
                temp.replace(manifest)
                print(m,"OK",known[m]["bytes"],flush=True)
            except Exception as exc:
                failures[m]=str(exc)
                print(m,"FAILED",exc,flush=True)
    if failures:
        raise SystemExit(f"Incomplete archive: {failures}")

if __name__=="__main__":
    main()
