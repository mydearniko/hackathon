import json
import unittest
from datetime import date

from report import CANTEEN, ROOT, build, peak, pearson


class ManagerReportTests(unittest.TestCase):
    def test_peak_uses_first_maximum_and_contiguous_onset(self):
        self.assertEqual(peak([4, 0, 4, 5, 5]), (3, 2))
        self.assertEqual(peak([5, 2, 5]), (0, 0))
        self.assertIsNone(peak([0, 0]))

    def test_pearson_signed_and_constant(self):
        self.assertAlmostEqual(pearson([1, 2, 3], [3, 2, 1]), -1)
        self.assertAlmostEqual(pearson([1, 2, 3], [2, 4, 6]), 1)
        self.assertIsNone(pearson([1, 1], [1, 2]))

    def test_web_snapshot_matches_archive(self):
        report = build()
        snapshot = json.loads((ROOT / "src/data/manager-report.json").read_text())
        self.assertEqual(snapshot, report)
        for cafe, view in report["cafes"].items():
            self.assertEqual(len(view["lags"]), 15)
            self.assertEqual(set(view["heat"]), {CANTEEN, cafe})
            self.assertEqual(len(view["heat"][cafe]), 5)
            self.assertEqual(view["medianLag"], 15)
            self.assertTrue(all(abs(r["delta"] - (r["high"] - r["other"])) < 1e-10
                                for r in view["dishes"]))
        self.assertEqual(len(report["rules"]), 5)
        for i, rule in enumerate(report["rules"]):
            self.assertEqual(date.fromisoformat(rule["date"]).weekday(), i)
            self.assertGreater(rule["date"], report["period"][1])
            self.assertGreaterEqual(rule["waste"], 0)
            self.assertEqual(rule["revenue"] > 0, rule["transfers"] > 0)


if __name__ == "__main__":
    unittest.main()
