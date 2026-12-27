#!/usr/bin/env python3
"""Bounded 0–100% cloud-fraction calibrator keeping total/low/mid/high separate."""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from calibration import CALIBRATION_UNAVAILABLE, MINIMUM_SAMPLE_GATE


class CloudFractionCalibrator:
    """Fits bounded additive percentage-point correction per cloud deck."""

    def __init__(self, deck: str = "total", min_samples: int = MINIMUM_SAMPLE_GATE) -> None:
        if deck not in ("total", "low", "mid", "high"):
            raise ValueError(f"Unsupported cloud deck: {deck}")
        self.deck = deck
        self.min_samples = min_samples
        self.bias_pp: Optional[float] = None
        self.sample_count: int = 0
        self.status: str = CALIBRATION_UNAVAILABLE

    def fit(self, forecast_pct: List[Optional[float]], observed_pct: List[Optional[float]]) -> Dict[str, Any]:
        pairs = [
            (f, o)
            for f, o in zip(forecast_pct, observed_pct)
            if f is not None and o is not None and 0.0 <= f <= 100.0 and 0.0 <= o <= 100.0
        ]
        self.sample_count = len(pairs)
        if self.sample_count < self.min_samples:
            self.bias_pp = None
            self.status = CALIBRATION_UNAVAILABLE
            return {"status": self.status, "deck": self.deck, "sample_count": self.sample_count}
        self.bias_pp = round(sum(o - f for f, o in pairs) / self.sample_count, 3)
        self.status = "SHADOW_READY"
        return {
            "status": self.status,
            "deck": self.deck,
            "sample_count": self.sample_count,
            "bias_pp": self.bias_pp,
        }

    def predict(self, forecast_pct: Optional[float]) -> Optional[float]:
        if forecast_pct is None or self.bias_pp is None or self.status == CALIBRATION_UNAVAILABLE:
            return forecast_pct
        return round(min(100.0, max(0.0, forecast_pct + self.bias_pp)), 2)
