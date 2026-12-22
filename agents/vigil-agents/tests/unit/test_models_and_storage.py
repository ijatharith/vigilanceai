import httpx
import pytest

from vigil.core.models import AlertEnvelope
from vigil.llm.model_catalog import ModelCatalogError


def test_per_agent_assignments_persist_independently(registry, monkeypatch):
    monkeypatch.setenv("NVIDIA_API_KEY", "test-key")
    monkeypatch.setenv("DEEPSEEK_API_KEY", "test-key")
    manager = registry.dependencies.model_manager
    manager.assign("triage", "nvidia", "nvidia/nemotron-3.5-lightning-30b-a3b")
    manager.assign("malware", "deepseek", "deepseek-chat")
    assert manager.assignment("triage") == ("nvidia", "nvidia/nemotron-3.5-lightning-30b-a3b")
    assert manager.assignment("malware") == ("deepseek", "deepseek-chat")
    assert manager.assignment("hunter") == ("offline", "deterministic-readonly-v1")


def test_alert_scope_does_not_mean_trust():
    alert = AlertEnvelope.from_payload({"alert": {"attack": "SSH", "ip": "192.0.2.10"}})
    assert alert.asset_scope.source_ips == ["192.0.2.10"]
    assert "trusted" not in alert.model_dump_json().lower()
    assert "authorized" not in alert.model_dump_json().lower()


@pytest.mark.asyncio
async def test_ui_provider_configuration_validates_and_persists_key(registry):
    manager = registry.dependencies.model_manager
    transport = httpx.MockTransport(lambda request: httpx.Response(200, json={"data": [{"id": "deepseek-chat"}, {"id": "deepseek-reasoner"}]}))
    models, stale = await manager.configure_provider("deepseek", "ui-secret-key", transport=transport)
    assert [model.model_id for model in models] == ["deepseek-chat", "deepseek-reasoner"]
    assert stale is False
    assert manager.credentials.get("deepseek") == "ui-secret-key"


@pytest.mark.asyncio
async def test_rejected_replacement_does_not_overwrite_working_key(registry):
    manager = registry.dependencies.model_manager
    manager.credentials.set("deepseek", "working-secret")
    transport = httpx.MockTransport(lambda request: httpx.Response(401, json={"error": "invalid"}))
    with pytest.raises(ModelCatalogError):
        await manager.configure_provider("deepseek", "rejected-secret", transport=transport)
    assert manager.credentials.get("deepseek") == "working-secret"

