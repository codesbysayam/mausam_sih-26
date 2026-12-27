#!/usr/bin/env python3
"""Forecast-observation collocation and strict no-leakage train/eval splitters."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Dict, Iterable, List, Optional, Sequence, Tuple


@dataclass(frozen=True)
class MatchedForecastObservationPair:
    station_id: str
    init_time: str
    valid_time: str
    lead_hours: float
    forecast_value: Optional[float]
    observed_value: Optional[float]
    layer_id: str
    variable_name: str
    qc_status: str = "VERIFIED_ACCURATE"


def rolling_origin_split(
    pairs: Sequence[MatchedForecastObservationPair],
    train_end_time: str,
    eval_start_time: str,
) -> Tuple[List[MatchedForecastObservationPair], List[MatchedForecastObservationPair]]:
    """Splits pairs strictly chronologically by valid_time so no future obs leak into training."""
    if eval_start_time <= train_end_time:
        raise ValueError("eval_start_time must be strictly after train_end_time to prevent leakage.")
    train = [p for p in pairs if p.valid_time <= train_end_time]
    eval_set = [p for p in pairs if p.valid_time >= eval_start_time]
    return train, eval_set


def station_holdout_split(
    pairs: Sequence[MatchedForecastObservationPair],
    holdout_station_ids: Iterable[str],
) -> Tuple[List[MatchedForecastObservationPair], List[MatchedForecastObservationPair]]:
    """Splits pairs by station_id so held-out stations never appear in training."""
    holdout = set(holdout_station_ids)
    train = [p for p in pairs if p.station_id not in holdout]
    eval_set = [p for p in pairs if p.station_id in holdout]
    return train, eval_set


def assert_no_leakage(
    train: Sequence[MatchedForecastObservationPair],
    eval_set: Sequence[MatchedForecastObservationPair],
    mode: str = "temporal",
) -> None:
    """Raises AssertionError if future observations or held-out stations leak into train."""
    if not train or not eval_set:
        return
    if mode in ("temporal", "combined"):
        max_train_time = max(p.valid_time for p in train)
        min_eval_time = min(p.valid_time for p in eval_set)
        if max_train_time >= min_eval_time:
            raise AssertionError(
                f"Temporal leakage detected: max train valid_time {max_train_time} >= min eval valid_time {min_eval_time}."
            )
    if mode in ("station", "combined"):
        train_stations = {p.station_id for p in train}
        eval_stations = {p.station_id for p in eval_set}
        overlap = train_stations & eval_stations
        if overlap:
            raise AssertionError(f"Station leakage detected: overlapping stations {sorted(overlap)}.")


def build_matched_pairs(
    forecasts: Sequence[Dict[str, Any]],
    observations: Sequence[Dict[str, Any]],
    layer_id: str,
    variable_name: str,
) -> List[MatchedForecastObservationPair]:
    """Matches forecast records to observations by (station_id, valid_time) preserving None."""
    obs_index: Dict[Tuple[str, str], Dict[str, Any]] = {
        (str(o["station_id"]), str(o["valid_time"])): o for o in observations
    }
    matched: List[MatchedForecastObservationPair] = []
    for fc in forecasts:
        key = (str(fc["station_id"]), str(fc["valid_time"]))
        obs = obs_index.get(key)
        if obs is None:
            continue
        matched.append(
            MatchedForecastObservationPair(
                station_id=key[0],
                init_time=str(fc.get("init_time", "")),
                valid_time=key[1],
                lead_hours=float(fc.get("lead_hours", 0.0)),
                forecast_value=fc.get(variable_name),
                observed_value=obs.get(variable_name),
                layer_id=layer_id,
                variable_name=variable_name,
                qc_status=str(obs.get("qc_status", "VERIFIED_ACCURATE")),
            )
        )
    return matched
