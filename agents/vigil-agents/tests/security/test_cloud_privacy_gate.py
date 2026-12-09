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
        get_provider("openai"),
        "gpt-4o-mini",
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


def test_allow_real_is_an_explicit_opt_in_for_real_telemetry():
    real_alert = AlertEnvelope.from_payload({"rule": {"id": "5710"}, "agent": {"id": "002"}, "data": {"srcip": "203.0.113.7"}}, source="wazuh")
    # Explicit opt-in lets real Wazuh alerts reach the assigned provider.
    enforce_cloud_egress("allow_real", alert=real_alert, fixture_dir=FIXTURES_DIR, connector_mode="wazuh")
    enforce_cloud_egress(" ALLOW_REAL ", alert=real_alert, connector_mode="wazuh")
    enforce_cloud_egress("enabled", alert=real_alert, connector_mode="wazuh")
    # Default and near-miss values stay fail-closed.
    for mode in ("disabled", "", "allow-real", "allow_real_x", "enable", "synthetic_only"):
        with pytest.raises(CloudEgressBlockedError):
            enforce_cloud_egress(mode, alert=real_alert, fixture_dir=FIXTURES_DIR, connector_mode="wazuh")
