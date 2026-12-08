from __future__ import annotations

import json
import os
from pathlib import Path

from vigil.llm.provider_registry import get_provider


class CredentialStore:
    """Write-only provider credentials with environment fallback.

    UI-managed keys live in the agents configuration volume with mode 0600.
    The file is re-read on every access because the API and worker are separate
    processes sharing the same volume.
    """

    def __init__(self, path: Path | None = None) -> None:
        self.path = path

    def _stored(self) -> dict[str, str]:
        if self.path is None or not self.path.exists():
            return {}
        try:
            data = json.loads(self.path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return {}
        return {str(key): str(value) for key, value in data.items() if isinstance(value, str)} if isinstance(data, dict) else {}

    def _write(self, data: dict[str, str]) -> None:
        if self.path is None:
            raise RuntimeError("persistent credential storage is not configured")
        self.path.parent.mkdir(parents=True, exist_ok=True)
        temporary = self.path.with_suffix(".tmp")
        temporary.write_text(json.dumps(data), encoding="utf-8")
        temporary.chmod(0o600)
        temporary.replace(self.path)
        self.path.chmod(0o600)

    def get(self, provider_id: str) -> str | None:
        provider = get_provider(provider_id)
        if value := self._stored().get(provider.provider_id):
            return value
        for name in provider.env_names:
            if value := os.getenv(name):
                return value
        return None

    def configured(self, provider_id: str) -> bool:
        return bool(self.get(provider_id))

    def set(self, provider_id: str, api_key: str) -> None:
        provider = get_provider(provider_id)
        value = api_key.strip()
        if len(value) < 8 or len(value) > 10_000 or any(ord(char) < 32 for char in value):
            raise ValueError("API key format is invalid")
        data = self._stored()
        data[provider.provider_id] = value
        self._write(data)

    def remove(self, provider_id: str) -> None:
        provider = get_provider(provider_id)
        data = self._stored()
        if provider.provider_id in data:
            del data[provider.provider_id]
            self._write(data)

