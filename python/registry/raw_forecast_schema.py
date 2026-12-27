"""Immutable pre-calibration raw forecast persistence schema (stdlib only).

Stores raw forecast records with source_id, model_run, issued_at, valid_at,
lead_hours, and quality_flags in append-only JSONL form with SHA-256 checksums
before any bias-correction or ML calibration is applied.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
import hashlib
import json
import math
from pathlib import Path
from typing import Any, Iterable, Optional, Tuple


RAW_FORECAST_SCHEMA_VERSION = "1.0.0"

SUPPORTED_SOURCE_IDS = frozenset(
    {
        "google_weather_api",
        "open_meteo_best_match",
        "open_meteo_ecmwf_ifs",
        "open_meteo_gfs",
        "ecmwf_open_data_ifs",
        "noaa_gfs_native",
    }
)


@dataclass(frozen=True)
class RawForecastRecord:
    source_id: str
    provider: str
    model_id: str
    product_id: str
    model_run: Optional[str]
    issued_at: Optional[str]
    valid_at: str
    lead_hours: float
    latitude: float
    longitude: float
    variable: str
    value: Optional[float]
    unit: str
    fetched_at: str
    source_url: str
    elevation_m: Optional[float] = None
    grid_resolution_km: Optional[float] = None
    quality_flags: Tuple[str, ...] = field(default_factory=tuple)
    schema_version: str = RAW_FORECAST_SCHEMA_VERSION
    pre_calibration: bool = True

    def __post_init__(self) -> None:
        if self.source_id not in SUPPORTED_SOURCE_IDS:
            raise ValueError(f"Unsupported source_id: {self.source_id}")
        if not self.valid_at or not self.fetched_at:
            raise ValueError("valid_at and fetched_at must be non-empty ISO timestamps")
        if not math.isfinite(self.lead_hours) or self.lead_hours < 0:
            raise ValueError("lead_hours must be finite and >= 0")
        if not (-90.0 <= self.latitude <= 90.0):
            raise ValueError("latitude out of bounds [-90, 90]")
        if not (-180.0 <= self.longitude <= 180.0):
            raise ValueError("longitude out of bounds [-180, 180]")
        if self.value is not None and not math.isfinite(self.value):
            raise ValueError("value must be None or finite float (never NaN/Inf)")
        flags = set(self.quality_flags)
        if self.value is None:
            flags.add("MISSING_VALUE")
        object.__setattr__(self, "quality_flags", tuple(sorted(flags)))

    def checksum(self) -> str:
        payload = asdict(self)
        payload["quality_flags"] = list(self.quality_flags)
        encoded = json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
        return hashlib.sha256(encoded).hexdigest()

    def record_id(self) -> str:
        digest = self.checksum()[:12]
        return (
            f"{self.source_id}:{self.variable}:{self.valid_at}:"
            f"{self.latitude:.4f}:{self.longitude:.4f}:{digest}"
        )

    def to_dict(self) -> dict[str, Any]:
        data = asdict(self)
        data["quality_flags"] = list(self.quality_flags)
        data["checksum"] = self.checksum()
        data["record_id"] = self.record_id()
        return data


def append_raw_forecast_jsonl(path: str | Path, records: Iterable[RawForecastRecord]) -> int:
    """Append validated immutable raw forecast records to a JSONL file.

    Returns count of newly appended records (skips duplicate record_id values).
    """
    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    existing_ids: set[str] = set()
    if target.exists():
        with target.open("r", encoding="utf-8") as fh:
            for line in fh:
                line = line.strip()
                if not line:
                    continue
                try:
                    row = json.loads(line)
                    if isinstance(row, dict) and isinstance(row.get("record_id"), str):
                        existing_ids.add(row["record_id"])
                except json.JSONDecodeError:
                    continue

    appended = 0
    with target.open("a", encoding="utf-8") as fh:
        for rec in records:
            payload = rec.to_dict()
            rec_id = payload["record_id"]
            if rec_id in existing_ids:
                continue
            fh.write(json.dumps(payload, sort_keys=True) + "\n")
            existing_ids.add(rec_id)
            appended += 1
    return appended
