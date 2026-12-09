"""Fail-closed server-side privacy gate for outbound cloud LLM inference."""
from __future__ import annotations

import hashlib
import json
from functools import lru_cache
from pathlib import Path
from typing import Any

from vigil.core.models import AlertEnvelope
from vigil.llm.adapter import CloudEgressBlockedError


def canonical_alert_hash(raw_alert: dict[str, Any]) -> str:
    encoded = json.dumps(raw_alert, sort_keys=True, separators=(",", ":"), default=str).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


@lru_cache(maxsize=8)
def _cached_fixture_hashes(alerts_dir_str: str) -> frozenset[str]:
    alerts_dir = Path(alerts_dir_str)
    if not alerts_dir.is_dir():
        return frozenset()
    hashes: set[str] = set()
    for path in sorted(alerts_dir.glob("*.json")):
        try:
            payload = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        if isinstance(payload, dict) and payload:
            raw = payload.get("alert", payload)
            if isinstance(raw, dict) and raw:
                hashes.add(canonical_alert_hash(raw))
    return frozenset(hashes)


def trusted_fixture_hashes(fixture_dir: Path | None) -> frozenset[str]:
    if fixture_dir is None:
        return frozenset()
    return _cached_fixture_hashes(str(fixture_dir / "alerts"))


def is_trusted_synthetic_alert(
    alert: AlertEnvelope | None,
    *,
    fixture_dir: Path | None,
    connector_mode: str,
) -> bool:
    """Authorize cloud inference ONLY for server-owned fixtures when live Wazuh tools are off."""
    if connector_mode != "mock" or alert is None or not alert.original_alert:
        return False
    return canonical_alert_hash(alert.original_alert) in trusted_fixture_hashes(fixture_dir)


def enforce_cloud_egress(
    mode: str,
    *,
    alert: AlertEnvelope | None = None,
    fixture_dir: Path | None = None,
    connector_mode: str = "wazuh",
    is_probe: bool = False,
) -> None:
    normalized = (mode or "disabled").strip().lower()
    if normalized in {"allow_real", "enabled"}:
        # Explicit operator opt-in: real alerts and Wazuh tool output are sent
        # verbatim to the assigned cloud provider. Never the default.
        # "enabled" is the alias already used in VM101's .env.
        return
    if normalized != "synthetic_only":
        raise CloudEgressBlockedError(
            "External cloud LLM inference is disabled by server privacy policy "
            "(VIGIL_CLOUD_EGRESS_MODE=disabled). Use offline deterministic agents "
            "or explicitly authorize synthetic_only, allow_real or enabled mode."
        )
    if is_probe:
        return
    if not is_trusted_synthetic_alert(alert, fixture_dir=fixture_dir, connector_mode=connector_mode):
        raise CloudEgressBlockedError(
            "External cloud LLM inference blocked: only server-verified synthetic alert fixtures "
            "with VIGIL_CONNECTOR_MODE=mock are permitted under synthetic_only policy. "
            "Real or unverified telemetry is never sent externally."
        )
