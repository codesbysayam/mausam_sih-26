#!/usr/bin/env python3
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from calibration.aws_surface_pipeline import (
    PerSourceSurfaceBiasPipeline,
    preprocess_aws_series,
)
from registry.artifact_manifest import ArtifactManifest, CURRENT_SCHEMA_VERSION
from registry.model_registry import ModelRegistry


class TestAWSSurfacePipeline(unittest.TestCase):
    def test_station_pressure_normalized_only_with_elevation_and_temp(self):
        records = [
            {
                "station_id": "AWS_1",
                "valid_time": "2026-12-27T00:00Z",
                "temperature": 22.0,
                "humidity": 65.0,
                "pressure_hpa": 950.0,
                "pressure_type": "STATION",
                "elevation_m": 500.0,
            },
            {
                "station_id": "AWS_2",
                "valid_time": "2026-12-27T00:00Z",
                "temperature": 22.0,
                "humidity": 65.0,
                "pressure_hpa": 950.0,
                "pressure_type": "STATION",
                "elevation_m": None,
            },
        ]
        out = preprocess_aws_series(records)
        by_id = {o.station_id: o for o in out}
        self.assertEqual(by_id["AWS_1"].pressure_source, "NORMALIZED_FROM_STATION")
        self.assertGreater(by_id["AWS_1"].mslp_hpa, 950.0)
        self.assertEqual(by_id["AWS_2"].qc_status, "REJECTED")
        self.assertIsNone(by_id["AWS_2"].mslp_hpa)

    def test_temporal_spike_flags_suspect(self):
        records = [
            {"station_id": "AWS_1", "valid_time": "2026-12-27T00:00Z", "temperature": 20.0, "humidity": 60.0, "pressure_hpa": 1012.0},
            {"station_id": "AWS_1", "valid_time": "2026-12-27T01:00Z", "temperature": 35.0, "humidity": 60.0, "pressure_hpa": 1012.0},
        ]
        out = preprocess_aws_series(records)
        self.assertEqual(out[0].qc_status, "VERIFIED_ACCURATE")
        self.assertEqual(out[1].qc_status, "SUSPECT")

    def test_per_source_bias_pipeline_isolates_ecmwf_from_gfs(self):
        obs_records = [
            {
                "station_id": f"AWS_{i % 5}",
                "valid_time": f"2026-12-{(i // 24) + 1:02d}T{i % 24:02d}:00Z",
                "temperature": 25.0,
                "humidity": 60.0,
                "pressure_hpa": 1010.0,
            }
            for i in range(1050)
        ]
        # Avoid temporal spike across same-value series
        preprocessed = preprocess_aws_series(obs_records)
        pipeline = PerSourceSurfaceBiasPipeline(min_samples=1000)
        ecmwf_fc = [27.0] * len(preprocessed)
        fit_res = pipeline.fit_variable("open_meteo_ecmwf_ifs", "temperature_c", ecmwf_fc, preprocessed)
        self.assertEqual(fit_res["status"], "SHADOW_READY")
        self.assertAlmostEqual(fit_res["bias_offset"], -2.0, places=2)

        ecmwf_pred = pipeline.predict("open_meteo_ecmwf_ifs", "temperature_c", 27.0)
        gfs_pred = pipeline.predict("open_meteo_gfs", "temperature_c", 27.0)
        self.assertEqual(ecmwf_pred["value"], 25.0)
        self.assertEqual(gfs_pred["calibration_status"], "CALIBRATION NOT AVAILABLE")
        self.assertEqual(gfs_pred["value"], 27.0)

        with self.assertRaises(PermissionError):
            pipeline.fit_variable("google_weather_api", "temperature_c", ecmwf_fc, preprocessed)

    def test_registry_isolates_promotion_and_rollback_per_source(self):
        reg = ModelRegistry()
        e1 = ArtifactManifest("e1", "conditions", "bias", "1.0", CURRENT_SCHEMA_VERSION, "2026-12-27T00:00Z", 1200, 1000, baseline_mae=2.0, calibrated_mae=1.5, source_id="open_meteo_ecmwf_ifs")
        g1 = ArtifactManifest("g1", "conditions", "bias", "1.0", CURRENT_SCHEMA_VERSION, "2026-12-27T00:00Z", 1200, 1000, baseline_mae=2.5, calibrated_mae=1.8, source_id="open_meteo_gfs")
        reg.register(e1)
        reg.register(g1)
        reg.promote("e1")
        reg.promote("g1")
        self.assertIsNone(reg.rollback("conditions", source_id="open_meteo_ecmwf_ifs"))
        # Rolling back ECMWF leaves GFS active
        self.assertEqual(reg._active_by_source_layer.get(("open_meteo_gfs", "conditions")), "g1")


if __name__ == "__main__":
    unittest.main()
