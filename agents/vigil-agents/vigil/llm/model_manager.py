from __future__ import annotations

from vigil.llm.adapter import OpenAICompatibleAdapter
from vigil.llm.credentials import CredentialStore
from vigil.llm.model_catalog import ModelCatalog, ModelCatalogError
from vigil.llm.provider_registry import get_provider


class ModelManager:
    def __init__(self, store, cache_dir) -> None:
        self.store = store
        self.credentials = CredentialStore(cache_dir.parent / "provider-credentials.json")
        self.catalog = ModelCatalog(cache_dir)

    def assignment(self, agent_id: str) -> tuple[str, str]:
        return self.store.get_assignment(agent_id)

    def assign(self, agent_id: str, provider: str, model_id: str) -> None:
        if agent_id not in {"orchestrator", "triage", "malware", "hunter"}:
            raise ValueError("unknown agent")
        if provider == "offline":
            if model_id != "deterministic-readonly-v1":
                raise ValueError("unsupported offline model")
        else:
            get_provider(provider)
            if not self.credentials.configured(provider):
                raise ValueError(f"API key is not configured for {provider}")
        self.store.set_assignment(agent_id, provider, model_id)

    async def models(self, provider_id: str, refresh: bool = False, transport=None):
        key = self.credentials.get(provider_id)
        if not key:
            raise RuntimeError(f"missing API key for {provider_id}")
        return await self.catalog.fetch(get_provider(provider_id), key, refresh=refresh, transport=transport)

    async def configure_provider(self, provider_id: str, api_key: str, *, transport=None):
        provider = get_provider(provider_id)
        value = api_key.strip()
        if len(value) < 8 or len(value) > 10_000 or any(ord(char) < 32 for char in value):
            raise ValueError("API key format is invalid")
        # Validate the replacement before persisting it, so a mistyped key
        # cannot overwrite a working credential.
        models, stale = await self.catalog.fetch(provider, value, refresh=True, transport=transport)
        if stale:
            raise ModelCatalogError("provider is unavailable; API key was not changed")
        self.credentials.set(provider_id, value)
        return models, stale

    def adapter_for(self, agent_id: str):
        provider_id, model_id = self.assignment(agent_id)
        if provider_id == "offline":
            return None
        key = self.credentials.get(provider_id)
        if not key:
            raise RuntimeError(f"missing API key for assigned provider {provider_id}")
        return OpenAICompatibleAdapter(get_provider(provider_id), model_id, key)

    async def probe_tool_capability(self, agent_id: str, *, transport=None) -> str:
        provider_id, model_id = self.assignment(agent_id)
        if provider_id == "offline":
            return "not_applicable"
        key = self.credentials.get(provider_id)
        if not key:
            raise RuntimeError(f"missing API key for assigned provider {provider_id}")
        adapter = OpenAICompatibleAdapter(get_provider(provider_id), model_id, key, transport=transport)
        probe_tool = {
            "type": "function",
            "function": {
                "name": "vigil_capability_probe",
                "description": "Return a harmless constant to verify structured tool calling.",
                "parameters": {"type": "object", "properties": {"value": {"type": "string", "const": "ok"}}, "required": ["value"], "additionalProperties": False},
            },
        }
        response = await adapter.complete(
            messages=[{"role": "user", "content": "Call vigil_capability_probe exactly once with value ok. Do not answer in prose."}],
            tools=[probe_tool],
        )
        supported = any(call.get("function", {}).get("name") == "vigil_capability_probe" for call in (response.get("tool_calls") or []))
        capability = "supported" if supported else "unsupported"
        self.store.set_model_capability(provider_id, model_id, capability)
        return capability

    def capability(self, agent_id: str) -> dict[str, str]:
        provider_id, model_id = self.assignment(agent_id)
        if provider_id == "offline":
            return {"capability": "not_applicable", "checked_at": ""}
        return self.store.get_model_capability(provider_id, model_id) or {"capability": "unverified", "checked_at": ""}

