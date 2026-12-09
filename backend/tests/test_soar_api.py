import json

import httpx
import pytest
from fastapi.testclient import TestClient

from app.api import soar
from app.core.config import settings
from app.database.connection import SessionLocal
from app.database.init_db import initialize_database
from app.database.models import InvestigationCase, ResponseRequest
from app.main import app

CASE = "case-0123456789ab"


@pytest.fixture()
def client(monkeypatch):
    initialize_database()
    db = SessionLocal()
    db.query(ResponseRequest).delete()
    if not db.query(InvestigationCase).filter_by(case_id=CASE).first():
        db.add(InvestigationCase(case_id=CASE))
    db.commit()
    db.close()
    monkeypatch.setattr(settings, "N8N_DRY_RUN", True)
    monkeypatch.setattr(settings, "SOAR_ALLOWED_AGENTS", ["002"])
    monkeypatch.setattr(settings, "SOAR_PROTECTED_IPS", ["192.168.0.0/24", "100.64.0.0/10"])
    monkeypatch.setattr(settings, "SOAR_PROTECTED_USERS", ["root", "izzat", "administrator"])
    monkeypatch.setattr(settings, "N8N_CALLBACK_TOKEN", "cb-token")

    async def fake_dispatch(row, db):
        row.status = "dispatched"
        db.commit()

    monkeypatch.setattr(soar, "_dispatch", fake_dispatch)
    with TestClient(app) as c:
        yield c


def create(client, **body):
    payload = {"case_id": CASE, "reason": "Evidence shows malicious activity from this source.", **body}
    return client.post("/api/v1/soar/requests", json=payload)


def complete(client, request_id, status):
    client.post(f"/api/v1/soar/requests/{request_id}/decision", json={"decision": "approve"})
    r = client.post("/api/v1/soar/callback", json={"request_id": request_id, "status": status}, headers={"Authorization": "Bearer cb-token"})
    assert r.status_code == 200, r.text


def test_block_ip_requires_agent(client):
    r = create(client, action_type="block_ip", target="203.0.113.7")
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "AGENT_REQUIRED"


def test_protected_ip_refused(client):
    r = create(client, action_type="block_ip", target="192.168.0.12", agent_id="001")
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "PROTECTED_TARGET"


def test_live_agent_must_be_allowlisted(client, monkeypatch):
    monkeypatch.setattr(settings, "N8N_DRY_RUN", False)
    r = create(client, action_type="isolate_endpoint", agent_id="001")
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "AGENT_NOT_ALLOWED"


def test_dry_run_request_stamped(client):
    r = create(client, action_type="block_ip", target="203.0.113.7", agent_id="001")
    assert r.status_code == 201, r.text
    data = r.json()["data"]
    assert data["execution_mode"] == "dry_run"
    assert data["agent_id"] == "001"


def test_live_request_stamped(client, monkeypatch):
    monkeypatch.setattr(settings, "N8N_DRY_RUN", False)
    r = create(client, action_type="isolate_endpoint", agent_id="002")
    assert r.status_code == 201, r.text
    assert r.json()["data"]["execution_mode"] == "live"
    assert r.json()["data"]["target"] == "002"


def test_undo_requires_completed_parent(client):
    parent = create(client, action_type="block_ip", target="203.0.113.7", agent_id="001").json()["data"]
    r = create(client, action_type="unblock_ip", parent_request_id=parent["request_id"])
    assert r.status_code == 409
    assert r.json()["error"]["code"] == "UNDO_NOT_ALLOWED"


def test_undo_inherits_target(client):
    parent = create(client, action_type="block_ip", target="203.0.113.7", agent_id="001").json()["data"]
    complete(client, parent["request_id"], "dry_run_completed")
    r = create(client, action_type="unblock_ip", parent_request_id=parent["request_id"], target="198.51.100.1")
    assert r.status_code == 201, r.text
    data = r.json()["data"]
    assert (data["target"], data["agent_id"], data["parent_request_id"]) == ("203.0.113.7", "001", parent["request_id"])
    listed = client.get("/api/v1/soar/requests").json()["data"]
    assert next(x for x in listed if x["request_id"] == parent["request_id"])["undone_by"] == data["request_id"]


def test_undo_type_must_match(client):
    parent = create(client, action_type="block_ip", target="203.0.113.7", agent_id="001").json()["data"]
    complete(client, parent["request_id"], "dry_run_completed")
    r = create(client, action_type="enable_user", parent_request_id=parent["request_id"])
    assert r.status_code == 409


def test_second_undo_refused(client):
    parent = create(client, action_type="block_ip", target="203.0.113.7", agent_id="001").json()["data"]
    complete(client, parent["request_id"], "dry_run_completed")
    first = create(client, action_type="unblock_ip", parent_request_id=parent["request_id"], reason="Undo the block now please.")
    assert first.status_code == 201
    second = create(client, action_type="unblock_ip", parent_request_id=parent["request_id"], reason="Undo the block again please.")
    assert second.status_code == 409
    assert second.json()["error"]["code"] == "UNDO_NOT_ALLOWED"


def test_approval_rechecks_policy(client, monkeypatch):
    monkeypatch.setattr(settings, "N8N_DRY_RUN", False)
    req = create(client, action_type="isolate_endpoint", agent_id="002").json()["data"]
    monkeypatch.setattr(settings, "SOAR_ALLOWED_AGENTS", [])
    r = client.post(f"/api/v1/soar/requests/{req['request_id']}/decision", json={"decision": "approve"})
    assert r.status_code == 409
    assert r.json()["error"]["code"] == "POLICY_CHANGED"
    listed = client.get("/api/v1/soar/requests").json()["data"]
    assert listed[0]["status"] == "pending_approval"


