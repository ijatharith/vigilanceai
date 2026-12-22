import os

from fastapi.testclient import TestClient


def test_two_person_case_workflow():
    from app.siege.api import create_app

    application = create_app(os.getenv("SIEGE_TEST_DATABASE_URL", "sqlite+pysqlite:///:memory:"),
                             bootstrap_token="fixture-bootstrap-token-only", secure_cookies=False)
    with TestClient(application) as admin, TestClient(application) as reviewer:
        assert admin.get("/api/siege/cases").status_code == 401
        assert admin.post("/api/siege/join", json={"token": "fixture-bootstrap-token-only", "name": "Analyst"}).status_code == 200
        invite = admin.post("/api/siege/invites", json={"role": "reviewer"}).json()["token"]
        assert reviewer.post("/api/siege/join", json={"token": invite, "name": "Reviewer"}).status_code == 200
        assert reviewer.post("/api/siege/join", json={"token": invite, "name": "Again"}).status_code == 403
        case = admin.post("/api/siege/demo", json={"scenario": "possible_access"}).json()
        assert case["priority"] == "Critical"
        assert case["wazuh_severity"] == "High"
        case_id = case["id"]
        path = f"/api/siege/cases/{case_id}"
        claim = admin.post(path + "/claim", json={"version": case["version"]})
        assert claim.status_code == 200
        assert admin.post(path + "/claim", json={"version": case["version"]}).status_code == 409
        assert admin.post(path + "/investigate", json={"version": claim.json()["version"]}).status_code == 202
        import time

        for _ in range(40):
            case = admin.get(path).json()
            if case["draft"]:
                break
            time.sleep(0.05)
        assert case["draft"]["source"] == "offline"
        assert case["draft"]["assessment"] == "Possible successful access"
        original_citations = case["draft"]["observations"][0]["citations"]
        notes = [item["text"] for item in case["draft"]["observations"]]
        notes[0] = "Analyst verified the original alert."
        saved = admin.post(path + "/save", json={"version": case["version"], "summary": "Updated summary",
                                                  "observations": notes})
        assert saved.status_code == 200
        case = saved.json()
        assert case["draft"]["observations"][0] == {"text": notes[0], "citations": original_citations}
        assert admin.post(path + "/save", json={"version": case["version"], "summary": "Bad edit",
                                               "observations": []}).status_code == 422
        submitted = admin.post(path + "/submit", json={"version": case["version"]})
        assert submitted.status_code == 200
        assert reviewer.get(path).json()["submitted"]["summary"] == "Updated summary"
        review = {"version": submitted.json()["version"], "decision": "approve", "reason": "Checked cited evidence"}
        assert admin.post(path + "/review", json=review).status_code == 403
        approved = reviewer.post(path + "/review", json=review)
        assert approved.status_code == 200
        assert reviewer.post(path + "/resolve", json={"version": approved.json()["version"], "reason": "Review complete"}).status_code == 200
        assert reviewer.get(path).json()["status"] == "Resolved"
        reviewer_id = reviewer.get("/api/siege/me").json()["id"]
        assert admin.post(f"/api/siege/team/{reviewer_id}/revoke").status_code == 200
        assert reviewer.get("/api/siege/me").status_code == 401
        recovery = admin.post("/api/siege/invites", json={"role": "reviewer", "member_id": reviewer_id}).json()["token"]
        assert reviewer.post("/api/siege/join", json={"token": recovery, "name": "Reviewer"}).json()["id"] == reviewer_id


def test_ingest_deduplicates_and_keeps_context_separate():
    from app.siege.store import Base, Case, Endpoint, Evidence, connect, ingest
    from sqlalchemy import select
    engine, sessions = connect("sqlite+pysqlite:///:memory:")
    Base.metadata.create_all(engine)

    def hit(doc, rule, level, minute, account="ops"):
        return {"_index": "wazuh-alerts-4.x-fixture", "_id": doc, "_source": {
            "timestamp": f"2026-12-21T12:{minute}:00Z", "agent": {"id": "001"},
            "rule": {"id": rule, "level": level, "groups": ["sshd"]},
            "decoder": {"name": "sshd"}, "data": {"srcip": "192.0.2.10", "dstuser": account},
        }}

    with sessions.begin() as db:
        db.add(Endpoint(id="001", name="Server A"))
    with sessions.begin() as db:
        assert ingest(db, hit("f", "5716", 5, "00")) is None
        first = ingest(db, hit("a", "5763", 10, "01"))
        assert first is not None
        assert ingest(db, hit("a", "5763", 10, "01")) is None
        assert ingest(db, hit("b", "5763", 10, "12")).id == first.id
        assert ingest(db, hit("c", "5763", 10, "28")).id != first.id
    with sessions() as db:
        assert len(db.scalars(select(Case)).all()) == 2
        assert len(db.scalars(select(Evidence)).all()) == 3


