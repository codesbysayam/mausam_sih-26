#!/usr/bin/env python3
"""Two-stage precipitation calibrator (occurrence + conditional log1p amount)."""

from __future__ import annotations

import math
from typing import Any, Dict, List, Optional, Tuple

from calibration import CALIBRATION_UNAVAILABLE, MINIMUM_SAMPLE_GATE


class PrecipitationCalibrator:
    """Separates wet-event occurrence probability from conditional rainfall amount.

    Missing observations (None) are strictly skipped — never filled with 0.0 mm.
    """

    def __init__(self, wet_threshold_mm: float = 0.2, min_samples: int = MINIMUM_SAMPLE_GATE) -> None:
        self.wet_threshold_mm = wet_threshold_mm
        self.min_samples = min_samples
        self.status: str = CALIBRATION_UNAVAILABLE
        self.log_scale_bias: Optional[float] = None
        self.occurrence_base_rate: Optional[float] = None
        self.sample_count: int = 0
        self.missing_skipped_count: int = 0

    def fit(self, forecast_mm: List[Optional[float]], observed_mm: List[Optional[float]]) -> Dict[str, Any]:
        pairs: List[Tuple[float, float]] = []
        skipped = 0
        for f, o in zip(forecast_mm, observed_mm):
            if f is None or o is None:
                skipped += 1
                continue
            pairs.append((max(0.0, f), max(0.0, o)))

        self.sample_count = len(pairs)
        self.missing_skipped_count = skipped
        if self.sample_count < self.min_samples:
            self.log_scale_bias = None
            self.occurrence_base_rate = None
            self.status = CALIBRATION_UNAVAILABLE
            return {
                "status": self.status,
                "sample_count": self.sample_count,
                "missing_skipped_count": self.missing_skipped_count,
            }

        wet_pairs = [(f, o) for f, o in pairs if f >= self.wet_threshold_mm and o >= self.wet_threshold_mm]
        self.occurrence_base_rate = round(
            sum(1 for _, o in pairs if o >= self.wet_threshold_mm) / self.sample_count, 4
        )
        if wet_pairs:
            self.log_scale_bias = round(
                sum(math.log1p(o) - math.log1p(f) for f, o in wet_pairs) / len(wet_pairs), 4
            )
        else:
            self.log_scale_bias = 0.0
        self.status = "SHADOW_READY"
        return {
            "status": self.status,
            "sample_count": self.sample_count,
            "missing_skipped_count": self.missing_skipped_count,
            "occurrence_base_rate": self.occurrence_base_rate,
            "log_scale_bias": self.log_scale_bias,
        }

    def predict_amount_mm(self, forecast_mm: Optional[float]) -> Optional[float]:
        if forecast_mm is None or self.log_scale_bias is None or self.status == CALIBRATION_UNAVAILABLE:
            return forecast_mm
        if forecast_mm < self.wet_threshold_mm:
            return forecast_mm
        return round(max(0.0, math.expm1(math.log1p(forecast_mm) + self.log_scale_bias)), 3)
