#!/usr/bin/env python3
"""Open-Meteo Historical Forecast, Single Runs, and Previous Runs archive builders.

Preserves exact sourceId, modelId, modelRun, issuedAt, validAt, and leadHours
metadata so training records never lose run/lead structure through stitched
time series. Missing observations/values remain None (never filled with 0).
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
from urllib.parse import urlencode

HISTORICAL_FORECAST_BASE = "https://historical-forecast-api.open-meteo.com/v1/forecast"
SINGLE_RUNS_BASE = "https://single-runs-api.open-meteo.com/v1/forecast"
PREVIOUS_RUNS_BASE = "https://previous-runs-api.open-meteo.com/v1/forecast"

SOURCE_TO_OPEN_METEO_MODEL: Dict[str, str] = {
    "open_meteo_best_match": "best_match",
    "open_meteo_ecmwf_ifs": "ecmwf_ifs025",
    "open_meteo_gfs": "gfs_seamless",
}


def _require_open_meteo_source(source_id: str) -> str:
    if source_id not in SOURCE_TO_OPEN_METEO_MODEL:
        raise ValueError(
            f"Source {source_id!r} does not map to an Open-Meteo archive model "
            f"(allowed: {sorted(SOURCE_TO_OPEN_METEO_MODEL)})."
        )
    return SOURCE_TO_OPEN_METEO_MODEL[source_id]


def build_historical_forecast_url(
    source_id: str,
    latitude: float,
    longitude: float,
    start_date: str,
    end_date: str,
    hourly_variables: List[str],
) -> str:
    model_id = _require_open_meteo_source(source_id)
    params = {
        "latitude": f"{latitude:.4f}",
        "longitude": f"{longitude:.4f}",
        "start_date": start_date,
        "end_date": end_date,
        "models": model_id,
        "hourly": ",".join(hourly_variables),
        "timezone": "UTC",
    }
    return f"{HISTORICAL_FORECAST_BASE}?{urlencode(params)}"


def build_single_run_url(
    source_id: str,
    latitude: float,
    longitude: float,
    run_iso: str,
    hourly_variables: List[str],
    forecast_days: int = 5,
) -> str:
    """Preserves an individual model run (issuedAt) for exact lead-time calculation."""
    model_id = _require_open_meteo_source(source_id)
    params = {
        "latitude": f"{latitude:.4f}",
        "longitude": f"{longitude:.4f}",
        "run": run_iso,
        "models": model_id,
        "hourly": ",".join(hourly_variables),
        "forecast_days": str(forecast_days),
        "timezone": "UTC",
    }
    return f"{SINGLE_RUNS_BASE}?{urlencode(params)}"


def build_previous_runs_url(
    source_id: str,
    latitude: float,
    longitude: float,
    start_date: str,
    end_date: str,
    variable: str,
    previous_day_offset: int,
) -> str:
    """Queries lagged previous-day runs to verify exact fixed-lead skill."""
    model_id = _require_open_meteo_source(source_id)
    if previous_day_offset < 1:
        raise ValueError("previous_day_offset must be >= 1.")
    params = {
        "latitude": f"{latitude:.4f}",
        "longitude": f"{longitude:.4f}",
        "start_date": start_date,
        "end_date": end_date,
        "models": model_id,
        "hourly": f"{variable}_previous_day{previous_day_offset}",
        "timezone": "UTC",
    }
    return f"{PREVIOUS_RUNS_BASE}?{urlencode(params)}"


def _parse_utc(iso_str: str) -> datetime:
    cleaned = iso_str.replace("Z", "+00:00")
    dt = datetime.fromisoformat(cleaned)
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def parse_single_run_records(
    payload: Dict[str, Any],
    source_id: str,
    issued_at: str,
    variable: str,
    unit: str,
    source_url: str,
    fetched_at: Optional[str] = None,
) -> List[Dict[str, Any]]:
    """Parses Open-Meteo Single Runs output into immutable RawForecastRecord dicts."""
    model_id = _require_open_meteo_source(source_id)
    hourly = payload.get("hourly") or {}
    times: List[str] = hourly.get("time") or []
    values: List[Any] = hourly.get(variable) or []
    issued_dt = _parse_utc(issued_at)
    fetch_ts = fetched_at or datetime.now(timezone.utc).isoformat()
    lat = float(payload.get("latitude", 0.0))
    lon = float(payload.get("longitude", 0.0))
    elev = payload.get("elevation")

    records: List[Dict[str, Any]] = []
    for idx, valid_str in enumerate(times):
        valid_dt = _parse_utc(valid_str)
        lead_hours = round((valid_dt - issued_dt).total_seconds() / 3600.0, 2)
        raw_val = values[idx] if idx < len(values) else None
        val: Optional[float] = (
            float(raw_val)
            if isinstance(raw_val, (int, float)) and not isinstance(raw_val, bool)
            else None
        )
        records.append({
            "sourceId": source_id,
            "provider": "Open-Meteo",
            "modelId": model_id,
            "productId": f"open_meteo_single_run_{model_id}",
            "modelRun": issued_at,
            "issuedAt": issued_at,
            "validAt": valid_str,
            "leadHours": lead_hours,
            "latitude": lat,
            "longitude": lon,
            "elevationM": float(elev) if isinstance(elev, (int, float)) else None,
            "variable": variable,
            "value": val,
            "unit": unit,
            "gridResolutionKm": 25.0 if model_id in ("ecmwf_ifs025", "gfs_seamless") else None,
            "fetchedAt": fetch_ts,
            "sourceUrl": source_url,
            "qualityFlags": ["MISSING_VALUE"] if val is None else ["RAW_SINGLE_RUN"],
        })
    return records
