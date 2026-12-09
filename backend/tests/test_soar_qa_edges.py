import asyncio
import json
from pathlib import Path

import httpx
import pytest
import yaml
from fastapi.testclient import TestClient

from app.api import soar
from app.core.config import settings
from app.database.connection import SessionLocal
from app.database.init_db import initialize_database
from app.database.models import AuditEvent, InvestigationCase, ResponseRequest
from app.main import app
from app.services.soar_policy import PolicyError, check_agent, check_ip, check_user

REPO_ROOT = Path(__file__).resolve().parents[2]
CASE = "case-0123456789ab"
_ORIG_DISPATCH = soar._dispatch


@pytest.fixture()
def client(monkeypatch):
    initialize_database()
    db = SessionLocal()
    db.query(ResponseRequest).delete()
    db.query(AuditEvent).delete()
    if not db.query(InvestigationCase).filter_by(case_id=CASE).first():
        db.add(InvestigationCase(case_id=CASE))
    db.commit()
    db.close()

    monkeypatch.setattr(settings, "N8N_DRY_RUN", True)
    monkeypatch.setattr(settings, "SOAR_ALLOWED_AGENTS", ["002"])
    monkeypatch.setattr(settings, "SOAR_PROTECTED_IPS", ["192.168.0.0/24", "100.64.0.0/10"])
    monkeypatch.setattr(settings, "SOAR_PROTECTED_USERS", ["root", "izzat", "majdi", "administrator", "wazuh", "ossec", "docker"])
    monkeypatch.setattr(settings, "N8N_CALLBACK_TOKEN", "cb-token")
    monkeypatch.setattr(settings, "N8N_WEBHOOK_URL", "http://n8n.test/webhook/vigilance-response")
    monkeypatch.setattr(settings, "N8N_WEBHOOK_TOKEN", "wh-token")

    async def fake_dispatch(row, db):
        row.status = "dispatched"
        db.commit()

    monkeypatch.setattr(soar, "_dispatch", fake_dispatch)
    with TestClient(app) as c:
        yield c


def _create(client, **body):
    payload = {"case_id": CASE, "reason": "Evidence shows malicious activity from this source.", **body}
    return client.post("/api/v1/soar/requests", json=payload)


# --- Create validation & idempotency ---


def test_create_validation_edge_cases(client):
    # Missing case_id on non-undo action
    r = client.post("/api/v1/soar/requests", json={"action_type": "document_finding", "target": "note-1", "reason": "Valid ten-plus char reason."})
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "CASE_REQUIRED"

    # Unknown case_id
    r = _create(client, case_id="case-ffffffffffff", action_type="document_finding", target="note-1")
    assert r.status_code == 404
    assert r.json()["error"]["code"] == "CASE_NOT_FOUND"

    # Missing target on document_finding
    r = _create(client, action_type="document_finding", target="   ")
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "TARGET_REQUIRED"

    # Control characters in target
    r = _create(client, action_type="document_finding", target="bad\nline")
    assert r.status_code == 422

    # Whitespace-only idempotency key rejected
    r = _create(client, action_type="document_finding", target="note-1", idempotency_key="        ")
    assert r.status_code == 422

    # parent_request_id on non-undo action
    r = _create(client, action_type="block_ip", target="203.0.113.7", agent_id="001", parent_request_id="resp-0123456789ab")
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "PARENT_NOT_ALLOWED"

    # Missing parent_request_id on undo action
    r = _create(client, action_type="unblock_ip")
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "PARENT_REQUIRED"


def test_create_idempotency_normal_and_undo(client):
    # Normal request replay
    r1 = _create(client, action_type="block_ip", target="203.0.113.7", agent_id="001", idempotency_key="qa-idem-key-1")
    r2 = _create(client, action_type="block_ip", target="203.0.113.7", agent_id="001", idempotency_key="qa-idem-key-1")
    assert r1.status_code == 201 and r1.json()["meta"]["created"] is True
    assert r2.status_code == 201 and r2.json()["meta"]["created"] is False
    assert r1.json()["data"]["request_id"] == r2.json()["data"]["request_id"]

    # Complete parent so it can be undone
    parent_id = r1.json()["data"]["request_id"]
    assert client.post(f"/api/v1/soar/requests/{parent_id}/decision", json={"decision": "approve"}).status_code == 200
    assert client.post(
        "/api/v1/soar/callback",
        json={"request_id": parent_id, "status": "dry_run_completed"},
        headers={"Authorization": "Bearer cb-token"},
    ).status_code == 200

    # Undo request replay with identical idempotency_key should return existing row, not 409
    u1 = _create(client, action_type="unblock_ip", parent_request_id=parent_id, idempotency_key="qa-undo-idem-1")
    u2 = _create(client, action_type="unblock_ip", parent_request_id=parent_id, idempotency_key="qa-undo-idem-1")
    assert u1.status_code == 201 and u1.json()["meta"]["created"] is True
    assert u2.status_code == 201 and u2.json()["meta"]["created"] is False
    assert u1.json()["data"]["request_id"] == u2.json()["data"]["request_id"]


