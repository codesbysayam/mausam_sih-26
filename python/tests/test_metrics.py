#!/usr/bin/env python3
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from analytics.forecast_verification import ForecastVerificationEngine
from analytics.reliability import compute_reliability_curve
from calibration.wind_vector_calibrator import speed_dir_to_uv, uv_to_speed_dir


class TestVerificationMetrics(unittest.TestCase):
    def test_circular_wind_direction_wraps_around_360(self):
        self.assertAlmostEqual(
            ForecastVerificationEngine.circular_direction_error_deg(355.0, 5.0), 10.0
        )
        self.assertAlmostEqual(
            ForecastVerificationEngine.circular_direction_mae_deg([355.0, 10.0], [5.0, 350.0]), 15.0
        )

    def test_wind_vector_rmse_and_uv_roundtrip(self):
        u, v = speed_dir_to_uv(20.0, 270.0)
        spd, dr = uv_to_speed_dir(u, v)
        self.assertAlmostEqual(spd, 20.0, places=3)
        self.assertAlmostEqual(dr, 270.0, places=3)
        vrmse = ForecastVerificationEngine.wind_vector_rmse([3.0], [4.0], [0.0], [0.0])
        self.assertAlmostEqual(vrmse, 5.0, places=3)

    def test_rain_thresholds_skip_missing(self):
        res = ForecastVerificationEngine.verify_rain_thresholds(
            [0.0, 12.0, None, 30.0],
            [0.0, 15.0, 20.0, 28.0],
        )
        self.assertEqual(res["valid_pair_count"], 3)
        self.assertEqual(res["missing_preserved_count"], 1)
        self.assertEqual(res["thresholds"]["10mm"]["hits"], 2)

    def test_cloud_fraction_and_fss(self):
        res = ForecastVerificationEngine.verify_cloud_fraction([80.0, 20.0], [90.0, 10.0])
        self.assertAlmostEqual(res["mae_pp"], 10.0, places=2)
        self.assertIsNotNone(res["brier_gt_50"])
        fss = ForecastVerificationEngine.fractions_skill_score([[0, 2], [0, 2]], [[0, 2], [0, 2]], threshold=1.0, neighborhood=3)
        self.assertAlmostEqual(fss, 1.0, places=4)

    def test_reliability_curve_bins(self):
        curve = compute_reliability_curve([0.1, 0.9, None], [0, 1, 1], bins=5)
        self.assertEqual(curve["sample_count"], 2)
        self.assertEqual(len(curve["bins"]), 5)


if __name__ == "__main__":
    unittest.main()
