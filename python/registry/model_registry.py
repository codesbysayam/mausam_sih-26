#!/usr/bin/env python3
"""Shadow-mode model registry supporting explicit promotion and rollback."""

from __future__ import annotations

from dataclasses import replace
from typing import Dict, Optional

from registry.artifact_manifest import ArtifactManifest, CURRENT_SCHEMA_VERSION


class ModelRegistry:
    """In-memory manifest registry that keeps raw upstream outputs active by default."""

    def __init__(self) -> None:
        self._manifests: Dict[str, ArtifactManifest] = {}
        self._active_by_source_layer: Dict[tuple[str, str], str] = {}

    def register(self, manifest: ArtifactManifest) -> None:
        if not manifest.is_compatible(CURRENT_SCHEMA_VERSION):
            raise ValueError(
                f"Incompatible artifact schema version: {manifest.schema_version} != {CURRENT_SCHEMA_VERSION}"
            )
        if manifest.matched_pair_count < manifest.minimum_sample_gate:
            raise ValueError(
                f"Artifact {manifest.artifact_id} fails sample gate "
                f"({manifest.matched_pair_count} < {manifest.minimum_sample_gate})."
            )
        self._manifests[manifest.artifact_id] = replace(manifest, deployment_mode="SHADOW_ONLY")

    def promote(self, artifact_id: str) -> ArtifactManifest:
        manifest = self._manifests[artifact_id]
        if not manifest.is_eligible_for_promotion():
            raise ValueError(f"Artifact {artifact_id} is not eligible for promotion out of shadow mode.")
        key = (manifest.source_id, manifest.layer_id)
        previous = self._active_by_source_layer.get(key)
        updated = replace(
            manifest,
            deployment_mode="ACTIVE_CALIBRATED",
            rollback_target_artifact_id=previous,
        )
        self._manifests[artifact_id] = updated
        self._active_by_source_layer[key] = artifact_id
        return updated

    def rollback(self, layer_id: str, source_id: str = "open_meteo_best_match") -> Optional[ArtifactManifest]:
        key = (source_id, layer_id)
        current_id = self._active_by_source_layer.get(key)
        if current_id is None:
            return None
        current = self._manifests[current_id]
        self._manifests[current_id] = replace(current, deployment_mode="ROLLED_BACK")
        target_id = current.rollback_target_artifact_id
        if target_id and target_id in self._manifests:
            self._active_by_source_layer[key] = target_id
            restored = replace(self._manifests[target_id], deployment_mode="ACTIVE_CALIBRATED")
            self._manifests[target_id] = restored
            return restored
        self._active_by_source_layer.pop(key, None)
        return None
