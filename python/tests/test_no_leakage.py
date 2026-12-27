#!/usr/bin/env python3
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from quality.forecast_observation_collocation import (
    MatchedForecastObservationPair,
    assert_no_leakage,
    rolling_origin_split,
    station_holdout_split,
)


class TestNoLeakage(unittest.TestCase):
    def _sample_pairs(self):
        return [
            MatchedForecastObservationPair("STN_A", "2026-12-01T00:00Z", "2026-12-01T06:00Z", 6, 20.0, 20.5, "conditions", "temperature_2m"),
            MatchedForecastObservationPair("STN_B", "2026-12-01T00:00Z", "2026-12-02T06:00Z", 6, 21.0, 21.2, "conditions", "temperature_2m"),
            MatchedForecastObservationPair("STN_C", "2026-12-03T00:00Z", "2026-12-03T06:00Z", 6, 22.0, 22.1, "conditions", "temperature_2m"),
        ]

    def test_rolling_origin_split_has_no_temporal_leakage(self):
        train, eval_set = rolling_origin_split(self._sample_pairs(), "2026-12-02T06:00Z", "2026-12-03T00:00Z")
        self.assertEqual(len(train), 2)
        self.assertEqual(len(eval_set), 1)
        assert_no_leakage(train, eval_set, mode="temporal")

    def test_rolling_origin_rejects_overlapping_window(self):
        with self.assertRaises(ValueError):
            rolling_origin_split(self._sample_pairs(), "2026-12-02T06:00Z", "2026-12-02T06:00Z")

    def test_station_holdout_split_isolates_stations(self):
        train, eval_set = station_holdout_split(self._sample_pairs(), ["STN_C"])
        assert_no_leakage(train, eval_set, mode="station")

    def test_assert_no_leakage_catches_overlap(self):
        pairs = self._sample_pairs()
        with self.assertRaises(AssertionError):
            assert_no_leakage(pairs[:2], pairs[1:], mode="temporal")


if __name__ == "__main__":
    unittest.main()