def test_demo_cases_can_be_deleted_and_cleared_without_touching_live_cases():
    from app.siege.api import create_app
    from app.siege.store import Case, Endpoint, connect

    url = "sqlite+pysqlite:///file:siege_demo_delete?mode=memory&cache=shared&uri=true"
    application = create_app(url, bootstrap_token="fixture-bootstrap-token-only", secure_cookies=False)
    with TestClient(application) as admin, TestClient(application) as reviewer:
        assert admin.post("/api/siege/join", json={"token": "fixture-bootstrap-token-only", "name": "Admin"}).status_code == 200
        invite = admin.post("/api/siege/invites", json={"role": "reviewer"}).json()["token"]
        assert reviewer.post("/api/siege/join", json={"token": invite, "name": "Reviewer"}).status_code == 200

        _, sessions = connect(url)
        with sessions.begin() as db:
            db.add(Endpoint(id="006", name="vigilance-target", active=True, synthetic=False))
            db.flush()
            live_case = Case(id="live-case-0000000000000000000001", endpoint="006", ip="192.0.2.50", account="target",
                             first="2026-12-22T00:00:00.000+00:00", last="2026-12-22T00:05:00.000+00:00",
                             level=10, synthetic=False)
            db.add(live_case)

        demo1 = admin.post("/api/siege/demo", json={"scenario": "possible_access"}).json()
        assert reviewer.post(f"/api/siege/demo/{demo1['id']}/delete").status_code == 403
        assert reviewer.post("/api/siege/demo/clear").status_code == 403
        assert admin.post("/api/siege/demo/live-case-0000000000000000000001/delete").status_code == 403

        deleted = admin.post(f"/api/siege/demo/{demo1['id']}/delete")
        assert deleted.status_code == 200
        assert deleted.json() == {"ok": True, "deleted": demo1["id"]}
        assert admin.get(f"/api/siege/cases/{demo1['id']}").status_code == 404
        listing = admin.get("/api/siege/cases").json()
        assert [e["id"] for e in listing["endpoints"]] == ["006"]

        demo2 = admin.post("/api/siege/demo", json={"scenario": "failed_only"}).json()
        demo3 = admin.post("/api/siege/demo", json={"scenario": "possible_access"}).json()
        cleared = admin.post("/api/siege/demo/clear")
        assert cleared.status_code == 200
        assert cleared.json() == {"ok": True, "deleted_cases": 2}
        assert admin.get(f"/api/siege/cases/{demo2['id']}").status_code == 404
        assert admin.get(f"/api/siege/cases/{demo3['id']}").status_code == 404

        after = admin.get("/api/siege/cases").json()
        assert [e["id"] for e in after["endpoints"]] == ["006"]
        assert [c["id"] for c in after["cases"]] == ["live-case-0000000000000000000001"]


def test_admin_can_invite_second_admin_and_cross_review():
    import time
    from app.siege.api import create_app

    application = create_app("sqlite+pysqlite:///:memory:",
                             bootstrap_token="fixture-bootstrap-token-only", secure_cookies=False)
    with TestClient(application) as admin1, TestClient(application) as admin2, TestClient(application) as analyst:
        assert admin1.post("/api/siege/join", json={"token": "fixture-bootstrap-token-only", "name": "Admin One"}).status_code == 200
        analyst_tok = admin1.post("/api/siege/invites", json={"role": "analyst"}).json()["token"]
        assert analyst.post("/api/siege/join", json={"token": analyst_tok, "name": "Analyst"}).status_code == 200
        assert analyst.post("/api/siege/invites", json={"role": "admin"}).status_code == 403

        admin_tok = admin1.post("/api/siege/invites", json={"role": "admin"}).json()["token"]
        assert admin2.post("/api/siege/join", json={"token": admin_tok, "name": "Admin Two"}).json()["role"] == "admin"

        case = admin2.post("/api/siege/demo", json={"scenario": "failed_only"}).json()
        path = f"/api/siege/cases/{case['id']}"
        claimed = admin2.post(path + "/claim", json={"version": case["version"]})
        assert claimed.status_code == 200
        assert admin2.post(path + "/investigate", json={"version": claimed.json()["version"]}).status_code == 202
        for _ in range(40):
            case = admin2.get(path).json()
            if case["draft"]:
                break
            time.sleep(0.05)
        submitted = admin2.post(path + "/submit", json={"version": case["version"]})
        assert submitted.status_code == 200

        review = {"version": submitted.json()["version"], "decision": "approve", "reason": "Verified by peer admin"}
        assert admin2.post(path + "/review", json=review).status_code == 403
        approved = admin1.post(path + "/review", json=review)
        assert approved.status_code == 200
        assert admin1.post(path + "/resolve", json={"version": approved.json()["version"], "reason": "Closed"}).status_code == 200
