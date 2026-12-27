#!/usr/bin/env python3
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from analytics.promotion_gate import evaluate_promotion_gate
from ingestion.open_meteo_archive_client import (
    build_historical_forecast_url,
    build_previous_runs_url,
    build_single_run_url,
    parse_single_run_records,
)


class TestArchiveAndPromotionGate(unittest.TestCase):
    def test_open_meteo_archive_urls_preserve_distinct_models(self):
        ecmwf_url = build_historical_forecast_url(
            "open_meteo_ecmwf_ifs", 22.5726, 88.3639, "2026-01-01", "2026-01-31", ["temperature_2m"]
        )
        gfs_url = build_single_run_url(
            "open_meteo_gfs", 22.5726, 88.3639, "2026-01-01T00:00Z", ["temperature_2m"]
        )
        prev_url = build_previous_runs_url(
            "open_meteo_best_match", 22.5726, 88.3639, "2026-01-01", "2026-01-31", "temperature_2m", 1
        )
        self.assertIn("models=ecmwf_ifs025", ecmwf_url)
        self.assertIn("models=gfs_seamless", gfs_url)
        self.assertIn("models=best_match", prev_url)
        with self.assertRaises(ValueError):
            build_historical_forecast_url(
                "google_weather_api", 22.5726, 88.3639, "2026-01-01", "2026-01-31", ["temperature_2m"]
            )

    def test_single_run_parser_preserves_run_lead_and_none(self):
        payload = {
            "latitude": 22.5726,
            "longitude": 88.3639,
            "elevation": 9.0,
            "hourly": {
                "time": ["2026-12-27T00:00", "2026-12-27T06:00"],
                "precipitation": [2.4, None],
            },
        }
        records = parse_single_run_records(
            payload, "open_meteo_ecmwf_ifs", "2026-12-27T00:00Z", "precipitation", "mm", "https://example.invalid"
        )
        self.assertEqual(records[0]["leadHours"], 0.0)
        self.assertEqual(records[1]["leadHours"], 6.0)
        self.assertEqual(records[0]["value"], 2.4)
        self.assertIsNone(records[1]["value"])
        self.assertIn("MISSING_VALUE", records[1]["qualityFlags"])

    def test_promotion_gate_enforces_sample_size_ci_and_critical_event_guard(self):
        small = evaluate_promotion_gate(
            "open_meteo_ecmwf_ifs", "ecmwf_ifs025", "temperature_2m", "0-24h", "west_bengal",
            "bias", "1.0.0", "2026-12-27T00:00Z", {"start": "2025-01-01", "end": "2025-12-31"},
            {"start": "2026-01-01", "end": "2026-06-30"}, 5, [2.0] * 100, [1.5] * 100,
        )
        self.assertEqual(small["status"], "NOT_ENOUGH_DATA")
        self.assertIsNone(small["skillScoreCi95"])

        approved = evaluate_promotion_gate(
            "open_meteo_ecmwf_ifs", "ecmwf_ifs025", "temperature_2m", "0-24h", "west_bengal",
            "bias", "1.0.0", "2026-12-27T00:00Z", {"start": "2025-01-01", "end": "2025-12-31"},
            {"start": "2026-01-01", "end": "2026-06-30"}, 12, [2.0] * 1200, [1.4] * 1200,
        )
        self.assertEqual(approved["status"], "APPROVED")
        self.assertGreater(approved["skillScore"], 0)
        self.assertGreater(approved["skillScoreCi95"][0], 0)
        self.assertEqual(len(approved["checksum"]), 16)

        regressed = evaluate_promotion_gate(
            "open_meteo_gfs", "gfs_seamless", "temperature_2m", "0-24h", "west_bengal",
            "bias", "1.0.0", "2026-12-27T00:00Z", {"start": "2025-01-01", "end": "2025-12-31"},
            {"start": "2026-01-01", "end": "2026-06-30"}, 12, [2.0] * 1200, [1.4] * 1200,
            critical_event_regressed=True,
        )
        self.assertEqual(regressed["status"], "ROLLED_BACK")

    def test_raw_forecast_schema_immutability_and_jsonl_dedup(self):
        from dataclasses import FrozenInstanceError
        from pathlib import Path
        import tempfile
        from registry.raw_forecast_schema import RawForecastRecord, append_raw_forecast_jsonl

        rec = RawForecastRecord(
            source_id="open_meteo_ecmwf_ifs",
            provider="Open-Meteo",
            model_id="ecmwf_ifs025",
            product_id="open_meteo_ecmwf_ifs",
            model_run=None,
            issued_at=None,
            valid_at="2026-12-27T06:00:00Z",
            lead_hours=6.0,
            latitude=22.5726,
            longitude=88.3639,
            variable="temperature_2m",
            value=None,
            unit="°C",
            fetched_at="2026-12-27T00:05:00Z",
            source_url="https://api.open-meteo.com/v1/forecast?models=ecmwf_ifs025",
            quality_flags=("RAW_UPSTREAM",),
        )
        self.assertIn("MISSING_VALUE", rec.quality_flags)
        self.assertEqual(len(rec.checksum()), 64)
        with self.assertRaises(FrozenInstanceError):
            rec.value = 12.0  # type: ignore[misc]
        with self.assertRaises(ValueError):
            RawForecastRecord(
                source_id="open_meteo_ecmwf_ifs",
                provider="Open-Meteo",
                model_id="ecmwf_ifs025",
                product_id="open_meteo_ecmwf_ifs",
                model_run=None,
                issued_at=None,
                valid_at="2026-12-27T06:00:00Z",
                lead_hours=6.0,
                latitude=22.5726,
                longitude=88.3639,
                variable="temperature_2m",
                value=float("nan"),
                unit="°C",
                fetched_at="2026-12-27T00:05:00Z",
                source_url="https://example.invalid",
            )

        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "raw.jsonl"
            self.assertEqual(append_raw_forecast_jsonl(out, [rec, rec]), 1)
            self.assertEqual(append_raw_forecast_jsonl(out, [rec]), 0)


if __name__ == "__main__":
    unittest.main()
