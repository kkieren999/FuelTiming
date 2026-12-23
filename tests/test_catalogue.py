"""Offline checks for the Queensland catalogue and its source filters."""
import csv
import gzip
import json
import unittest
from collections import Counter
from tempfile import TemporaryDirectory
from pathlib import Path

from scripts.import_catalogue import FUELS, catalogue
from scripts.import_qld import HEADER, ROOT


def report(site="21", fuel="e10", price="1779", state="QLD",
           lat="-20.7", name="Example", stamp="1/01/2025 16:00"):
    return [site, name, "Independent", "Test Road", "Mount Isa", state,
            "4825", lat, "139.49", fuel, price, stamp]


class CatalogueTest(unittest.TestCase):
    def parse(self, rows):
        with TemporaryDirectory() as folder:
            path = Path(folder) / "2025-01.csv"
            with path.open("w", encoding="utf-8-sig", newline="") as file:
                writer = csv.writer(file)
                writer.writerow([col.replace("_", " ") for col in HEADER])
                writer.writerows(rows)
            return catalogue({"2025-01": path})

    def test_out_of_order_reports_and_valid_location(self):
        sites = self.parse([
            report(fuel="OPAL", name="New", stamp="2/01/2025 04:00"),
            report(fuel="PULP 95/96 RON", lat="NaN", stamp="2/01/2025 05:00"),
            report(), report(), report(fuel="Diesel", price="9999"),
            report(site="22", state="NSW"), report(site="23", lat="-33.3"),
            report(site="24", lat=""), report(site="25", price="9999"),
            report(site="26", price="9998"), report(site="27", price="1"),
            report(site="28", price="none"),
        ])
        self.assertEqual(len(sites), 1)
        self.assertEqual(sites[0]["name"], "New")
        self.assertEqual(sites[0]["lat"], -20.7)
        self.assertEqual(sites[0]["fuels"], ["E10", "P95", "Opal"])
        self.assertNotIn("prices", sites[0])

    def test_unknown_grade_and_wrong_local_month_rejected(self):
        with self.assertRaisesRegex(ValueError, "unmapped fuel"):
            self.parse([report(fuel="future grade")])
        with self.assertRaisesRegex(ValueError, "local month"):
            self.parse([report(stamp="31/01/2025 14:00")])

    def test_packaged_catalogue_retains_brisbane_and_covers_all_grades(self):
        sites = json.loads((ROOT / "data/queensland.json").read_text(encoding="utf-8"))
        by_id = {s["id"]: s for s in sites}
        self.assertEqual(len(by_id), 1825)
        self.assertEqual([s["id"] for s in sites], sorted(by_id))
        counts = Counter()
        for site in sites:
            self.assertTrue(site["name"] and site["suburb"] and site["fuels"])
            self.assertTrue(-29.25 <= site["lat"] <= -9 and 137.95 <= site["lng"] <= 153.7)
            self.assertEqual(site["fuels"], [g for g in FUELS.values() if g in site["fuels"]])
            counts.update(site["fuels"])
        self.assertEqual(counts, {
            "E10": 1016, "U91": 1630, "P95": 998, "P98": 1336, "Diesel": 1117,
            "PremiumDiesel": 1019, "LPG": 126, "E85": 49, "Opal": 3,
        })
        with gzip.open(ROOT / "data/brisbane.json.gz", "rt", encoding="utf-8") as file:
            for old in json.load(file)["stations"]:
                for grade, values in old["prices"].items():
                    self.assertEqual(grade in by_id[old["id"]]["fuels"], any(values))
