"""Importer contract tests. No downloads or third-party packages required."""
import csv
import unittest
from datetime import date, datetime
from pathlib import Path
from tempfile import TemporaryDirectory

from scripts.import_qld import (
    ARCHIVES, DAY, END, HEADER, MAX_AGE, START, build_market, cents, read_month,
    series, source_file,
)


def report(stamp, price, fuel="e10", lat="-27.5", site="101"):
    return [site, "Example", "Example", "1 Example Road", "Brisbane", "QLD",
            "4000", lat, "153.09", fuel, price, stamp]


class ImportTest(unittest.TestCase):
    def setUp(self):
        root = TemporaryDirectory()
        self.addCleanup(root.cleanup)
        self.cache = Path(root.name)

    def parse(self, rows):
        path = self.cache / "month.csv"
        with path.open("w", encoding="utf-8-sig", newline="") as f:
            out = csv.writer(f)
            out.writerow([c.replace("_", " ") for c in HEADER])
            out.writerows(rows)
        info, reports = {}, {}
        read_month(path, "2025-01", info, reports)
        return build_market(info, reports, START, START + DAY * 2)["stations"]

    def test_local_midnight_sorted_by_time_not_file_order(self):
        rows = [
            report("1/01/2025 14:00", "1749"),  # 2 Jan in Brisbane
            report("1/01/2025 13:59", "1799"),
            report("31/12/2024 14:00", "1809"),  # 1 Jan in Brisbane
            report("1/01/2025 14:00", "1749"),  # duplicate
            report("2/01/2025 14:01", "1859", "Unleaded"),
            report("2/01/2025 14:01", "1001", "Diesel", site="102"),
            report("2/01/2025 14:01", "1800", lat="-26", site="103"),
        ]
        stations = self.parse(rows)
        self.assertEqual(len(stations), 1)
        self.assertEqual(stations[0]["id"], "101")
        self.assertEqual(stations[0]["prices"]["E10"], [179.9, 174.9, 174.9])
        self.assertEqual(stations[0]["prices"]["U91"], [None, None, 185.9])

    def test_conflict_and_empty_tank_invalidate_previous_quote(self):
        rows = [
            report("01/01/2025 00:00", "1689"),
            report("02/01/2025 00:00", "1709"),
            report("02/01/2025 00:00", "1739"),
            report("03/01/2025 00:00", "9999"),
        ]
        self.assertEqual(self.parse(rows)[0]["prices"]["E10"], [168.9, None, None])
        rows.append(report("02/01/2025 03:00", "1789"))
        self.assertEqual(self.parse(rows)[0]["prices"]["E10"], [168.9, 178.9, None])

    def test_carry_forward_ends_at_stale_or_uncovered_day(self):
        days = [START + DAY * i for i in range(MAX_AGE + 2)]
        values = {START: (datetime(2025, 1, 1), 170.9)}
        self.assertEqual(series(values, days, set(days))[-2:], [170.9, None])
        self.assertEqual(series(values, days, set(days) - {days[1]})[:3], [170.9, None, None])

    def test_bad_prices_and_wrong_local_month(self):
        for value in ["0", "17", "1O9", "", "9999", "4408"]:
            self.assertIsNone(cents(value))
        with self.assertRaisesRegex(ValueError, "local month"):
            self.parse([report("31/01/2025 14:00", "1800")])

    def test_truncated_source_rejected(self):
        (self.cache / "2025-01.csv").write_bytes(b"partial")
        with self.assertRaisesRegex(ValueError, "Checksum"):
            source_file(self.cache, "2025-01")

    def test_months_cover_the_entire_window(self):
        months = {(START + i * DAY).strftime("%Y-%m") for i in range((END - START).days + 1)}
        self.assertEqual(set(ARCHIVES), months)
