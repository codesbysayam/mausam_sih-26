#!/usr/bin/env python3
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from analytics.drift_monitor import check_mae_drift
from calibration.cloud_fraction_calibrator import CloudFractionCalibrator
from calibration.precipitation_calibrator import PrecipitationCalibrator
from calibration.radar_qpe_calibrator import RadarQPECalibrator
from calibration.surface_calibrator import SurfaceCalibrator
from registry.artifact_manifest import ArtifactManifest, CURRENT_SCHEMA_VERSION
from registry.model_registry import ModelRegistry


class TestArtifactCompatibilityAndGates(unittest.TestCase):
    def test_under_sampled_calibrators_return_unavailable(self):
        surf = SurfaceCalibrator()
        res = surf.fit([20.0] * 10, [21.0] * 10)
        self.assertEqual(res["status"], "CALIBRATION NOT AVAILABLE")
        self.assertEqual(surf.predict(20.0), 20.0)

        rain = PrecipitationCalibrator()
        r_res = rain.fit([1.0, None], [2.0, 3.0])
        self.assertEqual(r_res["status"], "CALIBRATION NOT AVAILABLE")
        self.assertEqual(r_res["missing_skipped_count"], 1)

        cloud = CloudFractionCalibrator(deck="low")
        c_res = cloud.fit([50.0] * 5, [60.0] * 5)
        self.assertEqual(c_res["status"], "CALIBRATION NOT AVAILABLE")

    def test_radar_qpe_blocks_raster_tiles(self):
        res = RadarQPECalibrator.validate_training_source({
            "product_type": "RASTER_RADAR_MOSAIC",
            "raw_dbz_available": False,
            "gauge_pairs_available": True,
        })
        self.assertFalse(res["allowed"])
        self.assertEqual(res["status"], "CALIBRATION NOT AVAILABLE")

    def test_registry_schema_shadow_mode_and_rollback(self):
        reg = ModelRegistry()
        bad = ArtifactManifest("a0", "conditions", "bias", "1.0", "0.9.0", "2026-12-27T00:00Z", 1200, 1000, baseline_mae=2.0, calibrated_mae=1.5)
        with self.assertRaises(ValueError):
            reg.register(bad)

        m1 = ArtifactManifest("a1", "conditions", "bias", "1.0", CURRENT_SCHEMA_VERSION, "2026-12-27T00:00Z", 1200, 1000, baseline_mae=2.0, calibrated_mae=1.7)
        m2 = ArtifactManifest("a2", "conditions", "bias", "1.1", CURRENT_SCHEMA_VERSION, "2026-12-27T01:00Z", 1500, 1000, baseline_mae=2.0, calibrated_mae=1.5)
        reg.register(m1)
        reg.register(m2)
        p1 = reg.promote("a1")
        self.assertEqual(p1.deployment_mode, "ACTIVE_CALIBRATED")
        p2 = reg.promote("a2")
        self.assertEqual(p2.rollback_target_artifact_id, "a1")
        restored = reg.rollback("conditions")
        self.assertIsNotNone(restored)
        self.assertEqual(restored.artifact_id, "a1")

    def test_drift_monitor_flags_degradation(self):
        res = check_mae_drift(1.0, [1.5, -1.4, 1.6])
        self.assertTrue(res["drift_detected"])


if __name__ == "__main__":
    unittest.main()
