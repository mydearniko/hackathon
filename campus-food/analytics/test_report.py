import json
import unittest
from datetime import date

from report import CANTEEN, ROOT, VENUES, build, peak, pearson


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
        self.assertEqual(set(report["venues"]), set(VENUES) - {CANTEEN})
        for venue, view in report["venues"].items():
            self.assertEqual(view["name"], VENUES[venue]["name"])
            self.assertEqual(view["synthetic"], VENUES[venue].get("synthetic", False))
            self.assertEqual(bool(view["dishes"]), not view["synthetic"])
            self.assertEqual(len(view["lags"]), 15)
            self.assertEqual(set(view["heat"]), {report["reference"], view["name"]})
            self.assertEqual(len(view["heat"][view["name"]]), 5)
            self.assertTrue(all(abs(r["delta"] - (r["high"] - r["other"])) < 1e-10
                                for r in view["dishes"]))
        self.assertEqual(report["venues"]["coffee"]["medianLag"], 15)
        self.assertEqual(report["venues"]["buffet2"]["medianLag"], -15)
        for key in ("coffee", "entrance"):
            self.assertNotIn(VENUES[key]["csvName"], json.dumps(report, ensure_ascii=False))
        self.assertEqual(len(report["rules"]), 5)
        for i, rule in enumerate(report["rules"]):
            self.assertEqual(date.fromisoformat(rule["date"]).weekday(), i)
            self.assertGreater(rule["date"], report["period"][1])
            self.assertGreaterEqual(rule["waste"], 0)
            self.assertEqual(rule["revenue"] > 0, rule["transfers"] > 0)
        self.assertTrue(any(rule.get("venue") == VENUES["buffet3"]["name"] for rule in report["rules"]))


if __name__ == "__main__":
    unittest.main()
