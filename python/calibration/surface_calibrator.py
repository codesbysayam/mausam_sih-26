#!/usr/bin/env python3
"""Additive bias-correction calibrator for 2m surface parameters (min 1,000 pairs)."""

from __future__ import annotations

from typing import Any, Dict, List, Optional, Tuple

from calibration import CALIBRATION_UNAVAILABLE, MINIMUM_SAMPLE_GATE


class SurfaceCalibrator:
    """Fits per-variable mean bias correction only when >= 1,000 valid pairs exist."""

    def __init__(self, min_samples: int = MINIMUM_SAMPLE_GATE) -> None:
        self.min_samples = min_samples
        self.bias_offset: Optional[float] = None
        self.sample_count: int = 0
        self.status: str = CALIBRATION_UNAVAILABLE

    def fit(self, forecasts: List[Optional[float]], observations: List[Optional[float]]) -> Dict[str, Any]:
        pairs: List[Tuple[float, float]] = [
            (f, o) for f, o in zip(forecasts, observations) if f is not None and o is not None
        ]
        self.sample_count = len(pairs)
        if self.sample_count < self.min_samples:
            self.bias_offset = None
            self.status = CALIBRATION_UNAVAILABLE
            return {"status": self.status, "sample_count": self.sample_count, "bias_offset": None}
        self.bias_offset = round(sum(o - f for f, o in pairs) / self.sample_count, 4)
        self.status = "SHADOW_READY"
        return {"status": self.status, "sample_count": self.sample_count, "bias_offset": self.bias_offset}

    def predict(self, forecast: Optional[float]) -> Optional[float]:
        if forecast is None or self.bias_offset is None or self.status == CALIBRATION_UNAVAILABLE:
            return forecast
        return round(forecast + self.bias_offset, 3)
