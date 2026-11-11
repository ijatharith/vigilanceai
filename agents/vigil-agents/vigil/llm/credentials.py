from __future__ import annotations

import os

from vigil.llm.provider_registry import get_provider


class CredentialStore:
    def get(self, provider_id: str) -> str | None:
        provider = get_provider(provider_id)
        for name in provider.env_names:
            if value := os.getenv(name):
                return value
        return None

    def configured(self, provider_id: str) -> bool:
        return bool(self.get(provider_id))

