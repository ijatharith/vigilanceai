"""Isolated functional QA test suite for vigil-agents routes, runtime, normalizer, and privacy gate."""

from __future__ import annotations

import asyncio
import json
from datetime import datetime, timezone
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from vigil.agents.registry import build_registry
from vigil.api.app import create_app
from vigil.core.database import VigilStore
from vigil.core.models import (
    AgentRequest,
    AgentResult,
    AgentStatus,
    AlertEnvelope,
    EvidenceClaim,
    EvidenceRecord,
    NormalizedEventKind,
    ObservedFact,
    SecurityAssessment,
)
from vigil.core.settings import Settings
from vigil.core.validation import EvidenceValidator
from vigil.integrations.wazuh.normalizer import normalize_hit, normalize_mock_event
from vigil.workers.investigation_worker import process_one

FIXTURES_DIR = Path(__file__).resolve().parents[2] / "fixtures"


def _settings(tmp_path: Path, *, connector_mode: str = "mock", cloud_egress_mode: str = "disabled", api_token: str | None = "test-token") -> Settings:
    s = Settings(
        data_dir=tmp_path / "data",
        config_dir=tmp_path / "config",
        database_url="sqlite+pysqlite:///:memory:",
        connector_mode=connector_mode,
        cloud_egress_mode=cloud_egress_mode,
        api_token=api_token,
        fixture_dir=FIXTURES_DIR,
        analysis_dir=FIXTURES_DIR / "safe_samples",
    )
    s.prepare()
    return s


def test_auth_payload_guards_and_health_endpoints(tmp_path: Path):
    s = _settings(tmp_path)
    reg = build_registry(settings=s, store=VigilStore(s.database_url), load_external_plugins=False)
    client = TestClient(create_app(reg))

    # Public liveness/readiness
    assert client.get("/health").json() == {"status": "ok", "service": "vigil"}
    ready = client.get("/ready")
    assert ready.status_code == 200
    assert ready.json() == {"status": "ready", "connector_mode": "mock", "cloud_egress_mode": "disabled"}

    # Missing or bad bearer token -> 401
    assert client.get("/api/v1/agents").status_code == 401
    assert client.get("/api/v1/agents", headers={"Authorization": "Bearer wrong"}).status_code == 401

    # Unconfigured API token -> 503
    s_no_tok = _settings(tmp_path / "notok", api_token=None)
    reg_no_tok = build_registry(settings=s_no_tok, store=VigilStore(s_no_tok.database_url), load_external_plugins=False)
    client_no_tok = TestClient(create_app(reg_no_tok))
    assert client_no_tok.get("/api/v1/agents", headers={"Authorization": "Bearer anything"}).status_code == 503

    headers = {"Authorization": "Bearer test-token"}
    # Empty alert & oversized payload (>256 KiB) & naive timestamp
    assert client.post("/api/v1/investigations", json={"alert": {}}, headers=headers).status_code == 422
    big = {"alert": {"alert_id": "big", "blob": "x" * (270 * 1024)}}
    assert client.post("/api/v1/investigations", json=big, headers=headers).status_code == 413
    naive = {"alert": {"alert_id": "naive-ts", "observed_at": "2026-12-09T10:00:00"}}
    assert client.post("/api/v1/investigations", json=naive, headers=headers).status_code == 422


