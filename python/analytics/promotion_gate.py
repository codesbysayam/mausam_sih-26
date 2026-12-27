#!/usr/bin/env python3
"""Statistical promotion gate using skill score and block-bootstrap 95% CI."""

from __future__ import annotations

import hashlib
import json
import random
from typing import Any, Dict, List, Optional, Sequence, Tuple


def compute_skill_score(raw_error: Optional[float], calibrated_error: Optional[float]) -> Optional[float]:
    """Computes skillScore = 1 - calibratedError / rawError."""
    if raw_error is None or calibrated_error is None or raw_error <= 0:
        return None
    return round(1.0 - (calibrated_error / raw_error), 4)


def block_bootstrap_skill_ci(
    raw_abs_errors: Sequence[float],
    cal_abs_errors: Sequence[float],
    block_size: int = 24,
    iterations: int = 400,
    seed: int = 42,
) -> Optional[Tuple[float, float]]:
    """Computes a 95% block-bootstrap CI for skillScore preserving autocorrelation."""
    n = min(len(raw_abs_errors), len(cal_abs_errors))
    if n == 0 or block_size <= 0 or iterations <= 0:
        return None
    eff_block = min(block_size, n)
    rng = random.Random(seed)
    n_blocks = max(1, (n + eff_block - 1) // eff_block)
    max_start = max(0, n - eff_block)

    scores: List[float] = []
    for _ in range(iterations):
        raw_sum = 0.0
        cal_sum = 0.0
        count = 0
        for _ in range(n_blocks):
            start = rng.randint(0, max_start) if max_start > 0 else 0
            for j in range(start, min(n, start + eff_block)):
                raw_sum += raw_abs_errors[j]
                cal_sum += cal_abs_errors[j]
                count += 1
        if count > 0 and raw_sum > 0:
            scores.append(1.0 - (cal_sum / raw_sum))

    if not scores:
        return None
    scores.sort()
    lo_idx = int(0.025 * (len(scores) - 1))
    hi_idx = int(0.975 * (len(scores) - 1))
    return round(scores[lo_idx], 4), round(scores[hi_idx], 4)


def evaluate_promotion_gate(
    source_id: str,
    model_id: str,
    variable: str,
    lead_band: str,
    region: str,
    algorithm: str,
    version: str,
    trained_at: str,
    training_window: Dict[str, str],
    test_window: Dict[str, str],
    station_count: int,
    raw_abs_errors: Sequence[float],
    cal_abs_errors: Sequence[float],
    min_samples: int = 1000,
    critical_event_regressed: bool = False,
    code_commit: str = "unknown",
    data_version: str = "unknown",
) -> Dict[str, Any]:
    """Produces the canonical manifest dict and promotion verdict."""
    n = min(len(raw_abs_errors), len(cal_abs_errors))
    raw_mae = round(sum(raw_abs_errors[:n]) / n, 4) if n > 0 else None
    cal_mae = round(sum(cal_abs_errors[:n]) / n, 4) if n > 0 else None
    skill = compute_skill_score(raw_mae, cal_mae)
    ci_95 = (
        block_bootstrap_skill_ci(raw_abs_errors[:n], cal_abs_errors[:n])
        if n >= min_samples
        else None
    )

    if n < min_samples:
        status = "NOT_ENOUGH_DATA"
    elif critical_event_regressed:
        status = "ROLLED_BACK"
    elif skill is not None and skill > 0 and ci_95 is not None and ci_95[0] > 0:
        status = "APPROVED"
    else:
        status = "SHADOW"

    manifest_core = {
        "sourceId": source_id,
        "modelId": model_id,
        "variable": variable,
        "leadBand": lead_band,
        "region": region,
        "algorithm": algorithm,
        "version": version,
        "trainedAt": trained_at,
        "trainingWindow": training_window,
        "testWindow": test_window,
        "sampleCount": n,
        "stationCount": station_count,
        "rawMetrics": {"mae": raw_mae},
        "calibratedMetrics": {"mae": cal_mae},
        "skillScore": skill,
        "skillScoreCi95": list(ci_95) if ci_95 is not None else None,
        "codeCommit": code_commit,
        "dataVersion": data_version,
        "status": status,
    }
    checksum = hashlib.sha256(
        json.dumps(manifest_core, sort_keys=True).encode("utf-8")
    ).hexdigest()[:16]
    return {**manifest_core, "checksum": checksum}