# --- Approve / Reject / Delete status guards ---


def test_decision_and_delete_status_guards(client):
    assert client.post("/api/v1/soar/requests/resp-000000000000/decision", json={"decision": "approve"}).status_code == 404
    assert client.delete("/api/v1/soar/requests/resp-000000000000").status_code == 404

    req = _create(client, action_type="block_ip", target="203.0.113.7", agent_id="001").json()["data"]
    rid = req["request_id"]

    # Reject once -> succeeds; second decision -> 409 RESPONSE_ALREADY_DECIDED
    d1 = client.post(f"/api/v1/soar/requests/{rid}/decision", json={"decision": "reject", "note": "False positive"})
    assert d1.status_code == 200
    assert d1.json()["data"]["status"] == "rejected"
    assert d1.json()["data"]["decision_note"] == "False positive"

    d2 = client.post(f"/api/v1/soar/requests/{rid}/decision", json={"decision": "approve"})
    assert d2.status_code == 409
    assert d2.json()["error"]["code"] == "RESPONSE_ALREADY_DECIDED"

    # Rejected request can be deleted
    del_rej = client.delete(f"/api/v1/soar/requests/{rid}")
    assert del_rej.status_code == 200

    # Dispatched request cannot be deleted
    req2 = _create(client, action_type="block_ip", target="203.0.113.8", agent_id="001").json()["data"]
    rid2 = req2["request_id"]
    assert client.post(f"/api/v1/soar/requests/{rid2}/decision", json={"decision": "approve"}).status_code == 200
    del_disp = client.delete(f"/api/v1/soar/requests/{rid2}")
    assert del_disp.status_code == 409
    assert del_disp.json()["error"]["code"] == "RESPONSE_IN_PROGRESS"


# --- Dry-run dispatch, retry recovery & callback transition guards ---


def test_dispatch_failure_recovery_and_unconfigured_audit(client, monkeypatch):
    monkeypatch.setattr(soar, "_dispatch", _ORIG_DISPATCH)

    monkeypatch.setattr(settings, "N8N_DRY_RUN", True)
    monkeypatch.setattr(settings, "N8N_WEBHOOK_URL", "")
    monkeypatch.setattr(settings, "N8N_WEBHOOK_TOKEN", "")
    monkeypatch.setattr(settings, "N8N_CALLBACK_TOKEN", "cb-token")

    req = _create(client, action_type="block_ip", target="203.0.113.7", agent_id="001").json()["data"]
    rid = req["request_id"]

    # Approving without n8n webhook configured keeps status approved and records error + audit failure
    d = client.post(f"/api/v1/soar/requests/{rid}/decision", json={"decision": "approve"})
    assert d.status_code == 200
    assert d.json()["data"]["status"] == "approved"
    assert "not configured" in d.json()["data"]["result"]["error"]

    logs = client.get("/api/v1/audit-logs?action=response.dispatch&result=failure").json()["data"]
    assert any(e["resource"] == rid and e["context"].get("error_type") == "NotConfigured" for e in logs)

    # Configure n8n, simulate HTTP 500 on first retry -> reverts to approved; then 202 -> dispatched
    calls = {"n": 0}

    def handler(_request):
        calls["n"] += 1
        return httpx.Response(500 if calls["n"] == 1 else 202)

    monkeypatch.setattr(settings, "N8N_WEBHOOK_URL", "http://n8n.test/webhook/vigilance-response")
    monkeypatch.setattr(settings, "N8N_WEBHOOK_TOKEN", "wh-token")
    real_client = httpx.AsyncClient
    monkeypatch.setattr(soar.httpx, "AsyncClient", lambda **kw: real_client(transport=httpx.MockTransport(handler)))

    r_fail = client.post(f"/api/v1/soar/requests/{rid}/dispatch")
    assert r_fail.status_code == 200
    assert r_fail.json()["data"]["status"] == "approved"
    assert r_fail.json()["data"]["dispatched_at"] is None

    r_ok = client.post(f"/api/v1/soar/requests/{rid}/dispatch")
    assert r_ok.status_code == 200
    assert r_ok.json()["data"]["status"] == "dispatched"
    assert r_ok.json()["data"]["result"] == {"accepted_by_n8n": True}