def test_offline_idempotency_delegation_worker_and_delete(tmp_path: Path):
    s = _settings(tmp_path)
    reg = build_registry(settings=s, store=VigilStore(s.database_url), load_external_plugins=False)
    client = TestClient(create_app(reg))
    headers = {"Authorization": "Bearer test-token"}

    # SSH brute-force fixture -> offline orchestrator -> triage delegation
    ssh_payload = json.loads((FIXTURES_DIR / "alerts" / "ssh_bruteforce.json").read_text(encoding="utf-8"))
    r1 = client.post("/api/v1/investigations", json=ssh_payload, headers={**headers, "X-Idempotency-Key": "ssh-k1"})
    assert r1.status_code == 202
    case_id = r1.json()["case_id"]
    assert r1.json()["created"] is True

    # Identical idempotency key reuses case
    r2 = client.post("/api/v1/investigations", json=ssh_payload, headers={**headers, "X-Idempotency-Key": "ssh-k1"})
    assert r2.status_code == 202
    assert r2.json()["created"] is False
    assert r2.json()["case_id"] == case_id

    # Cannot delete queued case -> 409 case_running
    del_running = client.delete(f"/api/v1/investigations/{case_id}", headers=headers)
    assert del_running.status_code == 409
    assert del_running.json()["detail"]["code"] == "case_running"

    # Run worker -> completed + CaseReport + offline labeling
    assert asyncio.run(process_one(reg)) is True
    st = client.get(f"/api/v1/investigations/{case_id}", headers=headers).json()
    assert st["terminal"] is True
    assert st["report_ready"] is True
    assert {r["agent_id"] for r in st["agent_runs"]} == {"orchestrator", "triage"}
    assert all(r["model_provider"] == "offline" and r["model_id"] == "deterministic-readonly-v1" for r in st["agent_runs"])
    assert all(r["narrative"] is None for r in st["agent_runs"])

    rep = client.get(f"/api/v1/investigations/{case_id}/report", headers=headers).json()
    assert rep["response_executed"] is False
    assert rep["analyst_review_required"] is True

    # Delete finished case succeeds, second delete 404
    assert client.delete(f"/api/v1/investigations/{case_id}", headers=headers).status_code == 200
    assert client.delete(f"/api/v1/investigations/{case_id}", headers=headers).status_code == 404


@pytest.mark.asyncio
async def test_offline_specialist_routing_for_malware_and_hunter_and_minimal_alert(tmp_path: Path):
    s = _settings(tmp_path)
    reg = build_registry(settings=s, store=VigilStore(s.database_url), load_external_plugins=False)

    file_payload = json.loads((FIXTURES_DIR / "alerts" / "suspicious_file.json").read_text(encoding="utf-8"))
    file_res = await reg.create("orchestrator").run(AgentRequest(alert=AlertEnvelope.from_payload(file_payload, source="test")))
    assert any(r.agent_id == "malware" for r in file_res.specialist_results)

    hunt_payload = json.loads((FIXTURES_DIR / "alerts" / "hunt_scenario.json").read_text(encoding="utf-8"))
    hunt_res = await reg.create("orchestrator").run(AgentRequest(alert=AlertEnvelope.from_payload(hunt_payload, source="test")))
    assert any(r.agent_id == "hunter" for r in hunt_res.specialist_results)

    # Minimal alert with no IP/host/user triggers fail-closed scope denial -> PARTIAL without crash
    min_res = await reg.create("orchestrator").run(AgentRequest(alert=AlertEnvelope.from_payload({"description": "unscoped alert"}, source="test")))
    assert min_res.run_status == AgentStatus.PARTIAL
    assert min_res.specialist_results[0].agent_id == "triage"
    assert min_res.response_executed is False


def test_evidence_validator_catches_ungrounded_claims_and_prohibited_phrases():
    now = datetime.now(timezone.utc)
    ev = EvidenceRecord(
        evidence_id="ev-1",
        case_id="case-1",
        native_event_id="n-1",
        source_type="wazuh_indexer",
        connector_mode="wazuh",
        normalized_event_kind=NormalizedEventKind.AUTH_FAILED,
        event_count=5,
    )
    res = AgentResult(
        case_id="case-1",
        agent_id="triage",
        run_id="run-1",
        run_status=AgentStatus.COMPLETED,
        security_assessment=SecurityAssessment.SUSPICIOUS,
        model_provider="offline",
        model_id="deterministic-readonly-v1",
        narrative="Confirmed brute force succeeded and response was executed.",
        observed_facts=[
            ObservedFact(statement="Bad ref", evidence_ids=["ev-missing"]),
            ObservedFact(
                statement="Mismatch claim",
                evidence_ids=["ev-1"],
                claims=[EvidenceClaim(evidence_id="ev-1", field_path="event_count", operator="eq", expected_value=99)],
            ),
        ],
        response_executed=True,
        started_at=now,
        completed_at=now,
    )
    errs = EvidenceValidator().validate(res, [ev])
    assert any("unknown evidence" in e for e in errs)
    assert any("unsupported claim" in e for e in errs)
    assert any("confirmed brute force succeeded" in e for e in errs)
    assert any("response was executed" in e for e in errs)
    assert any("cannot execute remediation" in e for e in errs)


