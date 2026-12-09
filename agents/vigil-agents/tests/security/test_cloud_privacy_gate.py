import json
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from vigil.agents.registry import build_registry
from vigil.api.app import create_app
from vigil.core.database import VigilStore
from vigil.core.models import AgentRequest, AgentStatus, AlertEnvelope
from vigil.core.settings import Settings
from vigil.llm.adapter import CloudEgressBlockedError, OpenAICompatibleAdapter
from vigil.llm.privacy_gate import enforce_cloud_egress
from vigil.llm.provider_registry import get_provider

FIXTURES_DIR = Path(__file__).resolve().parents[2] / "fixtures"


def _settings(tmp_path: Path, *, connector_mode: str = "mock", cloud_egress_mode: str = "disabled") -> Settings:
    s = Settings(
        data_dir=tmp_path / "data",
        config_dir=tmp_path / "config",
        database_url="sqlite+pysqlite:///:memory:",
        connector_mode=connector_mode,
        cloud_egress_mode=cloud_egress_mode,
        api_token="test-token",
        fixture_dir=FIXTURES_DIR,
        analysis_dir=FIXTURES_DIR / "safe_samples",
    )
    s.prepare()
    return s


@pytest.mark.asyncio
async def test_adapter_blocks_by_default_before_network_call():
    called = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal called
        called += 1
        return httpx.Response(200, json={"choices": [{"message": {"content": "ok"}}]})

    adapter = OpenAICompatibleAdapter(
        get_provider("deepseek"),
        "deepseek-chat",
        "sk-fake-test-token",
        transport=httpx.MockTransport(handler),
    )
    with pytest.raises(CloudEgressBlockedError):
        await adapter.complete(messages=[{"role": "user", "content": "hi"}], tools=[])
    assert called == 0