def test_callback_transition_and_mode_guards(client, monkeypatch):
    req = _create(client, action_type="block_ip", target="203.0.113.7", agent_id="001").json()["data"]
    rid = req["request_id"]

    # Callback before dispatch -> 409 RESPONSE_NOT_DISPATCHED
    r_early = client.post(
        "/api/v1/soar/callback",
        json={"request_id": rid, "status": "dry_run_completed"},
        headers={"Authorization": "Bearer cb-token"},
    )
    assert r_early.status_code == 409
    assert r_early.json()["error"]["code"] == "RESPONSE_NOT_DISPATCHED"

    # Dispatch dry-run request
    assert client.post(f"/api/v1/soar/requests/{rid}/decision", json={"decision": "approve"}).status_code == 200

    # Dry-run request cannot transition to live "succeeded"
    r_mismatch = client.post(
        "/api/v1/soar/callback",
        json={"request_id": rid, "status": "succeeded"},
        headers={"Authorization": "Bearer cb-token"},
    )
    assert r_mismatch.status_code == 422
    assert r_mismatch.json()["error"]["code"] == "INVALID_CALLBACK_STATUS"

    # Valid dry_run_completed callback -> succeeds; duplicate callback -> idempotent without overwrite
    r_done = client.post(
        "/api/v1/soar/callback",
        json={"request_id": rid, "status": "dry_run_completed", "execution_id": "exec-1", "result": {"ok": True}},
        headers={"Authorization": "Bearer cb-token"},
    )
    assert r_done.status_code == 200
    assert r_done.json()["data"]["status"] == "dry_run_completed"

    r_dup = client.post(
        "/api/v1/soar/callback",
        json={"request_id": rid, "status": "failed", "execution_id": "exec-2", "result": {"ok": False}},
        headers={"Authorization": "Bearer cb-token"},
    )
    assert r_dup.status_code == 200
    assert r_dup.json()["meta"]["duplicate"] is True
    assert r_dup.json()["data"]["status"] == "dry_run_completed"
    assert r_dup.json()["data"]["execution_id"] == "exec-1"

    # Live mode request cannot transition to "dry_run_completed"
    monkeypatch.setattr(settings, "N8N_DRY_RUN", False)
    live_req = _create(client, action_type="isolate_endpoint", agent_id="002").json()["data"]
    lrid = live_req["request_id"]
    assert client.post(f"/api/v1/soar/requests/{lrid}/decision", json={"decision": "approve"}).status_code == 200
    r_live_bad = client.post(
        "/api/v1/soar/callback",
        json={"request_id": lrid, "status": "dry_run_completed"},
        headers={"Authorization": "Bearer cb-token"},
    )
    assert r_live_bad.status_code == 422
    assert r_live_bad.json()["error"]["code"] == "INVALID_CALLBACK_STATUS"


# --- Undo edge cases & rejected undo allows retry ---


def test_undo_rejected_allows_new_undo_and_mode_mismatch_blocked(client, monkeypatch):
    parent = _create(client, action_type="block_ip", target="203.0.113.7", agent_id="001").json()["data"]
    pid = parent["request_id"]
    assert client.post(f"/api/v1/soar/requests/{pid}/decision", json={"decision": "approve"}).status_code == 200
    assert client.post(
        "/api/v1/soar/callback",
        json={"request_id": pid, "status": "dry_run_completed"},
        headers={"Authorization": "Bearer cb-token"},
    ).status_code == 200

    # Cannot undo dry_run parent while switched to live mode
    monkeypatch.setattr(settings, "N8N_DRY_RUN", False)
    r_mode = _create(client, action_type="unblock_ip", parent_request_id=pid)
    assert r_mode.status_code == 409
    assert r_mode.json()["error"]["code"] == "UNDO_NOT_ALLOWED"

    # Back to dry-run: create undo, reject it, then a new undo is allowed
    monkeypatch.setattr(settings, "N8N_DRY_RUN", True)
    u1 = _create(client, action_type="unblock_ip", parent_request_id=pid, reason="First undo attempt to reject.").json()["data"]
    assert client.post(f"/api/v1/soar/requests/{u1['request_id']}/decision", json={"decision": "reject"}).status_code == 200
    u2 = _create(client, action_type="unblock_ip", parent_request_id=pid, reason="Second undo attempt after rejection.")
    assert u2.status_code == 201


# --- Policy parity: protected CIDRs, reserved/broadcast/this-net IPs, users, agent-000 ---