def test_wazuh_and_mock_normalizer_edge_cases():
    # Nested audit command, nested sha256, non-numeric firedtimes, missing optional fields
    hit = {
        "_id": "hit-1",
        "_index": "wazuh-alerts-4.x-2026.12.09",
        "_source": {
            "timestamp": "2026-12-09T10:00:00Z",
            "agent": {"id": "002", "name": "testbed"},
            "rule": {"id": "80792", "description": "Audit command run", "firedtimes": "bad-int"},
            "data": {"srcip": "198.51.100.7", "dstuser": "bob", "audit": {"command": "/usr/bin/id"}, "hash": {"sha256": "abc123"}},
        },
    }
    rec = normalize_hit("case-norm", hit, {"host": "testbed"})
    assert rec.normalized_event_kind == NormalizedEventKind.COMMAND
    assert rec.command == "/usr/bin/id"
    assert rec.file_hash == "abc123"
    assert rec.event_count is None
    assert rec.user == "bob"
    assert rec.source_ip == "198.51.100.7"
    assert rec.simulated is False

    # Unknown fallback layout
    unknown_hit = {"_source": {"kind": "other", "rule": {"description": "custom event"}}}
    u_rec = normalize_hit("case-norm", unknown_hit, {})
    assert u_rec.normalized_event_kind == NormalizedEventKind.UNKNOWN
    assert u_rec.native_event_id == "missing-native-id"

    # Mock normalizer classification
    m_rec = normalize_mock_event("case-norm", {"event_id": "m1", "action": "ssh_success", "attempts": 2}, {})
    assert m_rec.normalized_event_kind == NormalizedEventKind.AUTH_SUCCESS
    assert m_rec.event_count == 2
    assert m_rec.simulated is True


