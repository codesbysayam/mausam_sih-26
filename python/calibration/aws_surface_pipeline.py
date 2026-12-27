#!/usr/bin/env python3
"""AWS (Automatic Weather Station) observation QC and per-source surface bias pipeline.

Covers AWS 2m temperature and barometric pressure preprocessing:
- Strict separation of raw STATION pressure vs MSLP (hypsometric elevation normalization).
- Physical gross-range, thermodynamic consistency (Td <= T + 0.5), and temporal step/spike QC.
- Source-specific calibration keyed strictly by (source_id, layer_id, variable_name) so
  ECMWF, GFS, Open-Meteo Best Match, and Google Weather API never share a generic bias offset.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Dict, List, Optional, Sequence, Tuple

from calibration import CALIBRATION_UNAVAILABLE, MINIMUM_SAMPLE_GATE
from calibration.surface_calibrator import SurfaceCalibrator
from quality.observation_qc import (
    normalize_station_pressure_to_mslp,
    validate_observation_record,
)

SUPPORTED_FORECAST_SOURCES: Tuple[str, ...] = (
    "google_weather_api",
    "open_meteo_best_match",
    "open_meteo_ecmwf_ifs",
    "open_meteo_gfs",
)


@dataclass(frozen=True)
class PreprocessedAWSObservation:
    station_id: str
    valid_time: str
    elevation_m: Optional[float]
    temperature_c: Optional[float]
    mslp_hpa: Optional[float]
    pressure_source: str  # 'MSLP' | 'NORMALIZED_FROM_STATION' | 'UNAVAILABLE'
    qc_status: str
    qc_notes: Tuple[str, ...]


def preprocess_aws_series(
    records: Sequence[Dict[str, Any]],
    max_temp_step_c: float = 10.0,
    max_pressure_step_hpa: float = 8.0,
) -> List[PreprocessedAWSObservation]:
    """Runs WMO + AWS QC, normalizes station pressure to MSLP, and flags temporal spikes."""
    ordered = sorted(records, key=lambda r: (str(r.get("station_id", "")), str(r.get("valid_time", ""))))
    output: List[PreprocessedAWSObservation] = []
    prev_by_station: Dict[str, PreprocessedAWSObservation] = {}

    for rec in ordered:
        station_id = str(rec.get("station_id", ""))
        valid_time = str(rec.get("valid_time", ""))
        elev = rec.get("elevation_m")
        temp = rec.get("temperature")
        raw_pressure = rec.get("pressure_hpa")
        pressure_type = str(rec.get("pressure_type", "MSLP")).upper()

        qc = validate_observation_record(rec)
        status = qc["overall_status"]
        notes = list(qc["qc_notes"])

        # Normalize station pressure to MSLP only when elevation and temperature are present
        mslp: Optional[float] = None
        pressure_source = "UNAVAILABLE"
        if raw_pressure is not None:
            if pressure_type == "STATION":
                mslp = normalize_station_pressure_to_mslp(raw_pressure, elev, temp)
                if mslp is not None:
                    pressure_source = "NORMALIZED_FROM_STATION"
                else:
                    status = "REJECTED"
                    notes.append("AWS station pressure could not be normalized to MSLP without elevation_m and temperature.")
            elif pressure_type == "MSLP":
                if 850.0 <= raw_pressure <= 1085.0:
                    mslp = round(float(raw_pressure), 2)
                    pressure_source = "MSLP"
                else:
                    status = "REJECTED"
                    notes.append(f"AWS MSLP {raw_pressure} hPa outside physical bounds [850, 1085].")

        # Temporal step / spike check within the same station
        prev = prev_by_station.get(station_id)
        if prev is not None:
            if temp is not None and prev.temperature_c is not None:
                if abs(temp - prev.temperature_c) > max_temp_step_c:
                    if status == "VERIFIED_ACCURATE":
                        status = "SUSPECT"
                    notes.append(f"Temperature step spike detected: {prev.temperature_c} -> {temp} °C.")
            if mslp is not None and prev.mslp_hpa is not None:
                if abs(mslp - prev.mslp_hpa) > max_pressure_step_hpa:
                    if status == "VERIFIED_ACCURATE":
                        status = "SUSPECT"
                    notes.append(f"Pressure step spike detected: {prev.mslp_hpa} -> {mslp} hPa.")

        obs = PreprocessedAWSObservation(
            station_id=station_id,
            valid_time=valid_time,
            elevation_m=elev,
            temperature_c=float(temp) if (temp is not None and status != "REJECTED") else None,
            mslp_hpa=mslp if status != "REJECTED" else None,
            pressure_source=pressure_source if status != "REJECTED" else "UNAVAILABLE",
            qc_status=status,
            qc_notes=tuple(notes),
        )
        output.append(obs)
        if status != "REJECTED":
            prev_by_station[station_id] = obs

    return output


class PerSourceSurfaceBiasPipeline:
    """Maintains independent surface temperature & MSLP calibrators per forecast source."""

    def __init__(self, min_samples: int = MINIMUM_SAMPLE_GATE) -> None:
        self.min_samples = min_samples
        self._calibrators: Dict[Tuple[str, str], SurfaceCalibrator] = {}

    def _validate_source(self, source_id: str) -> None:
        if source_id not in SUPPORTED_FORECAST_SOURCES:
            raise ValueError(f"Unsupported forecast source_id: {source_id}")

    def fit_variable(
        self,
        source_id: str,
        variable_name: str,
        forecasts: List[Optional[float]],
        preprocessed_obs: Sequence[PreprocessedAWSObservation],
        terms_training_approved: bool = False,
    ) -> Dict[str, Any]:
        """Fits a bias calibrator exclusively for (source_id, variable_name) using verified AWS obs."""
        self._validate_source(source_id)
        if source_id == "google_weather_api" and not terms_training_approved:
            raise PermissionError(
                "Training on google_weather_api responses requires explicit API terms & retention approval."
            )
        if variable_name not in ("temperature_c", "mslp_hpa"):
            raise ValueError(f"Unsupported AWS surface variable: {variable_name}")

        obs_values: List[Optional[float]] = [
            getattr(o, variable_name) if o.qc_status == "VERIFIED_ACCURATE" else None
            for o in preprocessed_obs
        ]
        cal = SurfaceCalibrator(min_samples=self.min_samples)
        result = cal.fit(forecasts, obs_values)
        self._calibrators[(source_id, variable_name)] = cal
        return {
            "source_id": source_id,
            "variable_name": variable_name,
            **result,
        }

    def predict(
        self,
        source_id: str,
        variable_name: str,
        raw_forecast: Optional[float],
    ) -> Dict[str, Any]:
        """Applies ONLY the source-specific calibrator; never leaks bias across providers."""
        self._validate_source(source_id)
        cal = self._calibrators.get((source_id, variable_name))
        if cal is None or cal.status == CALIBRATION_UNAVAILABLE:
            return {
                "source_id": source_id,
                "variable_name": variable_name,
                "served_source": "RAW_UPSTREAM",
                "value": raw_forecast,
                "calibration_status": CALIBRATION_UNAVAILABLE,
            }
        return {
            "source_id": source_id,
            "variable_name": variable_name,
            "served_source": "SHADOW_CANDIDATE",
            "value": cal.predict(raw_forecast),
            "raw_value": raw_forecast,
            "calibration_status": cal.status,
            "bias_offset": cal.bias_offset,
        }