@pytest.mark.asyncio
async def test_disabled_mode_blocks_cloud_agent_without_silent_fallback(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("NVIDIA_API_KEY", "nvapi-fake-test-token")
    settings = _settings(tmp_path, connector_mode="mock", cloud_egress_mode="disabled")
    store = VigilStore(settings.database_url)
    store.set_assignment("triage", "nvidia", "nvidia/nemotron-3.5-lightning-30b-a3b")
    registry = build_registry(settings=settings, store=store, load_external_plugins=False)

    payload = json.loads((FIXTURES_DIR / "alerts" / "ssh_bruteforce.json").read_text(encoding="utf-8"))
    alert = AlertEnvelope.from_payload(payload, source="fixture")
    result = await registry.create("triage").run(AgentRequest(alert=alert))

    assert result.run_status == AgentStatus.FAILED
    assert result.model_provider == "nvidia"
    assert any("privacy policy" in gap.lower() for gap in result.evidence_gaps)


@pytest.mark.asyncio
async def test_disabled_mode_blocks_probe_and_api_returns_409(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("NVIDIA_API_KEY", "nvapi-fake-test-token")
    called = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal called
        called += 1
        return httpx.Response(200, text="data: [DONE]\n\n", headers={"content-type": "text/event-stream"})

    settings = _settings(tmp_path, connector_mode="mock", cloud_egress_mode="disabled")
    store = VigilStore(settings.database_url)
    store.set_assignment("triage", "nvidia", "nvidia/nemotron-3.5-lightning-30b-a3b")
    registry = build_registry(settings=settings, store=store, load_external_plugins=False)

    with pytest.raises(CloudEgressBlockedError):
        await registry.dependencies.model_manager.probe_tool_capability("triage", transport=httpx.MockTransport(handler))
    assert called == 0

    app = create_app(registry)
    with TestClient(app) as client:
        r = client.post("/api/v1/agents/triage/model/probe", headers={"Authorization": "Bearer test-token"})
        assert r.status_code == 409
        assert r.json()["detail"]["code"] == "model_probe_failed"


def test_synthetic_only_blocks_spoofed_client_markers_and_wazuh_mode():
    spoofed = AlertEnvelope.from_payload(
        {
            "alert_id": "real-host-alert-01",
            "synthetic": True,
            "origin": "synthetic",
            "description": "synthetic fixture SSH login from user real_employee",
            "full_log": "Failed password for real_employee",
        },
        source="synthetic",
    )
    with pytest.raises(CloudEgressBlockedError):
        enforce_cloud_egress("synthetic_only", alert=spoofed, fixture_dir=FIXTURES_DIR, connector_mode="mock")

    real_fixture = json.loads((FIXTURES_DIR / "alerts" / "ssh_bruteforce.json").read_text(encoding="utf-8"))
    verified_alert = AlertEnvelope.from_payload(real_fixture, source="fixture")
    with pytest.raises(CloudEgressBlockedError):
        enforce_cloud_egress("synthetic_only", alert=verified_alert, fixture_dir=FIXTURES_DIR, connector_mode="wazuh")

    with pytest.raises(CloudEgressBlockedError):
        enforce_cloud_egress("allow_all", alert=verified_alert, fixture_dir=FIXTURES_DIR, connector_mode="mock")


def test_synthetic_only_allows_verified_server_fixture_in_mock_mode(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("NVIDIA_API_KEY", "nvapi-fake-test-token")
    settings = _settings(tmp_path, connector_mode="mock", cloud_egress_mode="synthetic_only")
    store = VigilStore(settings.database_url)
    store.set_assignment("triage", "nvidia", "nvidia/nemotron-3.5-lightning-30b-a3b")
    registry = build_registry(settings=settings, store=store, load_external_plugins=False)

    payload = json.loads((FIXTURES_DIR / "alerts" / "ssh_bruteforce.json").read_text(encoding="utf-8"))
    alert = AlertEnvelope.from_payload(payload, source="fixture")
    adapter = registry.dependencies.model_manager.adapter_for("triage", alert=alert)
    assert adapter is not None
    assert adapter.egress_authorized is True


@pytest.mark.asyncio
async def test_offline_deterministic_mode_unaffected_when_cloud_disabled(tmp_path: Path):
    settings = _settings(tmp_path, connector_mode="mock", cloud_egress_mode="disabled")
    store = VigilStore(settings.database_url)
    registry = build_registry(settings=settings, store=store, load_external_plugins=False)

    payload = json.loads((FIXTURES_DIR / "alerts" / "ssh_bruteforce.json").read_text(encoding="utf-8"))
    alert = AlertEnvelope.from_payload(payload, source="fixture")
    result = await registry.create("triage").run(AgentRequest(alert=alert))

    assert result.run_status == AgentStatus.COMPLETED
    assert result.model_provider == "offline"
    assert result.model_id == "deterministic-readonly-v1"


@pytest.mark.asyncio
async def test_privacy_gate_blocks_both_nvidia_and_deepseek_when_disabled(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("NVIDIA_API_KEY", "nvapi-fake-test-token")
    monkeypatch.setenv("DEEPSEEK_API_KEY", "sk-fake-deepseek-token")
    settings = _settings(tmp_path, connector_mode="mock", cloud_egress_mode="disabled")
    store = VigilStore(settings.database_url)
    store.set_assignment("orchestrator", "nvidia", "nvidia/nemotron-3-ultra-550b-a55b")
    store.set_assignment("triage", "deepseek", "deepseek-chat")
    registry = build_registry(settings=settings, store=store, load_external_plugins=False)

    payload = json.loads((FIXTURES_DIR / "alerts" / "ssh_bruteforce.json").read_text(encoding="utf-8"))
    alert = AlertEnvelope.from_payload(payload, source="fixture")
    for agent_id, expected_provider in (("orchestrator", "nvidia"), ("triage", "deepseek")):
        res = await registry.create(agent_id).run(AgentRequest(alert=alert))
        assert res.run_status == AgentStatus.FAILED
        assert res.model_provider == expected_provider
        assert any("privacy policy" in gap.lower() for gap in res.evidence_gaps)


@pytest.mark.asyncio
async def test_credential_config_catalog_and_assignment_work_when_egress_disabled(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("VIGIL_WAZUH_INDEXER_URL", "https://127.0.0.1:9200")
    monkeypatch.setenv("VIGIL_WAZUH_INDEXER_USERNAME", "readall")
    monkeypatch.setenv("VIGIL_WAZUH_INDEXER_PASSWORD", "test-indexer-pass")
    settings = _settings(tmp_path, connector_mode="wazuh", cloud_egress_mode="disabled")
    store = VigilStore(settings.database_url)
    registry = build_registry(settings=settings, store=store, load_external_plugins=False)
    manager = registry.dependencies.model_manager

    calls: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(request.url.path)
        if request.url.path.endswith("/models"):
            return httpx.Response(200, json={"data": [{"id": "nvidia/nemotron-3-ultra-550b-a55b"}]})
        return httpx.Response(200, text="data: [DONE]\n\n", headers={"content-type": "text/event-stream"})

    transport = httpx.MockTransport(handler)
    models, stale = await manager.configure_provider("nvidia", "nvapi-valid-test-key", transport=transport)
    assert stale is False
    assert [m.model_id for m in models] == ["nvidia/nemotron-3-ultra-550b-a55b"]
    assert manager.credentials.get("nvidia") == "nvapi-valid-test-key"

    listed, listed_stale = await manager.models("nvidia", refresh=True, transport=transport)
    assert listed_stale is False
    assert len(listed) == 1

    manager.assign("orchestrator", "nvidia", "nvidia/nemotron-3-ultra-550b-a55b")
    assert manager.assignment("orchestrator") == ("nvidia", "nvidia/nemotron-3-ultra-550b-a55b")

    # Privacy gate still blocks inference/probe when egress is disabled.
    with pytest.raises(CloudEgressBlockedError):
        await manager.probe_tool_capability("orchestrator", transport=transport)
    with pytest.raises(CloudEgressBlockedError):
        manager.adapter_for("orchestrator")
    assert all(path.endswith("/models") for path in calls)


def test_credential_storage_oserror_returns_503(tmp_path: Path, monkeypatch):
    settings = _settings(tmp_path, connector_mode="mock", cloud_egress_mode="disabled")
    store = VigilStore(settings.database_url)
    registry = build_registry(settings=settings, store=store, load_external_plugins=False)
    manager = registry.dependencies.model_manager
    manager.credentials.set("nvidia", "nvapi-existing-secret")

    async def fake_fetch(*args, **kwargs):
        return [], False

    monkeypatch.setattr(manager.catalog, "fetch", fake_fetch)
    monkeypatch.setattr(manager.credentials, "set", lambda *args, **kwargs: (_ for _ in ()).throw(PermissionError("read-only volume")))
    monkeypatch.setattr(manager.credentials, "remove", lambda *args, **kwargs: (_ for _ in ()).throw(PermissionError("read-only volume")))

    app = create_app(registry)
    headers = {"Authorization": "Bearer test-token"}
    with TestClient(app) as client:
        r_put = client.put("/api/v1/providers/nvidia/credential", headers=headers, json={"api_key": "nvapi-replacement-key"})
        assert r_put.status_code == 503
        assert r_put.json()["detail"]["code"] == "credential_storage_error"

        r_del = client.delete("/api/v1/providers/nvidia/credential", headers=headers)
        assert r_del.status_code == 503
        assert r_del.json()["detail"]["code"] == "credential_storage_error"
