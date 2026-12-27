#!/usr/bin/env python3
"""Simple residual/error drift monitor comparing recent window vs held-out baseline."""

from __future__ import annotations

from typing import Any, Dict, List, Optional


def check_mae_drift(
    baseline_mae: Optional[float],
    recent_errors: List[Optional[float]],
    relative_degradation_threshold: float = 0.20,
) -> Dict[str, Any]:
    """Flags drift if recent MAE exceeds baseline MAE by more than threshold ratio."""
    clean = [abs(e) for e in recent_errors if e is not None]
    if baseline_mae is None or baseline_mae <= 0 or not clean:
        return {"status": "NOT_EVALUATED", "recent_mae": None, "drift_detected": False}
    recent_mae = sum(clean) / len(clean)
    ratio = (recent_mae - baseline_mae) / baseline_mae
    drift = ratio > relative_degradation_threshold
    return {
        "status": "DRIFT_DETECTED" if drift else "STABLE",
        "baseline_mae": round(baseline_mae, 4),
        "recent_mae": round(recent_mae, 4),
        "relative_change": round(ratio, 4),
        "drift_detected": drift,
    }
