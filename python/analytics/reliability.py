#!/usr/bin/env python3
"""Reliability curve binning for probabilistic forecasts (rain, clouds >50%/>80%)."""

from __future__ import annotations

from typing import Any, Dict, List, Optional


def compute_reliability_curve(
    probabilities: List[Optional[float]],
    outcomes: List[Optional[int]],
    bins: int = 10,
) -> Dict[str, Any]:
    """Computes bin-averaged predicted probability vs observed event frequency."""
    pairs = [
        (p, y)
        for p, y in zip(probabilities, outcomes)
        if p is not None and y is not None and 0.0 <= p <= 1.0 and y in (0, 1)
    ]
    if not pairs or bins <= 0:
        return {"sample_count": 0, "bins": []}

    buckets: List[List[tuple[float, int]]] = [[] for _ in range(bins)]
    for p, y in pairs:
        idx = min(bins - 1, int(p * bins))
        buckets[idx].append((p, y))

    result_bins = []
    for i, bucket in enumerate(buckets):
        lo = round(i / bins, 2)
        hi = round((i + 1) / bins, 2)
        if not bucket:
            result_bins.append({"range": [lo, hi], "count": 0, "mean_prob": None, "obs_freq": None})
            continue
        mean_p = sum(p for p, _ in bucket) / len(bucket)
        obs_f = sum(y for _, y in bucket) / len(bucket)
        result_bins.append({
            "range": [lo, hi],
            "count": len(bucket),
            "mean_prob": round(mean_p, 4),
            "obs_freq": round(obs_f, 4),
        })
    return {"sample_count": len(pairs), "bins": result_bins}