def test_approval_refused_when_mode_changed(client, monkeypatch):
    req = create(client, action_type="isolate_endpoint", agent_id="002").json()["data"]
    monkeypatch.setattr(settings, "N8N_DRY_RUN", False)
    r = client.post(f"/api/v1/soar/requests/{req['request_id']}/decision", json={"decision": "approve"})
    assert r.status_code == 409


def test_policy_endpoint(client):
    data = client.get("/api/v1/soar/policy").json()["data"]
    assert data["live"] is False
    assert data["allowed_agents"] == ["002"]
    assert "unblock_ip" in data["actions"]
    assert data["undo_of"]["unblock_ip"] == "block_ip"


def test_callback_rejects_bad_token(client):
    r = client.post("/api/v1/soar/callback", json={"request_id": "resp-0123456789ab", "status": "failed"}, headers={"Authorization": "Bearer wrong"})
    assert r.status_code == 401


def test_payload_has_script_and_op(monkeypatch):
    seen = {}

    def handler(request):
        seen.update(json.loads(request.content))
        return httpx.Response(202)

    monkeypatch.setattr(settings, "N8N_WEBHOOK_URL", "http://n8n.test/webhook/vigilance-response")
    monkeypatch.setattr(settings, "N8N_WEBHOOK_TOKEN", "tok")
    real_client = httpx.AsyncClient
    monkeypatch.setattr(soar.httpx, "AsyncClient", lambda **kw: real_client(transport=httpx.MockTransport(handler)))
    initialize_database()
    db = SessionLocal()
    row = ResponseRequest(request_id="resp-aaaaaaaaaaaa", case_id=CASE, action_type="block_ip", target="203.0.113.7",
                          agent_id="001", reason="x" * 12, status="approved", dry_run=True, execution_mode="dry_run",
                          idempotency_key="k-payload-test")
    db.add(row)
    db.commit()
    import asyncio
    asyncio.run(soar._dispatch(row, db))
    db.close()
    assert seen["script"] == "vigilance-block-ip"
    assert seen["op"] == "apply"
    assert seen["agent_id"] == "001"
    assert seen["execution_mode"] == "dry_run"


def _seed_approved(monkeypatch, *, action_type="block_ip", target="203.0.113.7", agent_id="002", mode="dry_run", req_id="resp-bbbbbbbbbbbb"):
    called = False

    async def spy_dispatch(row, db):
        nonlocal called
        called = True
        row.status = "dispatched"
        db.commit()

    monkeypatch.setattr(soar, "_dispatch", spy_dispatch)
    initialize_database()
    db = SessionLocal()
    db.add(ResponseRequest(
        request_id=req_id,
        case_id=CASE,
        action_type=action_type,
        target=target,
        agent_id=agent_id,
        reason="Approved earlier and awaiting dispatch retry.",
        status="approved",
        dry_run=(mode == "dry_run"),
        execution_mode=mode,
        idempotency_key=f"k-{req_id}",
    ))
    db.commit()
    db.close()
    return lambda: called


def test_retry_dispatch_succeeds_when_policy_still_valid(client, monkeypatch):
    called = _seed_approved(monkeypatch, mode="dry_run", req_id="resp-111111111111")
    r = client.post("/api/v1/soar/requests/resp-111111111111/dispatch")
    assert r.status_code == 200, r.text
    assert r.json()["data"]["status"] == "dispatched"
    assert called() is True


def test_retry_dispatch_rejects_stale_mode_without_webhook(client, monkeypatch):
    called = _seed_approved(monkeypatch, mode="dry_run", req_id="resp-222222222222")
    monkeypatch.setattr(settings, "N8N_DRY_RUN", False)
    r = client.post("/api/v1/soar/requests/resp-222222222222/dispatch")
    assert r.status_code == 409
    assert r.json()["error"]["code"] == "POLICY_CHANGED"
    assert called() is False


def test_retry_dispatch_rejects_removed_allowlist_agent(client, monkeypatch):
    monkeypatch.setattr(settings, "N8N_DRY_RUN", False)
    called = _seed_approved(monkeypatch, mode="live", agent_id="002", req_id="resp-333333333333")
    monkeypatch.setattr(settings, "SOAR_ALLOWED_AGENTS", [])
    r = client.post("/api/v1/soar/requests/resp-333333333333/dispatch")
    assert r.status_code == 409
    assert r.json()["error"]["code"] == "POLICY_CHANGED"
    assert called() is False


def test_retry_dispatch_rejects_newly_protected_target(client, monkeypatch):
    called = _seed_approved(monkeypatch, mode="dry_run", target="203.0.113.7", req_id="resp-444444444444")
    monkeypatch.setattr(settings, "SOAR_PROTECTED_IPS", ["192.168.0.0/24", "203.0.113.0/24"])
    r = client.post("/api/v1/soar/requests/resp-444444444444/dispatch")
    assert r.status_code == 409
    assert r.json()["error"]["code"] == "POLICY_CHANGED"
    assert called() is False


def test_retry_dispatch_rejects_already_dispatched(client, monkeypatch):
    req = create(client, action_type="block_ip", target="203.0.113.7", agent_id="001").json()["data"]
    client.post(f"/api/v1/soar/requests/{req['request_id']}/decision", json={"decision": "approve"})
    r = client.post(f"/api/v1/soar/requests/{req['request_id']}/dispatch")
    assert r.status_code == 409
    assert r.json()["error"]["code"] == "RESPONSE_NOT_APPROVED"


def test_whitespace_only_or_padded_short_reason_rejected(client):
    r1 = create(client, action_type="document_finding", target="case-note", reason="          ")
    assert r1.status_code == 422
    r2 = create(client, action_type="document_finding", target="case-note", reason="   short   ")
    assert r2.status_code == 422


