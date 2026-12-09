from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class ProviderDefinition:
    provider_id: str
    display_name: str
    base_url: str
    env_names: tuple[str, ...]
    models_path: str = "/models"
    chat_path: str = "/chat/completions"


PREFERRED_PROVIDER_ID = "nvidia"
PREFERRED_MODELS: dict[str, str] = {
    "orchestrator": "nvidia/nemotron-3-ultra-550b-a55b",
    "triage": "nvidia/nemotron-3.5-lightning-30b-a3b",
    "malware": "nvidia/nemotron-3.5-lightning-30b-a3b",
    "hunter": "nvidia/nemotron-3.5-lightning-30b-a3b",
}

PROVIDERS: dict[str, ProviderDefinition] = {
    "nvidia": ProviderDefinition("nvidia", "NVIDIA NIM", "https://integrate.api.nvidia.com/v1", ("VIGIL_NVIDIA_API_KEY", "NVIDIA_API_KEY")),
    "deepseek": ProviderDefinition("deepseek", "DeepSeek", "https://api.deepseek.com", ("VIGIL_DEEPSEEK_API_KEY", "DEEPSEEK_API_KEY")),
}


def get_provider(provider_id: str) -> ProviderDefinition:
    try:
        return PROVIDERS[provider_id.lower()]
    except KeyError as exc:
        raise ValueError(f"unsupported provider (supported: nvidia, deepseek): {provider_id}") from exc