@pytest.mark.asyncio
async def test_provider_settings_and_synthetic_only_mock_flow(tmp_path: Path):
    s = _settings(tmp_path, connector_mode="mock", cloud_egress_mode="synthetic_only")
    reg = build_registry(settings=s, store=VigilStore(s.database_url), load_external_plugins=False)
    client = TestClient(create_app(reg))
    headers = {"Authorization": "Bearer test-token"}

    # Providers: ONLY nvidia (preferred) and deepseek; no offline/openai/openrouter
    prov = client.get("/api/v1/providers", headers=headers)
    assert prov.status_code == 200
    prov_body = prov.json()
    assert "offline" not in prov_body
    prov_ids = [p["provider_id"] for p in prov_body["providers"]]
    assert prov_ids == ["nvidia", "deepseek"]
    assert prov_body["providers"][0]["preferred"] is True
    assert prov_body["providers"][0]["recommended_models"]["orchestrator"] == "nvidia/nemotron-3-ultra-550b-a55b"
    assert prov_body["providers"][1]["preferred"] is False

    for unsupported in ("offline", "openai", "openrouter", "unknown"):
        assert client.get(f"/api/v1/providers/{unsupported}/models", headers=headers).status_code == 404
        assert client.put(f"/api/v1/providers/{unsupported}/credential", json={"api_key": "sk-fake-12345678"}, headers=headers).status_code == 404
        assert client.put("/api/v1/agents/triage/model", json={"provider": unsupported, "model_id": "x"}, headers=headers).status_code == 422

    # Invalid assignments rejected
    assert client.put("/api/v1/agents/unknown/model", json={"provider": "nvidia", "model_id": "x"}, headers=headers).status_code == 422
    assert client.put("/api/v1/agents/triage/model", json={"provider": "nvidia", "model_id": "m"}, headers=headers).status_code == 422

    # Configure NVIDIA & DeepSeek independently via MockTransport (zero external network)
    async def configure_mock(pid: str, key: str, host: str, models_json: list[dict[str, str]]):
        def h(request: httpx.Request) -> httpx.Response:
            assert request.url.host == host
            return httpx.Response(200, json={"data": models_json})
        return await reg.dependencies.model_manager.configure_provider(pid, key, transport=httpx.MockTransport(h))

    nv_models, nv_stale = await configure_mock(
        "nvidia",
        "nvapi-fake-test-key-1234",
        "integrate.api.nvidia.com",
        [{"id": "nvidia/nemotron-3-ultra-550b-a55b", "name": "Nemotron 3 Ultra 550B"}],
    )
    ds_models, ds_stale = await configure_mock(
        "deepseek",
        "sk-fake-deepseek-key-1234",
        "api.deepseek.com",
        [{"id": "deepseek-chat", "name": "DeepSeek Chat"}],
    )
    assert not nv_stale and nv_models[0].model_id == "nvidia/nemotron-3-ultra-550b-a55b"
    assert not ds_stale and ds_models[0].model_id == "deepseek-chat"

    assert client.put("/api/v1/agents/orchestrator/model", json={"provider": "nvidia", "model_id": "nvidia/nemotron-3-ultra-550b-a55b"}, headers=headers).status_code == 200
    assert client.put("/api/v1/agents/triage/model", json={"provider": "deepseek", "model_id": "deepseek-chat"}, headers=headers).status_code == 200
    listed = {a["agent_id"]: (a["provider"], a["model_id"]) for a in client.get("/api/v1/agents", headers=headers).json()["agents"]}
    assert listed["orchestrator"] == ("nvidia", "nvidia/nemotron-3-ultra-550b-a55b")
    assert listed["triage"] == ("deepseek", "deepseek-chat")
    assert listed["malware"][0] == "offline"  # unassigned internal default still preserved

    # Clear error messages for 401/402/404/429 without fallback across both providers
    from vigil.llm.adapter import OpenAICompatibleAdapter, ProviderInferenceError
    from vigil.llm.provider_registry import get_provider
    for status_code, body_json, substr in (
        (401, {"error": "invalid api key"}, "credential"),
        (402, {"error": "insufficient balance"}, "balance"),
        (404, {"error": "model not found"}, "unavailable"),
        (429, {"error": "quota exceeded"}, "quota"),
        (429, {"error": "too many requests"}, "rate limit"),
    ):
        err_adapter = OpenAICompatibleAdapter(
            get_provider("deepseek"),
            "deepseek-chat",
            "sk-fake",
            transport=httpx.MockTransport(lambda _r, sc=status_code, b=body_json: httpx.Response(sc, json=b)),
            egress_authorized=True,
        )
        with pytest.raises(ProviderInferenceError) as exc:
            await err_adapter.complete(messages=[{"role": "user", "content": "hi"}], tools=[])
        assert substr in str(exc.value).lower()

    # Synthetic-only + mock allows tracked fixture with MockTransport adapter on DeepSeek too
    ssh_payload = json.loads((FIXTURES_DIR / "alerts" / "ssh_bruteforce.json").read_text(encoding="utf-8"))
    alert = AlertEnvelope.from_payload(ssh_payload, source="fixture")
    adapter = reg.dependencies.model_manager.adapter_for("triage", alert=alert)
    assert adapter is not None and adapter.egress_authorized is True

    calls = 0

    def llm_handler(request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        assert request.url.host == "api.deepseek.com"
        if calls == 1:
            return httpx.Response(200, json={
                "choices": [{
                    "message": {
                        "role": "assistant",
                        "content": None,
                        "tool_calls": [{
                            "id": "call_1",
                            "type": "function",
                            "function": {"name": "search_authentication_events", "arguments": json.dumps({
                                "source_ip": alert.asset_scope.source_ips[0],
                                "start": alert.asset_scope.time_window.start.isoformat(),
                                "end": alert.asset_scope.time_window.end.isoformat(),
                            })},
                        }],
                    }
                }]
            })
        return httpx.Response(200, json={"choices": [{"message": {"role": "assistant", "content": "Grounded review of SSH events completed."}}]})

    adapter.transport = httpx.MockTransport(llm_handler)
    from vigil.core.models import CaseContext
    from vigil.core.tool_registry import ToolRegistry

    triage = reg.create("triage")
    tool_registry = ToolRegistry(set(triage.get_config().allowed_tools), 6)
    for spec in triage.get_tool_specs():
        tool_registry.register(spec)

    runtime_res = await reg.dependencies.runtime.execute(
        context=CaseContext(
            case_id="case-synth-1",
            alert=alert,
            agent_id="triage",
            run_id="run-synth-1",
            scope=alert.asset_scope,
            model_provider="deepseek",
            model_id="deepseek-chat",
            purpose="test",
            memory=[],
        ),
        instructions="Test",
        skills=[],
        registry=tool_registry,
        model_adapter=adapter,
    )
    assert calls == 2
    assert runtime_res.rounds == 2
    assert runtime_res.tool_calls[0].status == "completed"
    assert runtime_res.narrative == "Grounded review of SSH events completed."
