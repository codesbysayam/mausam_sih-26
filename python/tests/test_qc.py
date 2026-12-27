#!/usr/bin/env python3
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from ingestion.forecast_processor import ForecastProcessor
from quality.observation_qc import normalize_station_pressure_to_mslp, validate_observation_record


class TestObservationQC(unittest.TestCase):
    def test_missing_precip_is_preserved_never_zero(self):
        result = validate_observation_record({"temperature": 25.0, "humidity": 65.0, "precipitation_mm": None})
        self.assertTrue(result["missing_precip_preserved"])
        self.assertEqual(result["parameter_flags"]["precipitation_mm"], "MISSING")

    def test_station_pressure_without_elevation_rejected(self):
        result = validate_observation_record({
            "temperature": 25.0,
            "pressure_hpa": 950.0,
            "pressure_type": "STATION",
            "elevation_m": None,
        })
        self.assertEqual(result["overall_status"], "REJECTED")
        self.assertEqual(result["parameter_flags"]["pressure_normalization"], "ERRONEOUS")

    def test_mslp_normalization_requires_altitude_and_temp(self):
        self.assertIsNone(normalize_station_pressure_to_mslp(950.0, None, 25.0))
        mslp = normalize_station_pressure_to_mslp(950.0, 500.0, 20.0)
        self.assertIsNotNone(mslp)
        self.assertGreater(mslp, 950.0)

    def test_forecast_processor_preserves_none(self):
        parsed = ForecastProcessor.process_open_meteo_forecast({
            "hourly": {
                "time": ["2026-12-27T00:00"],
                "temperature_2m": [None],
                "precipitation": [None],
                "weather_code": [None],
            }
        })
        pt = parsed["hourly"][0]
        self.assertIsNone(pt["temperature_c"])
        self.assertIsNone(pt["precipitation_mm"])
        self.assertIsNone(pt["weather_code"])
        self.assertEqual(pt["condition_text"], "Unavailable")


if __name__ == "__main__":
    unittest.main()
