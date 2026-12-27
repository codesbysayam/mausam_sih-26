#!/usr/bin/env python3
"""Schema-versioned artifact manifest for calibration provenance & rollback."""

from __future__ import annotations

from dataclasses import asdict, dataclass
from typing import Any, Dict, Optional

CURRENT_SCHEMA_VERSION = "1.0.0"


@dataclass(frozen=True)
class ArtifactManifest:
    artifact_id: str
    layer_id: str
    model_family: str
    version: str
    schema_version: str
    trained_at: str
    matched_pair_count: int
    minimum_sample_gate: int
    deployment_mode: str = "SHADOW_ONLY"
    rollback_target_artifact_id: Optional[str] = None
    baseline_mae: Optional[float] = None
    calibrated_mae: Optional[float] = None
    source_id: str = "open_meteo_best_match"

    def is_compatible(self, expected_schema: str = CURRENT_SCHEMA_VERSION) -> bool:
        return self.schema_version == expected_schema

    def is_eligible_for_promotion(self) -> bool:
        if self.layer_id in ("radar", "mosdac"):
            return False
        if self.matched_pair_count < self.minimum_sample_gate:
            return False
        if self.baseline_mae is None or self.calibrated_mae is None:
            return False
        return self.calibrated_mae < self.baseline_mae

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)