@pytest.mark.parametrize("ip", ["0.0.0.0", "0.0.0.1", "127.0.0.1", "169.254.1.1", "224.0.0.1", "240.0.0.1", "255.255.255.255", "::", "::1", "fe80::1", "ff02::1", "::ffff:0.0.0.1", "::ffff:192.168.0.12", "::ffff:127.0.0.1", "::ffff:240.0.0.1"])
def test_protected_special_ips_blocked(ip):
    with pytest.raises(PolicyError) as exc:
        check_ip(ip, ["192.168.0.0/24", "100.64.0.0/10"])
    assert exc.value.code == "PROTECTED_TARGET"


def test_user_and_agent_edges():
    # Domain form of non-protected user still rejected as non-local
    with pytest.raises(PolicyError) as exc:
        check_user(r"LAB\soartest", ["root"])
    assert exc.value.code == "INVALID_TARGET"

    # Agent 000 allowed in dry-run, refused in live even if allowlisted
    assert check_agent("000", False, []) == "000"
    with pytest.raises(PolicyError) as exc2:
        check_agent("000", True, ["000"])
    assert exc2.value.code == "PROTECTED_TARGET"


# --- Audit log traceability ---


def test_soar_audit_trail_complete(client):
    # Policy rejection creates failure audit
    bad = _create(client, action_type="block_ip", target="192.168.0.12", agent_id="001")
    assert bad.status_code == 422

    # Normal create -> approve -> complete -> delete
    req = _create(client, action_type="document_finding", target="case-note").json()["data"]
    rid = req["request_id"]
    assert client.post(f"/api/v1/soar/requests/{rid}/decision", json={"decision": "approve"}).status_code == 200
    assert client.post(
        "/api/v1/soar/callback",
        json={"request_id": rid, "status": "dry_run_completed"},
        headers={"Authorization": "Bearer cb-token"},
    ).status_code == 200
    assert client.delete(f"/api/v1/soar/requests/{rid}").status_code == 200

    logs = client.get("/api/v1/audit-logs?limit=50").json()["data"]
    actions = [(e["action"], e["resource"], e["result"]) for e in logs]
    assert ("response.request", CASE, "failure") in actions
    assert ("response.request", rid, "success") in actions
    assert ("response.decision", rid, "success") in actions
    assert ("response.complete", rid, "success") in actions
    assert ("response.delete", rid, "success") in actions


# --- Read-only Infra / Compose / n8n Workflow / Security Config Parity ---


def test_n8n_workflow_json_matches_builder():
    import runpy
    mod = runpy.run_path(str(REPO_ROOT / "infra" / "n8n" / "build_workflow.py"))
    expected = json.dumps(mod["workflow"], indent=2) + "\n"
    actual = (REPO_ROOT / "infra" / "n8n" / "workflows" / "vigilance-response.json").read_text(encoding="utf-8")
    assert actual == expected


def test_compose_and_security_defaults():
    for fname in ("compose.remote.yaml", "compose.yaml"):
        cfg = yaml.safe_load((REPO_ROOT / fname).read_text(encoding="utf-8"))
        svcs = cfg["services"]
        assert svcs["backend"]["environment"]["N8N_DRY_RUN"] == "${N8N_DRY_RUN:-true}"
        assert svcs["n8n"]["environment"]["SOAR_LIVE_ENABLED"] == "${SOAR_LIVE_ENABLED:-false}"
        assert svcs["n8n"]["environment"]["N8N_BLOCK_ENV_ACCESS_IN_NODE"] == "false"
        assert svcs["agents-api"]["environment"]["VIGIL_CLOUD_EGRESS_MODE"] == "${VIGIL_CLOUD_EGRESS_MODE:-disabled}"
        assert svcs["postgres"]["ports"] == ["127.0.0.1:5432:5432"]

    remote = yaml.safe_load((REPO_ROOT / "compose.remote.yaml").read_text(encoding="utf-8"))["services"]
    assert remote["frontend"]["ports"] == ["${FRONTEND_BIND_IP:-127.0.0.1}:8080:8080"]
    assert remote["n8n"]["ports"] == ["${N8N_BIND_IP:-127.0.0.1}:5678:5678"]
    assert remote["backend"]["environment"]["FRONTEND_ORIGIN"] == "${FRONTEND_ORIGIN:-http://127.0.0.1:8080}"

    nginx = (REPO_ROOT / "frontend" / "nginx.conf").read_text(encoding="utf-8")
    for header in ("X-Content-Type-Options", "X-Frame-Options", "Referrer-Policy", "Permissions-Policy"):
        assert header in nginx
