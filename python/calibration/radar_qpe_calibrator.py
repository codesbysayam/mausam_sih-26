#!/usr/bin/env python3
"""Radar QPE Z-R calibration guard.

Explicitly forbids treating RainViewer colorized PNG tile RGB values as raw
radar reflectivity (dBZ) or training precipitation estimators on raster tiles.
"""

from __future__ import annotations

from typing import Any, Dict


class RadarQPECalibrator:
    """Blocks QPE calibration unless genuine raw dBZ volumes + gauge pairs exist."""

    @staticmethod
    def validate_training_source(source_metadata: Dict[str, Any]) -> Dict[str, Any]:
        is_raster_tile = source_metadata.get("product_type") == "RASTER_RADAR_MOSAIC"
        has_raw_dbz = bool(source_metadata.get("raw_dbz_available", False))
        has_gauges = bool(source_metadata.get("gauge_pairs_available", False))
        if is_raster_tile or not has_raw_dbz or not has_gauges:
            return {
                "allowed": False,
                "status": "CALIBRATION NOT AVAILABLE",
                "reason": (
                    "Radar QPE Z-R calibration requires raw polar dBZ volumes paired with "
                    "quality-controlled rain-gauge observations. RainViewer raster mosaic PNG "
                    "tiles must never be converted to dBZ."
                ),
            }
        return {
            "allowed": True,
            "status": "ELIGIBLE_FOR_OFFLINE_ZR",
            "reason": "Raw dBZ reflectivity and gauge pairs verified.",
        }
