"""Isolated functional QA test suite for Vigilance AI backend (non-SOAR routes)."""

from __future__ import annotations

import os
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import AsyncMock

import httpx
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.api import ai_settings, dashboard, investigations, routes, system
from app.core.config import _csv, settings
from app.database.connection import Base, get_db
from app.database.models import Alert, AuditEvent, InvestigationCase, ResponseRequest
from app.integrations import indexer as indexer_mod
from app.integrations.vigil_agents import AgentsServiceError, VigilAgentsClient
from app.main import app


def _make_client():
    engine = create_engine(
        "sqlite+pysqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(bind=engine)
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    return TestClient(app), TestingSessionLocal


def _clear_overrides():
    app.dependency_overrides.clear()


def _sample_wazuh_alert(
    alert_id: str = "wazuh-001",
    *,
    level: int | None = 10,
    rule_id: str = "5763",
    description: str = "SSH brute force attempt",
    agent_id: str = "002",
    agent_name: str = "vigilance-ar-testbed",
    timestamp: str | None = None,
    srcip: str = "203.0.113.10",
    dstuser: str | None = "demo-analyst",
) -> dict:
    ts = timestamp or datetime.now(timezone.utc).isoformat()
    rule = {"id": rule_id, "description": description, "groups": ["syslog", "sshd"]}
    if level is not None:
        rule["level"] = level
    data: dict = {"srcip": srcip}
    if dstuser is not None:
        data["dstuser"] = dstuser
    return {
        "id": alert_id,
        "timestamp": ts,
        "rule": rule,
        "agent": {"id": agent_id, "name": agent_name, "ip": "198.51.100.2"},
        "data": data,
    }


def test_root_and_integrations_settings_mask_secrets(monkeypatch):
    client, _ = _make_client()
    try:
        root = client.get("/")
        assert root.status_code == 200
        assert root.json()["application"] == "Vigilance"

        monkeypatch.setattr(settings, "WAZUH_PASSWORD", "super-secret-pass")
        monkeypatch.setattr(settings, "VIGIL_AGENTS_TOKEN", "agents-secret-token")
        monkeypatch.setattr(settings, "N8N_WEBHOOK_TOKEN", "n8n-secret-token")

        resp = client.get("/api/v1/settings/integrations")
        assert resp.status_code == 200
        body = resp.json()
        assert body["success"] is True
        raw_text = resp.text
        assert "super-secret-pass" not in raw_text
        assert "agents-secret-token" not in raw_text
        assert "n8n-secret-token" not in raw_text
        assert body["data"]["auth"]["enabled"] is False
        assert "soar" in body["data"]
    finally:
        _clear_overrides()


def test_system_health_healthy_degraded_and_down_states(monkeypatch):
    client, _ = _make_client()
    try:
        # 1. All connected -> healthy
        monkeypatch.setattr(system, "DATABASE_URL_CONFIGURED", True)
        monkeypatch.setattr(system, "_database", AsyncMock(return_value={"dialect": "sqlite"}))
        monkeypatch.setattr(settings, "WAZUH_API_URL", "https://127.0.0.1:55000")
        monkeypatch.setattr(settings, "WAZUH_USERNAME", "u")
        monkeypatch.setattr(settings, "WAZUH_PASSWORD", "p")
        monkeypatch.setattr(system.wazuh, "get_manager_status", AsyncMock(return_value={"data": {"affected_items": [{"wazuh-execd": "running"}]}}))
        monkeypatch.setattr(system.indexer, "base_url", "https://127.0.0.1:9200")
        monkeypatch.setattr(indexer_mod, "WAZUH_INDEXER_USERNAME", "u")
        monkeypatch.setattr(indexer_mod, "WAZUH_INDEXER_PASSWORD", "p")
        monkeypatch.setattr(system.indexer, "ping", AsyncMock(return_value={"query_took_ms": 5}))
        monkeypatch.setattr(settings, "VIGIL_AGENTS_URL", "http://127.0.0.1:8100")
        monkeypatch.setattr(settings, "VIGIL_AGENTS_TOKEN", "tok")
        monkeypatch.setattr(system.vigil_agents, "health", AsyncMock(return_value={"status": "ready", "cloud_egress_mode": "disabled"}))
        monkeypatch.setattr(settings, "N8N_WEBHOOK_URL", "http://127.0.0.1:5678/webhook/soar")
        monkeypatch.setattr(settings, "N8N_WEBHOOK_TOKEN", "t1")
        monkeypatch.setattr(settings, "N8N_CALLBACK_TOKEN", "t2")
        monkeypatch.setattr(system, "_n8n", AsyncMock(return_value={"status": "ready", "dry_run": True}))

        r_ok = client.get("/api/v1/health")
        assert r_ok.status_code == 200
        assert r_ok.json()["data"]["overall"] == "healthy"
        assert r_ok.json()["data"]["services"]["wazuh_manager"]["detail"]["daemons_running"] == 1

        # 2. One upstream fails with ConnectError -> degraded, no secret/raw exception leak
        monkeypatch.setattr(
            system.vigil_agents,
            "health",
            AsyncMock(side_effect=AgentsServiceError("AGENTS_UNAVAILABLE", "The agents service is not reachable.", 503)),
        )
        r_deg = client.get("/api/v1/health")
        assert r_deg.status_code == 200
        assert r_deg.json()["data"]["overall"] == "degraded"
        assert r_deg.json()["data"]["services"]["vigil_agents"]["status"] == "unavailable"

        # 3. All unconfigured -> down
        monkeypatch.setattr(system, "DATABASE_URL_CONFIGURED", False)
        monkeypatch.setattr(settings, "WAZUH_API_URL", "")
        monkeypatch.setattr(settings, "WAZUH_HOST", "")
        monkeypatch.setattr(system.indexer, "base_url", "")
        monkeypatch.setattr(settings, "VIGIL_AGENTS_URL", "")
        monkeypatch.setattr(settings, "N8N_WEBHOOK_URL", "")
        r_down = client.get("/api/v1/health")
        assert r_down.status_code == 200
        assert r_down.json()["data"]["overall"] == "down"
        assert all(s["status"] == "not_configured" for s in r_down.json()["data"]["services"].values())
    finally:
        _clear_overrides()


def test_dashboard_empty_and_populated_consistency():
    client, SessionLocal = _make_client()
    try:
        empty = client.get("/api/v1/dashboard/stats")
        assert empty.status_code == 200
        ed = empty.json()["data"]
        assert ed["total_alerts"] == 0
        assert ed["latest_alert_at"] is None
        assert ed["activity"]["buckets"] == []
        assert ed["investigations"] == {"total": 0, "active": 0, "completed": 0, "failed": 0, "awaiting_review": 0}

        now = datetime.now(timezone.utc)
        with SessionLocal() as db:
            db.add_all([
                Alert(alert_id="a-crit", timestamp=now.isoformat(), rule_id="100", rule_description="Critical", severity=14, agent_id="001", agent_name="host1", full_event={}),
                Alert(alert_id="a-high", timestamp=(now - timedelta(hours=1)).isoformat(), rule_id="101", rule_description="High", severity=10, agent_id="001", agent_name="host1", full_event={}),
                Alert(alert_id="a-med", timestamp=(now - timedelta(hours=2)).isoformat(), rule_id="102", rule_description="Med", severity=7, agent_id="002", agent_name="host2", full_event={}),
                Alert(alert_id="a-low", timestamp=(now - timedelta(hours=3)).isoformat(), rule_id="103", rule_description="Low", severity=3, agent_id="002", agent_name="host2", full_event={}),
                Alert(alert_id="a-badts", timestamp="not-a-timestamp", rule_id="104", rule_description="BadTS", severity=5, agent_id="002", agent_name="host2", full_event={}),
            ])
            db.add_all([
                InvestigationCase(case_id="case-111111111111", origin="manual", status="queued", lifecycle_status="new"),
                InvestigationCase(case_id="case-222222222222", origin="manual", status="completed", lifecycle_status="awaiting_review"),
                InvestigationCase(case_id="case-333333333333", origin="manual", status="partial", lifecycle_status="awaiting_review"),
                InvestigationCase(case_id="case-444444444444", origin="manual", status="failed", lifecycle_status="investigating"),
                InvestigationCase(case_id="case-555555555555", origin="manual", status="cancelled", lifecycle_status="closed"),
            ])
            db.commit()

        stats = client.get("/api/v1/dashboard/stats")
        assert stats.status_code == 200
        sd = stats.json()["data"]
        assert sd["total_alerts"] == 5
        assert sd["critical_alerts"] == 1
        assert sd["high_alerts"] == 1
        assert sd["medium_alerts"] == 1
        assert sd["low_alerts"] == 2
        assert len(sd["activity"]["buckets"]) == 24
        bucket_sum = sum(b["critical"] + b["high"] + b["medium"] + b["low"] for b in sd["activity"]["buckets"])
        assert bucket_sum == 4  # bad timestamp safely skipped
        assert sd["investigations"] == {"total": 5, "active": 1, "completed": 2, "failed": 2, "awaiting_review": 2}
    finally:
        _clear_overrides()


def test_dashboard_and_stored_alerts_include_null_severity_as_low():
    """Regression: alerts synced without rule.level (severity=None) must match low counts and filters."""
    client, SessionLocal = _make_client()
    try:
        now = datetime.now(timezone.utc).isoformat()
        with SessionLocal() as db:
            db.add(Alert(
                alert_id="a-null-sev",
                timestamp=now,
                rule_id="999",
                rule_description="Unrated alert",
                severity=None,
                agent_id="002",
                agent_name="host2",
                full_event={"id": "a-null-sev", "rule": {"id": "999", "description": "Unrated alert"}},
            ))
            db.commit()

        stats = client.get("/api/v1/dashboard/stats").json()["data"]
        assert stats["total_alerts"] == 1
        assert stats["low_alerts"] == 1
        assert (stats["critical_alerts"] + stats["high_alerts"] + stats["medium_alerts"] + stats["low_alerts"]) == stats["total_alerts"]

        low_list = client.get("/api/v1/alerts/stored?severity=low")
        assert low_list.status_code == 200
        assert low_list.json()["meta"]["total"] == 1
        assert low_list.json()["data"][0]["alert_id"] == "a-null-sev"
    finally:
        _clear_overrides()


def test_alerts_live_sync_filters_pagination_extraction_and_delete(monkeypatch):
    client, _ = _make_client()
    try:
        now = datetime.now(timezone.utc)
        win_alert = {
            "id": "win-1",
            "timestamp": now.isoformat(),
            "rule": {"id": "60122", "description": "Windows logon failure", "level": 10, "groups": ["windows"], "mitre": {"id": ["T1110"]}},
            "agent": {"id": "001", "name": "Bunny", "ip": "198.51.100.10"},
            "data": {"srcip": "203.0.113.55", "win": {"eventdata": {"targetUserName": "svc-test"}}},
        }
        ssh_alert = _sample_wazuh_alert("ssh-1", level=12, timestamp=(now - timedelta(minutes=5)).isoformat(), dstuser=" ")
        ssh_alert["data"]["srcuser"] = "fallback-user"
        invalid_no_id = {"timestamp": now.isoformat(), "rule": {"id": "1"}}

        # Upstream error mapping on /alerts and /wazuh/status
        monkeypatch.setattr(routes.indexer, "get_alerts", AsyncMock(side_effect=httpx.TimeoutException("slow")))
        r_to = client.get("/api/v1/alerts")
        assert r_to.status_code == 504
        assert r_to.json()["error"]["code"] == "WAZUH_INDEXER_TIMEOUT"

        monkeypatch.setattr(routes.wazuh, "get_manager_status", AsyncMock(side_effect=ValueError("missing")))
        r_cfg = client.get("/api/v1/wazuh/status")
        assert r_cfg.status_code == 503
        assert r_cfg.json()["error"]["code"] == "WAZUH_MANAGER_NOT_CONFIGURED"

        # Sync failure records audit
        r_sync_fail = client.post("/api/v1/alerts/sync")
        assert r_sync_fail.status_code == 504

        # Sync success + deduplication
        monkeypatch.setattr(routes.indexer, "get_alerts", AsyncMock(return_value=[win_alert, ssh_alert, invalid_no_id]))
        r_sync = client.post("/api/v1/alerts/sync")
        assert r_sync.status_code == 200
        assert r_sync.json() == {"success": True, "retrieved": 3, "inserted": 2, "skipped": 1}

        r_sync2 = client.post("/api/v1/alerts/sync")
        assert r_sync2.status_code == 200
        assert r_sync2.json()["inserted"] == 0
        assert r_sync2.json()["skipped"] == 3

        # Stored filters, search, whitespace q, pagination, and extraction
        r_all = client.get("/api/v1/alerts/stored?limit=1&offset=0")
        assert r_all.status_code == 200
        assert r_all.json()["meta"] == {"count": 1, "total": 2, "limit": 1, "offset": 0}
        assert r_all.json()["data"][0]["username"] == "svc-test"
        assert r_all.json()["data"][0]["mitre"] == {"id": ["T1110"]}

        r_ws = client.get("/api/v1/alerts/stored?q=%20%20%20")
        assert r_ws.status_code == 200
        assert r_ws.json()["meta"]["total"] == 2

        r_src = client.get("/api/v1/alerts/stored?q=Bunny")
        assert r_src.json()["meta"]["total"] == 1

        r_crit = client.get("/api/v1/alerts/stored?severity=critical")
        assert r_crit.json()["meta"]["total"] == 1
        assert r_crit.json()["data"][0]["username"] == "fallback-user"

        r_detail = client.get("/api/v1/alerts/stored/win-1")
        assert r_detail.status_code == 200
        assert r_detail.json()["data"]["full_event"]["id"] == "win-1"
        assert client.get("/api/v1/alerts/stored/missing-id").status_code == 404

        # Delete single & delete all confirmation
        assert client.delete("/api/v1/alerts/stored/missing-id").status_code == 404
        assert client.delete("/api/v1/alerts/stored/win-1").status_code == 200
        assert client.delete("/api/v1/alerts/stored").status_code == 422
        del_all = client.delete("/api/v1/alerts/stored?confirm=true")
        assert del_all.status_code == 200
        assert del_all.json()["data"]["deleted"] == 1

        # Audit logs recorded sync failure, sync success, single delete, delete_all
        audits = client.get("/api/v1/audit-logs?action=alerts.sync")
        assert audits.status_code == 200
        assert audits.json()["meta"]["total"] == 3
        assert client.get("/api/v1/audit-logs?result=failure").json()["meta"]["total"] == 1
        assert client.get("/api/v1/audit-logs?result=invalid").status_code == 422
    finally:
        _clear_overrides()


def test_investigations_submission_lifecycle_review_report_and_delete(monkeypatch):
    client, SessionLocal = _make_client()
    try:
        # Empty alert rejected
        assert client.post("/api/v1/ai/investigations", json={"alert": {}}).status_code == 422
        assert client.post("/api/v1/ai/investigations/from-alert/nope").status_code == 404

        # Seed stored alert
        with SessionLocal() as db:
            db.add(Alert(
                alert_id="stored-1",
                timestamp=datetime.now(timezone.utc).isoformat(),
                rule_id="5763",
                rule_description="SSH brute force",
                severity=10,
                agent_id="002",
                agent_name="testbed",
                full_event=_sample_wazuh_alert("stored-1"),
            ))
            db.commit()

        submit_mock = AsyncMock(return_value={"case_id": "case-aaaaaaaaaaaa", "status": "queued", "created": True})
        monkeypatch.setattr(investigations.vigil_agents, "submit", submit_mock)

        # Stored alert submission sets wazuh:<alert_id> idempotency key
        r_sub = client.post("/api/v1/ai/investigations/from-alert/stored-1")
        assert r_sub.status_code == 202
        submit_mock.assert_awaited_once()
        assert submit_mock.call_args.kwargs["idempotency_key"] == "wazuh:stored-1"

        # Manual submission does not set idempotency key
        submit_mock.reset_mock()
        submit_mock.return_value = {"case_id": "case-bbbbbbbbbbbb", "status": "queued", "created": True}
        r_man = client.post("/api/v1/ai/investigations", json={"alert": {"description": "Manual check"}, "origin": "manual"})
        assert r_man.status_code == 202
        assert submit_mock.call_args.kwargs["idempotency_key"] is None

        # Idempotency conflict propagation
        monkeypatch.setattr(
            investigations.vigil_agents,
            "submit",
            AsyncMock(side_effect=AgentsServiceError("IDEMPOTENCY_CONFLICT", "Different content.", 409)),
        )
        r_conf = client.post("/api/v1/ai/investigations/from-alert/stored-1")
        assert r_conf.status_code == 409

        # Review blocked before completion
        r_rev_early = client.post("/api/v1/ai/investigations/case-aaaaaaaaaaaa/review", json={"decision": "findings_accepted"})
        assert r_rev_early.status_code == 409
        assert r_rev_early.json()["error"]["code"] == "CASE_NOT_REVIEWABLE"

        # List investigations refreshes non-terminal case to completed + awaiting_review
        async def fake_status(case_id: str):
            if case_id == "case-aaaaaaaaaaaa":
                return {"case_id": case_id, "status": "completed", "report_ready": True}
            raise AgentsServiceError("AGENTS_UNAVAILABLE", "down", 503)

        monkeypatch.setattr(investigations.vigil_agents, "status", fake_status)
        r_list = client.get("/api/v1/ai/investigations")
        assert r_list.status_code == 200
        assert r_list.json()["meta"]["agents_reachable"] is False
        cases_by_id = {c["case_id"]: c for c in r_list.json()["data"]}
        assert cases_by_id["case-aaaaaaaaaaaa"]["status"] == "completed"
        assert cases_by_id["case-aaaaaaaaaaaa"]["lifecycle_status"] == "awaiting_review"

        # Report caching & recommendations
        monkeypatch.setattr(
            investigations.vigil_agents,
            "report",
            AsyncMock(return_value={
                "case_id": "case-aaaaaaaaaaaa",
                "status": "completed",
                "security_assessment": "inconclusive",
                "next_steps": ["Verify SSH login with operator"],
                "response_executed": False,
            }),
        )
        r_rep = client.get("/api/v1/ai/investigations/case-aaaaaaaaaaaa/report")
        assert r_rep.status_code == 200
        assert client.get("/api/v1/ai/investigations/bad-id/report").status_code == 422

        r_rec = client.get("/api/v1/ai/recommendations")
        assert r_rec.status_code == 200
        assert len(r_rec.json()["data"]) == 1
        assert r_rec.json()["data"][0]["response_executed"] is False

        # Review succeeds after completion
        r_rev = client.post(
            "/api/v1/ai/investigations/case-aaaaaaaaaaaa/review",
            json={"decision": "findings_accepted", "note": "Verified lab test"},
        )
        assert r_rev.status_code == 200
        assert r_rev.json()["data"]["review_decision"] == "findings_accepted"

        # Lifecycle transition guards & resolution requirements
        assert client.put("/api/v1/ai/investigations/case-aaaaaaaaaaaa/lifecycle", json={"status": "new"}).status_code == 409
        assert client.put("/api/v1/ai/investigations/case-aaaaaaaaaaaa/lifecycle", json={"status": "closed"}).status_code == 409
        assert client.put(
            "/api/v1/ai/investigations/case-aaaaaaaaaaaa/lifecycle",
            json={"status": "resolved", "disposition": "benign_expected", "resolution_summary": "   "},
        ).status_code == 422

        r_res = client.put(
            "/api/v1/ai/investigations/case-aaaaaaaaaaaa/lifecycle",
            json={"status": "resolved", "disposition": "benign_expected", "resolution_summary": "Authorized testbed activity"},
        )
        assert r_res.status_code == 200
        assert r_res.json()["data"]["resolved_at"] is not None

        r_close = client.put("/api/v1/ai/investigations/case-aaaaaaaaaaaa/lifecycle", json={"status": "closed"})
        assert r_close.status_code == 200
        closed_at_first = r_close.json()["data"]["closed_at"]
        assert closed_at_first is not None

        # Regression: same-status update on closed case (e.g., assigning owner) must succeed and preserve closed_at
        r_close_meta = client.put(
            "/api/v1/ai/investigations/case-aaaaaaaaaaaa/lifecycle",
            json={"status": "closed", "assigned_to": "analyst-2"},
        )
        assert r_close_meta.status_code == 200
        assert r_close_meta.json()["data"]["assigned_to"] == "analyst-2"
        assert r_close_meta.json()["data"]["closed_at"] == closed_at_first

        # Reopen clears resolution fields
        r_reopen = client.put("/api/v1/ai/investigations/case-aaaaaaaaaaaa/lifecycle", json={"status": "investigating"})
        assert r_reopen.status_code == 200
        assert r_reopen.json()["data"]["resolved_at"] is None
        assert r_reopen.json()["data"]["closed_at"] is None
        assert r_reopen.json()["data"]["disposition"] is None

        # Delete conflict when running preserves local rows
        monkeypatch.setattr(
            investigations.vigil_agents,
            "delete_case",
            AsyncMock(side_effect=AgentsServiceError("CASE_RUNNING", "Running case cannot be deleted.", 409)),
        )
        assert client.delete("/api/v1/ai/investigations/case-aaaaaaaaaaaa").status_code == 409

        # Delete cascade cleans ResponseRequest rows even if upstream copy is already 404
        with SessionLocal() as db:
            db.add(ResponseRequest(
                request_id="req-1",
                case_id="case-aaaaaaaaaaaa",
                action_type="block_ip",
                target="203.0.113.10",
                reason="Test cleanup",
                status="pending_approval",
                dry_run=True,
                execution_mode="dry_run",
                idempotency_key="idem-req-1",
            ))
            db.commit()

        monkeypatch.setattr(
            investigations.vigil_agents,
            "delete_case",
            AsyncMock(side_effect=AgentsServiceError("CASE_NOT_FOUND", "Not found", 404)),
        )
        r_del = client.delete("/api/v1/ai/investigations/case-aaaaaaaaaaaa")
        assert r_del.status_code == 200
        with SessionLocal() as db:
            assert db.query(ResponseRequest).filter(ResponseRequest.case_id == "case-aaaaaaaaaaaa").count() == 0
            assert db.query(InvestigationCase).filter(InvestigationCase.case_id == "case-aaaaaaaaaaaa").count() == 0
    finally:
        _clear_overrides()


def test_ai_settings_validation_error_states_and_audit_logging(monkeypatch):
    client, _ = _make_client()
    try:
        # Invalid / unsupported providers & short key rejected at FastAPI boundary
        assert client.put("/api/v1/ai/providers/unknown/credential", json={"api_key": "sk-12345678"}).status_code == 422
        assert client.put("/api/v1/ai/providers/openai/credential", json={"api_key": "sk-12345678"}).status_code == 422
        assert client.put("/api/v1/ai/providers/openrouter/credential", json={"api_key": "sk-12345678"}).status_code == 422
        assert client.put("/api/v1/ai/providers/nvidia/credential", json={"api_key": "short"}).status_code == 422
        assert client.put("/api/v1/ai/agents/invalid/model", json={"provider": "nvidia", "model_id": "nvidia/nemotron-3.5-lightning-30b-a3b"}).status_code == 422
        assert client.put("/api/v1/ai/agents/triage/model", json={"provider": "offline", "model_id": "deterministic-readonly-v1"}).status_code == 422
        assert client.put("/api/v1/ai/agents/triage/model", json={"provider": "openai", "model_id": "gpt-4o-mini"}).status_code == 422
        assert client.put("/api/v1/ai/agents/triage/model", json={"provider": "nvidia", "model_id": "bad\x00id"}).status_code == 422

        # Upstream credential rejection & privacy-gate probe block
        monkeypatch.setattr(
            ai_settings.vigil_agents,
            "configure_provider",
            AsyncMock(side_effect=AgentsServiceError("CREDENTIAL_REJECTED", "Rejected", 409)),
        )
        assert client.put("/api/v1/ai/providers/nvidia/credential", json={"api_key": "nvapi-fake-secret-value"}).status_code == 409

        monkeypatch.setattr(
            ai_settings.vigil_agents,
            "probe_model",
            AsyncMock(side_effect=AgentsServiceError("MODEL_PROBE_FAILED", "Blocked by privacy policy", 409)),
        )
        r_probe = client.post("/api/v1/ai/agents/triage/model/probe")
        assert r_probe.status_code == 409
        assert r_probe.json()["error"]["code"] == "MODEL_PROBE_FAILED"

        # Successful independent model assignment for NVIDIA and DeepSeek
        monkeypatch.setattr(
            ai_settings.vigil_agents,
            "assign_model",
            AsyncMock(side_effect=[
                {"agent_id": "orchestrator", "provider": "nvidia", "model_id": "nvidia/nemotron-3-ultra-550b-a55b"},
                {"agent_id": "triage", "provider": "deepseek", "model_id": "deepseek-chat"},
            ]),
        )
        assert client.put("/api/v1/ai/agents/orchestrator/model", json={"provider": "nvidia", "model_id": "nvidia/nemotron-3-ultra-550b-a55b"}).status_code == 200
        assert client.put("/api/v1/ai/agents/triage/model", json={"provider": "deepseek", "model_id": "deepseek-chat"}).status_code == 200

        # Audit logs never contain raw API key and are append-only (no write routes)
        audits = client.get("/api/v1/audit-logs")
        assert audits.status_code == 200
        assert "nvapi-fake-secret-value" not in audits.text
        assert client.post("/api/v1/audit-logs", json={}).status_code == 405
        assert client.delete("/api/v1/audit-logs").status_code == 405
    finally:
        _clear_overrides()


def test_config_csv_falls_back_to_default_when_env_empty(monkeypatch):
    monkeypatch.setenv("SOAR_PROTECTED_IPS", "")
    assert _csv("SOAR_PROTECTED_IPS", "192.168.0.0/24,100.64.0.0/10") == ["192.168.0.0/24", "100.64.0.0/10"]
    monkeypatch.setenv("SOAR_PROTECTED_IPS", "   ")
    assert _csv("SOAR_PROTECTED_IPS", "192.168.0.0/24,100.64.0.0/10") == ["192.168.0.0/24", "100.64.0.0/10"]
    monkeypatch.setenv("SOAR_PROTECTED_IPS", "10.0.0.0/8, ")
    assert _csv("SOAR_PROTECTED_IPS", "192.168.0.0/24,100.64.0.0/10") == ["10.0.0.0/8"]
    monkeypatch.setenv("SOAR_ALLOWED_AGENTS", "")
    assert _csv("SOAR_ALLOWED_AGENTS", "") == []


async def _run_client_checks():
    import pytest

    seen_timeouts: list[dict] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen_timeouts.append({"path": request.url.path, "timeout": request.extensions.get("timeout")})
        if request.url.path == "/api/v1/providers/nvidia/credential":
            if request.method == "PUT":
                return httpx.Response(409, json={"detail": {"code": "credential_rejected", "message": "provider rejected the API key"}})
            return httpx.Response(503, json={"detail": {"code": "credential_storage_error", "message": "Unable to persist provider credentials on the server."}})
        if request.url.path == "/api/v1/providers/nvidia/models":
            return httpx.Response(409, json={"detail": {"code": "model_catalog_unavailable", "message": "provider rate limit reached; retry later"}})
        return httpx.Response(500, json={})

    client = VigilAgentsClient("http://127.0.0.1:8100", "test-token", transport=httpx.MockTransport(handler))
    with pytest.raises(AgentsServiceError) as exc_cred:
        await client.configure_provider("nvidia", "nvapi-fake-test")
    assert exc_cred.value.code == "CREDENTIAL_REJECTED"
    assert exc_cred.value.message == "provider rejected the API key"

    with pytest.raises(AgentsServiceError) as exc_cat:
        await client.models("nvidia", refresh=True)
    assert exc_cat.value.code == "MODEL_CATALOG_UNAVAILABLE"
    assert exc_cat.value.message == "provider rate limit reached; retry later"

    with pytest.raises(AgentsServiceError) as exc_store:
        await client.remove_provider_credential("nvidia")
    assert exc_store.value.code == "CREDENTIAL_STORAGE_ERROR"
    assert exc_store.value.status_code == 503
    assert "Unable to persist provider credentials" in exc_store.value.message

    assert all((item["timeout"] or {}).get("read") == 30.0 for item in seen_timeouts[:2])


def test_vigil_agents_client_preserves_credential_and_catalog_errors_and_timeout():
    import asyncio

    asyncio.run(_run_client_checks())
