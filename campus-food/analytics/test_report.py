import unittest

from report import build, peak, pearson


class ManagerReportTests(unittest.TestCase):
    def test_peak_uses_first_maximum_and_contiguous_onset(self):
        self.assertEqual(peak([4, 0, 4, 5, 5]), (3, 2))
        self.assertEqual(peak([5, 2, 5]), (0, 0))
        self.assertIsNone(peak([0, 0]))

    def test_pearson_signed_and_constant(self):
        self.assertAlmostEqual(pearson([1, 2, 3], [3, 2, 1]), -1)
        self.assertAlmostEqual(pearson([1, 2, 3], [2, 4, 6]), 1)
        self.assertIsNone(pearson([1, 1], [1, 2]))

    def test_report_covers_all_points_and_rules(self):
        report = build()
        self.assertEqual(report["threshold"], report["canteen"]["high"])
        self.assertEqual(
            set(report["points"]),
            {"entrance", "coffee", "buffet2", "buffet3", "rostics", "khlebnitsa", "doner"},
        )
        expected_dishes = {
            "entrance": 4,
            "coffee": 4,
            "buffet2": 3,
            "buffet3": 3,
            "rostics": 0,
            "khlebnitsa": 0,
            "doner": 0,
        }
        for point_id, view in report["points"].items():
            self.assertEqual(len(view["lags"]), 15)
            self.assertEqual(
                set(view["heat"]), {report["canteen"]["name"], view["name"]}
            )
            self.assertEqual(len(view["heat"][view["name"]]), 5)
            self.assertEqual(len(view["rules"]), 5)
            self.assertEqual(len(view["dishes"]), expected_dishes[point_id])
            for rule in view["rules"]:
                self.assertGreater(rule["date"], report["period"][1])
                self.assertGreaterEqual(rule["waste"], 0)
                self.assertEqual(rule["revenue"] > 0, rule["transfers"] > 0)


if __name__ == "__main__":
    unittest.main()
