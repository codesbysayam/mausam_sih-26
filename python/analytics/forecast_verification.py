#!/usr/bin/env python3
"""
====================================================================
MAUSAM - Atmospheric Intelligence Platform
NWP Forecast Verification Engine (WMO Standard Verification)
====================================================================
"""

import math
from typing import List, Dict, Any, Optional
import sys
import os

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import c_bridge


class ForecastVerificationEngine:
    """
    Computes standard WMO verification scores for continuous parameters (Temperature, Wind)
    and dichotomous categorical thresholds (Rainfall, Fog, Thunderstorm).
    """

    @staticmethod
    def verify_continuous_parameter(
        forecast: List[float],
        observed: List[float]
    ) -> Dict[str, Any]:
        """Continuous error metrics (MAE, RMSE, Bias, Pearson R)."""
        return c_bridge.verify_forecast_arrays(forecast, observed)

    @staticmethod
    def verify_rain_contingency(
        forecast_rain: List[float],
        observed_rain: List[float],
        threshold_mm: float = 2.5
    ) -> Dict[str, Any]:
        """
        Contingency Table Analysis for rain event occurrence:
        - Hits (H): Forecast >= threshold and Observed >= threshold
        - False Alarms (FA): Forecast >= threshold and Observed < threshold
        - Misses (M): Forecast < threshold and Observed >= threshold
        - Correct Rejections (CR): Forecast < threshold and Observed < threshold
        """
        n = min(len(forecast_rain), len(observed_rain))
        h, fa, m, cr = 0, 0, 0, 0

        for i in range(n):
            f_event = forecast_rain[i] >= threshold_mm
            o_event = observed_rain[i] >= threshold_mm

            if f_event and o_event:
                h += 1
            elif f_event and not o_event:
                fa += 1
            elif not f_event and o_event:
                m += 1
            else:
                cr += 1

        pod = (h / (h + m)) if (h + m) > 0 else 0.0
        far = (fa / (h + fa)) if (h + fa) > 0 else 0.0
        csi = (h / (h + fa + m)) if (h + fa + m) > 0 else 0.0
        bias = ((h + fa) / (h + m)) if (h + m) > 0 else 1.0

        # Heidke Skill Score (HSS)
        expected = (((h + m) * (h + fa)) + ((cr + fa) * (cr + m))) / n if n > 0 else 0.0
        denom = n - expected
        hss = ((h + cr - expected) / denom) if denom > 1e-6 else 0.0

        return {
            "threshold_mm": threshold_mm,
            "sample_size": n,
            "hits": h,
            "false_alarms": fa,
            "misses": m,
            "correct_rejections": cr,
            "probability_of_detection_pod": round(pod, 3),
            "false_alarm_ratio_far": round(far, 3),
            "critical_success_index_csi": round(csi, 3),
            "frequency_bias": round(bias, 3),
            "heidke_skill_score_hss": round(hss, 3),
            "overall_accuracy_percent": round(((h + cr) / n) * 100.0, 1) if n > 0 else 0.0
        }

    @staticmethod
    def circular_direction_error_deg(forecast_deg: float, observed_deg: float) -> float:
        """Smallest angular distance on [0, 180] handling 0°/360° wrap-around safely."""
        diff = abs((forecast_deg - observed_deg) % 360.0)
        return min(diff, 360.0 - diff)

    @staticmethod
    def circular_direction_mae_deg(
        forecast_deg: List[Optional[float]],
        observed_deg: List[Optional[float]],
    ) -> Optional[float]:
        """Mean absolute circular direction error in degrees, skipping missing pairs."""
        errors = [
            ForecastVerificationEngine.circular_direction_error_deg(f, o)
            for f, o in zip(forecast_deg, observed_deg)
            if f is not None and o is not None
        ]
        if not errors:
            return None
        return round(sum(errors) / len(errors), 3)

    @staticmethod
    def wind_vector_rmse(
        u_forecast: List[Optional[float]],
        v_forecast: List[Optional[float]],
        u_observed: List[Optional[float]],
        v_observed: List[Optional[float]],
    ) -> Optional[float]:
        """Root mean squared vector error sqrt(mean((uf-uo)^2 + (vf-vo)^2))."""
        sq_errors = [
            (uf - uo) ** 2 + (vf - vo) ** 2
            for uf, vf, uo, vo in zip(u_forecast, v_forecast, u_observed, v_observed)
            if None not in (uf, vf, uo, vo)
        ]
        if not sq_errors:
            return None
        return round(math.sqrt(sum(sq_errors) / len(sq_errors)), 4)

    @staticmethod
    def brier_score(
        probabilities: List[Optional[float]],
        outcomes: List[Optional[int]],
    ) -> Optional[float]:
        """Brier score for probability forecasts in [0, 1] against binary outcomes {0, 1}."""
        pairs = [
            (p, y)
            for p, y in zip(probabilities, outcomes)
            if p is not None and y is not None and 0.0 <= p <= 1.0 and y in (0, 1)
        ]
        if not pairs:
            return None
        return round(sum((p - y) ** 2 for p, y in pairs) / len(pairs), 5)

    @staticmethod
    def verify_rain_thresholds(
        forecast_rain: List[Optional[float]],
        observed_rain: List[Optional[float]],
        thresholds_mm: Optional[List[float]] = None,
    ) -> Dict[str, Any]:
        """Evaluates 1/10/25 mm thresholds without ever filling missing rain with 0 mm."""
        thresholds = thresholds_mm if thresholds_mm is not None else [1.0, 10.0, 25.0]
        valid_pairs = [
            (f, o)
            for f, o in zip(forecast_rain, observed_rain)
            if f is not None and o is not None
        ]
        missing_count = min(len(forecast_rain), len(observed_rain)) - len(valid_pairs)
        f_clean = [p[0] for p in valid_pairs]
        o_clean = [p[1] for p in valid_pairs]
        return {
            "valid_pair_count": len(valid_pairs),
            "missing_preserved_count": missing_count,
            "thresholds": {
                f"{thr:g}mm": ForecastVerificationEngine.verify_rain_contingency(
                    f_clean, o_clean, threshold_mm=thr
                )
                for thr in thresholds
            },
        }

    @staticmethod
    def verify_cloud_fraction(
        forecast_pct: List[Optional[float]],
        observed_pct: List[Optional[float]],
    ) -> Dict[str, Any]:
        """Evaluates bounded 0–100% cloud cover in percentage points plus >50%/>80% Brier."""
        pairs = [
            (f, o)
            for f, o in zip(forecast_pct, observed_pct)
            if f is not None and o is not None and 0.0 <= f <= 100.0 and 0.0 <= o <= 100.0
        ]
        if not pairs:
            return {
                "sample_count": 0,
                "mae_pp": None,
                "rmse_pp": None,
                "brier_gt_50": None,
                "brier_gt_80": None,
            }
        errors = [f - o for f, o in pairs]
        mae_pp = sum(abs(e) for e in errors) / len(errors)
        rmse_pp = math.sqrt(sum(e * e for e in errors) / len(errors))
        brier_50 = ForecastVerificationEngine.brier_score(
            [f / 100.0 for f, _ in pairs], [1 if o > 50.0 else 0 for _, o in pairs]
        )
        brier_80 = ForecastVerificationEngine.brier_score(
            [f / 100.0 for f, _ in pairs], [1 if o > 80.0 else 0 for _, o in pairs]
        )
        return {
            "sample_count": len(pairs),
            "mae_pp": round(mae_pp, 3),
            "rmse_pp": round(rmse_pp, 3),
            "brier_gt_50": brier_50,
            "brier_gt_80": brier_80,
        }

    @staticmethod
    def fractions_skill_score(
        forecast_grid: List[List[float]],
        observed_grid: List[List[float]],
        threshold: float = 1.0,
        neighborhood: int = 3,
    ) -> Optional[float]:
        """Computes neighborhood Fractions Skill Score (FSS) on 2D grids."""
        rows = len(forecast_grid)
        if rows == 0 or rows != len(observed_grid):
            return None
        cols = len(forecast_grid[0])
        if cols == 0 or any(len(r) != cols for r in forecast_grid) or any(len(r) != cols for r in observed_grid):
            return None
        half = max(0, neighborhood // 2)

        def frac(grid: List[List[float]], r: int, c: int) -> float:
            total = 0
            hits = 0
            for rr in range(max(0, r - half), min(rows, r + half + 1)):
                for cc in range(max(0, c - half), min(cols, c + half + 1)):
                    total += 1
                    if grid[rr][cc] >= threshold:
                        hits += 1
            return hits / total if total else 0.0

        mse_num = 0.0
        mse_ref = 0.0
        count = 0
        for r in range(rows):
            for c in range(cols):
                ff = frac(forecast_grid, r, c)
                fo = frac(observed_grid, r, c)
                mse_num += (ff - fo) ** 2
                mse_ref += ff * ff + fo * fo
                count += 1
        if count == 0 or mse_ref == 0.0:
            return None
        return round(1.0 - (mse_num / mse_ref), 4)

