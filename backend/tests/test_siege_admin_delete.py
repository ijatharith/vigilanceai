"""Admins can permanently delete cases and accounts."""

from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient

BOOT = "fixture-bootstrap-token-only"
PASSWORD = "correct horse battery"


def shared(name):
    return f"sqlite+pysqlite:///file:{name}?mode=memory&cache=shared&uri=true"


def make(url):
    from app.siege.api import create_app

    return create_app(url, bootstrap_token=BOOT, secure_cookies=False)


def join(client, token, name, username):
    response = client.post("/api/siege/join", json={"token": token, "name": name, "username": username, "password": PASSWORD})
    assert response.status_code == 200, response.text
    return response.json()["id"]


def invite(admin, role):
    return admin.post("/api/siege/invites", json={"role": role}).json()["token"]


def audit_actions(admin):
    return [(e["action"], e["detail"]) for e in admin.get("/api/siege/audit").json()]


def test_admin_deletes_case_with_reason():
    app = make(shared("delete_case"))
    with TestClient(app) as admin, TestClient(app) as analyst:
        join(admin, BOOT, "Admin", "admin1")
        join(analyst, invite(admin, "analyst"), "Analyst", "analyst1")
        case = admin.post("/api/siege/demo", json={"scenario": "failed_only"}).json()
        path = f"/api/siege/cases/{case['id']}/delete"
        assert analyst.post(path, json={"version": case["version"], "reason": "tidy"}).status_code == 403
        assert admin.post(path, json={"version": case["version"]}).status_code == 422
        assert admin.post(path, json={"version": case["version"] + 5, "reason": "tidy"}).status_code == 409
        deleted = admin.post(path, json={"version": case["version"], "reason": "Duplicate of an earlier case"})
        assert deleted.status_code == 200
        assert deleted.json() == {"ok": True, "deleted": case["id"]}
        assert admin.get(f"/api/siege/cases/{case['id']}").status_code == 404
        action, detail = audit_actions(admin)[0]
        assert action == "Case deleted"
        assert detail["reason"] == "Duplicate of an earlier case"
        assert detail["account"] == "demo-operator"


def test_deleted_live_case_is_not_reopened_from_the_same_alert():
    from sqlalchemy import select
    from app.siege.store import Case, Detection, Endpoint, connect, ingest

    url = shared("delete_live_case")
    app = make(url)
    _, sessions = connect(url)
    hit = {"_index": "wazuh-alerts-4.x-fixture", "_id": "doc-1", "_source": {
        "timestamp": "2026-12-22T12:00:00Z", "agent": {"id": "002"},
        "rule": {"id": "5763", "level": 10, "groups": ["sshd"]},
        "decoder": {"name": "sshd"}, "data": {"srcip": "192.0.2.20", "dstuser": "root"}}}
    with TestClient(app) as admin:
        join(admin, BOOT, "Admin", "admin1")
        with sessions.begin() as db:
            db.add(Endpoint(id="002", name="testbed"))
        with sessions.begin() as db:
            case_id = ingest(db, hit).id
        version = admin.get(f"/api/siege/cases/{case_id}").json()["version"]
        assert admin.post(f"/api/siege/cases/{case_id}/delete", json={"version": version, "reason": "False positive from a scan"}).status_code == 200
        with sessions.begin() as db:
            assert db.get(Case, case_id) is None
            assert db.get(Detection, ("wazuh-alerts-4.x-fixture", "doc-1")) is not None
            assert ingest(db, hit) is None
            assert db.scalars(select(Case)).all() == []


def test_case_cannot_be_deleted_while_a_draft_is_running():
    from app.siege.store import Case, connect

    url = shared("delete_case_job")
    app = make(url)
    _, sessions = connect(url)
    with TestClient(app) as admin:
        join(admin, BOOT, "Admin", "admin1")
        case = admin.post("/api/siege/demo", json={"scenario": "failed_only"}).json()
        with sessions.begin() as db:
            row = db.get(Case, case["id"])
            row.job = "f" * 32
            row.job_expires = (datetime.now(UTC) + timedelta(minutes=2)).isoformat(timespec="milliseconds")
        assert admin.post(f"/api/siege/cases/{case['id']}/delete", json={"version": case["version"], "reason": "tidy"}).status_code == 409


def test_admin_deletes_account_and_its_cases_return_to_the_queue():
    from app.siege.store import Case, connect

    url = shared("delete_account")
    app = make(url)
    _, sessions = connect(url)
    with TestClient(app) as admin, TestClient(app) as analyst:
        join(admin, BOOT, "Admin", "admin1")
        analyst_id = join(analyst, invite(admin, "analyst"), "Ana Lyst", "analyst1")
        open_case = admin.post("/api/siege/demo", json={"scenario": "failed_only"}).json()
        claimed = analyst.post(f"/api/siege/cases/{open_case['id']}/claim", json={"version": open_case["version"]})
        assert claimed.status_code == 200
        done_case = admin.post("/api/siege/demo", json={"scenario": "possible_access"}).json()
        with sessions.begin() as db:
            row = db.get(Case, done_case["id"])
            row.owner, row.status = analyst_id, "Resolved"

        assert admin.post(f"/api/siege/team/{analyst_id}/delete").status_code == 200
        assert analyst.get("/api/siege/me").status_code == 401
        assert analyst.post("/api/siege/login", json={"username": "analyst1", "password": PASSWORD}).status_code == 401
        assert [m["name"] for m in admin.get("/api/siege/team").json()] == ["Admin"]

        reopened = admin.get(f"/api/siege/cases/{open_case['id']}").json()
        assert reopened["status"] == "New" and reopened["owner_id"] is None
        assert reopened["activity"][0]["action"] == "Returned to queue"
        finished = admin.get(f"/api/siege/cases/{done_case['id']}").json()
        assert finished["status"] == "Resolved" and finished["owner_id"] is None

        detail = next(d for a, d in audit_actions(admin) if a == "Member deleted")
        assert detail == {"member": "Ana Lyst", "role": "analyst", "username": "analyst1", "cases_returned": 1, "cases_unassigned": 1}


def test_account_delete_guards():
    app = make(shared("delete_account_guards"))
    with TestClient(app) as admin, TestClient(app) as analyst:
        admin_id = join(admin, BOOT, "Admin", "admin1")
        join(analyst, invite(admin, "analyst"), "Analyst", "analyst1")
        assert admin.post(f"/api/siege/team/{admin_id}/delete").status_code == 409
        assert analyst.post(f"/api/siege/team/{admin_id}/delete").status_code == 403
        assert admin.post(f"/api/siege/team/{'0' * 32}/delete").status_code == 404
        assert admin.get("/api/siege/me").status_code == 200


def test_demo_failures_use_the_rule_its_brute_force_alarm_is_built_from():
    # Wazuh raises 5763 from repeated 5760 failures, so demo evidence should pair them the same way.
    app = make(shared("demo_rules"))
    with TestClient(app) as admin:
        join(admin, BOOT, "Admin", "admin1")
        case = admin.post("/api/siege/demo", json={"scenario": "failed_only"}).json()
        evidence = admin.get(f"/api/siege/cases/{case['id']}").json()["evidence"]
        assert {e["rule"] for e in evidence if e["kind"] == "failure"} == {"5760"}
        assert {e["rule"] for e in evidence if e["kind"] == "detection"} == {"5763"}
