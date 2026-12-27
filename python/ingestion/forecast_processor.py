#!/usr/bin/env python3
"""
====================================================================
MAUSAM - Atmospheric Intelligence Platform
Multi-Model Forecast Processing & Temporal Aggregation
====================================================================
"""

from typing import Dict, Any, List, Optional
from dataclasses import asdict
from datetime import datetime
import sys
import os

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from models.weather_models import HourlyForecastPoint, DailyForecastPoint
from ingestion.weather_normalizer import WMO_WEATHER_CODES


class ForecastProcessor:
    @staticmethod
    def _opt_num(seq: List[Any], idx: int) -> Optional[float]:
        if idx >= len(seq):
            return None
        val = seq[idx]
        if isinstance(val, bool) or val is None:
            return None
        if isinstance(val, (int, float)):
            return float(val)
        return None

    @staticmethod
    def _opt_int(seq: List[Any], idx: int) -> Optional[int]:
        num = ForecastProcessor._opt_num(seq, idx)
        return int(num) if num is not None else None

    @staticmethod
    def process_open_meteo_forecast(raw: Dict[str, Any]) -> Dict[str, Any]:
        """Parses hourly and daily forecast timelines while preserving missing values as None."""
        hourly_data = raw.get("hourly", {}) or {}
        daily_data = raw.get("daily", {}) or {}

        times = hourly_data.get("time", []) or []
        temps = hourly_data.get("temperature_2m", []) or []
        app_temps = hourly_data.get("apparent_temperature", []) or []
        rhs = hourly_data.get("relative_humidity_2m", []) or []
        pop = hourly_data.get("precipitation_probability", []) or []
        precips = hourly_data.get("precipitation", []) or []
        winds = hourly_data.get("wind_speed_10m", []) or []
        dirs = hourly_data.get("wind_direction_10m", []) or []
        pressures = hourly_data.get("pressure_msl", []) or []
        codes = hourly_data.get("weather_code", []) or []

        hourly_points: List[Dict[str, Any]] = []
        for i in range(min(len(times), 168)):  # Up to 7 days (168 hours)
            code = ForecastProcessor._opt_int(codes, i)
            cond = WMO_WEATHER_CODES.get(code, ("Unavailable", True))[0] if code is not None else "Unavailable"

            hourly_points.append({
                "timestamp": times[i],
                "temperature_c": ForecastProcessor._opt_num(temps, i),
                "feels_like_c": ForecastProcessor._opt_num(app_temps, i),
                "relative_humidity": ForecastProcessor._opt_num(rhs, i),
                "precipitation_probability": ForecastProcessor._opt_num(pop, i),
                # Never fill missing rainfall with 0.0 mm
                "precipitation_mm": ForecastProcessor._opt_num(precips, i),
                "wind_speed_kmh": ForecastProcessor._opt_num(winds, i),
                "wind_direction_deg": ForecastProcessor._opt_num(dirs, i),
                "pressure_msl_hpa": ForecastProcessor._opt_num(pressures, i),
                "weather_code": code,
                "condition_text": cond,
            })

        d_times = daily_data.get("time", []) or []
        d_maxs = daily_data.get("temperature_2m_max", []) or []
        d_mins = daily_data.get("temperature_2m_min", []) or []
        d_precips = daily_data.get("precipitation_sum", []) or []
        d_pop = daily_data.get("precipitation_probability_max", []) or []
        d_winds = daily_data.get("wind_speed_10m_max", []) or []
        d_sunrises = daily_data.get("sunrise", []) or []
        d_sunsets = daily_data.get("sunset", []) or []
        d_codes = daily_data.get("weather_code", []) or []

        daily_points: List[Dict[str, Any]] = []
        for i in range(len(d_times)):
            code = ForecastProcessor._opt_int(d_codes, i)
            cond = WMO_WEATHER_CODES.get(code, ("Unavailable", True))[0] if code is not None else "Unavailable"

            daily_points.append({
                "date": d_times[i],
                "temp_max_c": ForecastProcessor._opt_num(d_maxs, i),
                "temp_min_c": ForecastProcessor._opt_num(d_mins, i),
                "precipitation_total_mm": ForecastProcessor._opt_num(d_precips, i),
                "precipitation_probability": ForecastProcessor._opt_num(d_pop, i),
                "max_wind_speed_kmh": ForecastProcessor._opt_num(d_winds, i),
                "sunrise": d_sunrises[i] if i < len(d_sunrises) else None,
                "sunset": d_sunsets[i] if i < len(d_sunsets) else None,
                "weather_code": code,
                "condition_text": cond,
            })

        return {
            "hourly_count": len(hourly_points),
            "daily_count": len(daily_points),
            "hourly": hourly_points,
            "daily": daily_points,
            "missing_values_preserved": True,
        }
