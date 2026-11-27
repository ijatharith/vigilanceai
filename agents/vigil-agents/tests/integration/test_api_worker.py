import asyncio

from fastapi.testclient import TestClient

from vigil.api.app import create_app
from vigil.workers.investigation_worker import process_one


def test_authenticated_idempotent_api_to_worker_to_report(registry):
    client = TestClient(create_app(registry))
    payload = {"alert": {"attack": "SSH Brute Force", "ip": "192.0.2.10", "attempts": 15, "host": "web-01"}}
    assert client.post("/api/v1/investigations", json=payload).status_code == 401
    headers = {"Authorization": "Bearer test-token", "X-Idempotency-Key": "notification-1"}
    first = client.post("/api/v1/investigations", json=payload, headers=headers)
    second = client.post("/api/v1/investigations", json=payload, headers=headers)
    assert first.status_code == 202
    assert second.json()["case_id"] == first.json()["case_id"]
    assert second.json()["created"] is False
    assert asyncio.run(process_one(registry)) is True
    case_id = first.json()["case_id"]
    status = client.get(f"/api/v1/investigations/{case_id}", headers=headers)
    assert status.status_code == 200
    assert status.json()["status"] in {"completed", "partial"}
    report = client.get(f"/api/v1/investigations/{case_id}/report", headers=headers)
    assert report.status_code == 200
    assert report.json()["response_executed"] is False


def test_validation_and_health(registry):
    client = TestClient(create_app(registry))
    assert client.get("/health").status_code == 200
    headers = {"Authorization": "Bearer test-token"}
    assert client.post("/api/v1/investigations", json={"alert": {}}, headers=headers).status_code == 422
    oversized = {"alert": {"description": "x" * (256 * 1024)}}
    assert client.post("/api/v1/investigations", json=oversized, headers=headers).status_code == 413


def test_delete_rejects_active_case_then_removes_finished_case(registry):
    client = TestClient(create_app(registry))
    headers = {"Authorization": "Bearer test-token"}
    submitted = client.post(
        "/api/v1/investigations",
        json={"alert": {"alert_id": "delete-me", "attack": "SSH", "ip": "192.0.2.10"}},
        headers=headers,
    )
    case_id = submitted.json()["case_id"]

    active = client.delete(f"/api/v1/investigations/{case_id}", headers=headers)
    assert active.status_code == 409
    assert active.json()["detail"]["code"] == "case_running"

    assert asyncio.run(process_one(registry)) is True
    deleted = client.delete(f"/api/v1/investigations/{case_id}", headers=headers)
    assert deleted.status_code == 200
    assert deleted.json() == {"deleted": True, "case_id": case_id}
    assert client.get(f"/api/v1/investigations/{case_id}", headers=headers).status_code == 404
    assert registry.dependencies.store.results_for_case(case_id) == []
    assert registry.dependencies.store.get_report(case_id) is None

