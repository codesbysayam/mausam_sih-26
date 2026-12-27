#!/usr/bin/env python3
"""Canonical observation QC extending WMOQualityControlEngine."""

from __future__ import annotations

from typing import Any, Dict, Optional

from validation.wmo_qc_engine import WMOQualityControlEngine, WMOQualityFlag


def normalize_station_pressure_to_mslp(
    station_pressure_hpa: Optional[float],
    elevation_m: Optional[float],
    temperature_c: Optional[float],
) -> Optional[float]:
    """Converts station pressure to MSLP using the hypsometric barometric approximation.

    Returns None whenever altitude or temperature is missing so station pressure
    is never silently mixed with MSLP.
    """
    if station_pressure_hpa is None or elevation_m is None or temperature_c is None:
        return None
    temp_k = temperature_c + 273.15
    if temp_k <= 0:
        return None
    exponent = 5.25588
    lapse_factor = 1.0 - (0.0065 * elevation_m) / (temp_k + 0.0065 * elevation_m)
    if lapse_factor <= 0:
        return None
    return round(station_pressure_hpa * (lapse_factor ** (-exponent)), 2)


def validate_observation_record(record: Dict[str, Any]) -> Dict[str, Any]:
    """Runs WMO QC plus MAUSAM layer integrity guards on a single observation record."""
    base = WMOQualityControlEngine.evaluate_station_packet(record)
    flags: Dict[str, str] = dict(base["parameter_flags"])
    notes = list(base["qc_notes"])

    # Precipitation: missing MUST remain MISSING, never coerced to 0.0
    precip = record.get("precipitation_mm")
    if precip is None:
        flags["precipitation_mm"] = WMOQualityFlag.MISSING.name
    elif precip < 0.0 or precip > 500.0:
        flags["precipitation_mm"] = WMOQualityFlag.ERRONEOUS.name
        notes.append(f"Precipitation {precip} mm outside physically plausible hourly/event bounds.")
    else:
        flags["precipitation_mm"] = WMOQualityFlag.GOOD.name

    # Cloud fraction: bounded 0–100%
    cloud_pct = record.get("cloud_cover_pct")
    if cloud_pct is None:
        flags["cloud_cover_pct"] = WMOQualityFlag.MISSING.name
    elif 0.0 <= cloud_pct <= 100.0:
        flags["cloud_cover_pct"] = WMOQualityFlag.GOOD.name
    else:
        flags["cloud_cover_pct"] = WMOQualityFlag.ERRONEOUS.name
        notes.append(f"Cloud cover {cloud_pct}% outside [0, 100].")

    # Pressure provenance guard: reject mixing raw station pressure as MSLP without altitude
    pressure_type = record.get("pressure_type", "MSLP")
    if pressure_type == "STATION" and record.get("elevation_m") is None:
        flags["pressure_normalization"] = WMOQualityFlag.ERRONEOUS.name
        notes.append("Station pressure provided without elevation_m; cannot mix with MSLP.")
    elif record.get("pressure_hpa") is None:
        flags["pressure_normalization"] = WMOQualityFlag.MISSING.name
    else:
        flags["pressure_normalization"] = WMOQualityFlag.GOOD.name

    # Wind gust vs sustained separation check
    sustained = record.get("wind_speed")
    gust = record.get("wind_gust")
    if sustained is not None and gust is not None and gust < sustained:
        flags["wind_gust_consistency"] = WMOQualityFlag.SUSPECT.name
        notes.append(f"Reported gust ({gust} km/h) is lower than sustained wind ({sustained} km/h).")

    overall = base["overall_status"]
    if any(v == WMOQualityFlag.ERRONEOUS.name for v in flags.values()):
        overall = "REJECTED"
    elif overall == "VERIFIED_ACCURATE" and any(v == WMOQualityFlag.SUSPECT.name for v in flags.values()):
        overall = "SUSPECT"

    return {
        "overall_status": overall,
        "parameter_flags": flags,
        "qc_notes": notes,
        "missing_precip_preserved": precip is None,
    }
