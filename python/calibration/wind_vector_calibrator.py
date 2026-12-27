#!/usr/bin/env python3
"""Vector (u10, v10) wind calibrator reconstructing speed and direction safely."""

from __future__ import annotations

import math
from typing import Any, Dict, List, Optional, Tuple

from calibration import CALIBRATION_UNAVAILABLE, MINIMUM_SAMPLE_GATE


def speed_dir_to_uv(speed: float, direction_from_deg: float) -> Tuple[float, float]:
    """Converts meteorological speed + direction-from degrees into (u, v) vector components."""
    rad = math.radians(direction_from_deg)
    u = -speed * math.sin(rad)
    v = -speed * math.cos(rad)
    return u, v


def uv_to_speed_dir(u: float, v: float) -> Tuple[float, float]:
    """Reconstructs wind speed and meteorological direction-from degrees [0, 360)."""
    speed = math.hypot(u, v)
    direction = (math.degrees(math.atan2(-u, -v)) + 360.0) % 360.0
    return speed, direction


class WindVectorCalibrator:
    """Corrects u10 and v10 separately rather than scalar wind speed/direction."""

    def __init__(self, min_samples: int = MINIMUM_SAMPLE_GATE) -> None:
        self.min_samples = min_samples
        self.u_bias: Optional[float] = None
        self.v_bias: Optional[float] = None
        self.sample_count: int = 0
        self.status: str = CALIBRATION_UNAVAILABLE

    def fit(
        self,
        u_forecast: List[Optional[float]],
        v_forecast: List[Optional[float]],
        u_observed: List[Optional[float]],
        v_observed: List[Optional[float]],
    ) -> Dict[str, Any]:
        pairs = [
            (uf, vf, uo, vo)
            for uf, vf, uo, vo in zip(u_forecast, v_forecast, u_observed, v_observed)
            if None not in (uf, vf, uo, vo)
        ]
        self.sample_count = len(pairs)
        if self.sample_count < self.min_samples:
            self.u_bias = None
            self.v_bias = None
            self.status = CALIBRATION_UNAVAILABLE
            return {"status": self.status, "sample_count": self.sample_count}
        self.u_bias = round(sum(uo - uf for uf, _, uo, _ in pairs) / self.sample_count, 4)
        self.v_bias = round(sum(vo - vf for _, vf, _, vo in pairs) / self.sample_count, 4)
        self.status = "SHADOW_READY"
        return {
            "status": self.status,
            "sample_count": self.sample_count,
            "u_bias": self.u_bias,
            "v_bias": self.v_bias,
        }

    def predict_uv(self, u: Optional[float], v: Optional[float]) -> Tuple[Optional[float], Optional[float]]:
        if u is None or v is None or self.u_bias is None or self.v_bias is None:
            return u, v
        return round(u + self.u_bias, 3), round(v + self.v_bias, 3)
