"""Still-active signal on cases and the admin-managed list of known machines."""

from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

from fastapi.testclient import TestClient

BOOT = "fixture-bootstrap-token-only"
PASSWORD = "correct horse battery"
BASE = datetime(2026, 12, 22, 12, 0, tzinfo=UTC)


def shared(name):
    return f"sqlite+pysqlite:///file:{name}?mode=memory&cache=shared&uri=true"


def make(url):
    from app.siege.api import create_app

    return create_app(url, bootstrap_token=BOOT, secure_cookies=False)


def join(client, token, name, username):
    response = client.post("/api/siege/join", json={"token": token, "name": name, "username": username, "password": PASSWORD})
    assert response.status_code == 200, response.text


def invite(admin, role):
    return admin.post("/api/siege/invites", json={"role": role}).json()["token"]


def at(seconds):
    return (BASE + timedelta(seconds=seconds)).isoformat(timespec="milliseconds")


def record(kind, seconds):
    return SimpleNamespace(kind=kind, at=at(seconds))


# --- still active -------------------------------------------------------------

def test_activity_is_empty_without_evidence():
    from app.siege.store import attempt_activity

    assert attempt_activity([]) == (None, None)


def test_last_attempt_is_the_newest_record_and_rate_counts_login_attempts():
    from app.siege.store import attempt_activity

    records = [record("failure", i * 12) for i in range(12)] + [record("detection", 144)]
    last, rate = attempt_activity(records)
    assert last == at(144)
    # 12 failed logins between 0s and 132s (2.2 minutes); the alarm is not a login attempt.
    assert rate == 5.5


def test_rate_only_counts_the_ten_minutes_before_the_last_attempt():
    from app.siege.store import attempt_activity

    old = [record("failure", i) for i in range(50)]
    recent = [record("failure", 3600 + i * 30) for i in range(5)]
    last, rate = attempt_activity(old + recent)
    assert last == at(3600 + 120)
    assert rate == 2.5


def test_rate_needs_two_attempts_and_never_divides_by_less_than_a_minute():
    from app.siege.store import attempt_activity

    assert attempt_activity([record("failure", 0)]) == (at(0), None)
    assert attempt_activity([record("failure", 0), record("failure", 5), record("success", 10)])[1] == 3.0


def test_case_view_reports_attack_activity():
    app = make(shared("activity_case_view"))
    with TestClient(app) as admin:
        join(admin, BOOT, "Admin", "admin1")
        case = admin.post("/api/siege/demo", json={"scenario": "failed_only"}).json()
        newest = max(e["at"] for e in case["evidence"])
        assert case["last_attempt"] == newest
        assert case["attempts_per_minute"] == 5.5
        listed = next(c for c in admin.get("/api/siege/cases").json()["cases"] if c["id"] == case["id"])
        assert listed["last_attempt"] == newest
        assert listed["attempts_per_minute"] == 5.5


def test_context_check_runs_up_to_now_while_the_case_is_open():
    from app.siege.collect import context_query

    moment = "2026-12-22T15:00:00.000+00:00"
    case = SimpleNamespace(first=at(0), last=at(60), endpoint="002", ip="192.0.2.20", account="root", status="New")
    body = context_query(case, moment)
    window = next(f["range"]["timestamp"] for f in body["query"]["bool"]["filter"] if "range" in f)
    assert window == {"gte": at(-900), "lte": moment}
    # Newest first, so a long attack still returns its latest attempts.
    assert body["sort"] == [{"timestamp": "desc"}]


def test_finished_case_keeps_its_original_window():
    from app.siege.collect import context_query

    case = SimpleNamespace(first=at(0), last=at(60), endpoint="002", ip="192.0.2.20", account="root", status="Approved")
    body = context_query(case, "2026-12-22T15:00:00.000+00:00")
    window = next(f["range"]["timestamp"] for f in body["query"]["bool"]["filter"] if "range" in f)
    assert window == {"gte": at(-900), "lte": at(960)}


# --- known machines -----------------------------------------------------------

def test_admin_manages_known_machines():
    app = make(shared("known_manage"))
    with TestClient(app) as admin, TestClient(app) as analyst:
        join(admin, BOOT, "Admin", "admin1")
        join(analyst, invite(admin, "analyst"), "Analyst", "analyst1")
        body = {"address": " 100.64.0.5 ", "name": "Kali lab VM", "note": "Authorised pentest box"}
        assert analyst.post("/api/siege/known", json=body).status_code == 403
        assert analyst.get("/api/siege/known").status_code == 403
        added = admin.post("/api/siege/known", json=body)
        assert added.status_code == 200, added.text
        entry = added.json()
        assert (entry["address"], entry["name"], entry["note"], entry["added_by"]) == ("100.64.0.5", "Kali lab VM", "Authorised pentest box", "Admin")
        assert admin.post("/api/siege/known", json=body).status_code == 409
        assert admin.post("/api/siege/known", json={"address": "10.0.0.0/24", "name": "Lab network"}).status_code == 200
        assert [k["address"] for k in admin.get("/api/siege/known").json()] == ["10.0.0.0/24", "100.64.0.5"]
        assert admin.post(f"/api/siege/known/{entry['id']}/delete", json={}).status_code == 200
        assert admin.post(f"/api/siege/known/{entry['id']}/delete", json={}).status_code == 404
        assert [k["address"] for k in admin.get("/api/siege/known").json()] == ["10.0.0.0/24"]
        actions = [(e["action"], e["detail"].get("machine")) for e in admin.get("/api/siege/audit").json()]
        assert ("Known machine added", "Kali lab VM") in actions
        assert ("Known machine removed", "Kali lab VM") in actions


def test_known_machine_input_is_checked():
    app = make(shared("known_input"))
    with TestClient(app) as admin:
        join(admin, BOOT, "Admin", "admin1")
        for address in ("not-an-ip", "10.0.0.0/8", "0.0.0.0/0", "2001:db8::/32", ""):
            assert admin.post("/api/siege/known", json={"address": address, "name": "x"}).status_code == 422, address
        assert admin.post("/api/siege/known", json={"address": "10.1.2.3", "name": "  "}).status_code == 422
        assert admin.post("/api/siege/known", json={"address": "10.1.0.0/16", "name": "Lab"}).status_code == 200
        assert admin.post("/api/siege/known", json={"address": "2001:db8::/48", "name": "Lab v6"}).status_code == 200


def test_cases_from_a_known_machine_name_it():
    app = make(shared("known_match"))
    with TestClient(app) as admin:
        join(admin, BOOT, "Admin", "admin1")
        case = admin.post("/api/siege/demo", json={"scenario": "failed_only"}).json()
        assert case["known_source"] is None
        admin.post("/api/siege/known", json={"address": "192.0.2.0/24", "name": "Demo lab", "note": "Test range"})
        specific = admin.post("/api/siege/known", json={"address": "192.0.2.10", "name": "Demo attacker box"}).json()
        seen = admin.get(f"/api/siege/cases/{case['id']}").json()["known_source"]
        assert seen["name"] == "Demo attacker box"
        assert seen["address"] == "192.0.2.10"
        listed = next(c for c in admin.get("/api/siege/cases").json()["cases"] if c["id"] == case["id"])
        assert listed["known_source"]["name"] == "Demo attacker box"
        admin.post(f"/api/siege/known/{specific['id']}/delete", json={})
        seen = admin.get(f"/api/siege/cases/{case['id']}").json()["known_source"]
        assert (seen["name"], seen["note"]) == ("Demo lab", "Test range")
