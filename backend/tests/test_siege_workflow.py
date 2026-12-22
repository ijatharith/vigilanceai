import os

from fastapi.testclient import TestClient


def test_two_person_case_workflow():
    from app.siege.api import create_app

    application = create_app(os.getenv("SIEGE_TEST_DATABASE_URL", "sqlite+pysqlite:///:memory:"),
                             bootstrap_token="fixture-bootstrap-token-only", secure_cookies=False)
    with TestClient(application) as admin, TestClient(application) as reviewer:
        assert admin.get("/api/siege/cases").status_code == 401
        assert admin.post("/api/siege/join", json={"token": "fixture-bootstrap-token-only", "name": "Analyst", "username": "analyst", "password": "correct horse battery"}).status_code == 200
        invite = admin.post("/api/siege/invites", json={"role": "reviewer"}).json()["token"]
        assert reviewer.post("/api/siege/join", json={"token": invite, "name": "Reviewer", "username": "reviewer", "password": "correct horse battery"}).status_code == 200
        assert reviewer.post("/api/siege/join", json={"token": invite, "name": "Again", "username": "again", "password": "correct horse battery"}).status_code == 403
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
                                                  "observations": notes,
                                                  "disposition": "possible_compromise",
                                                  "disposition_reason": "Failure sequence followed by successful SSH login.",
                                                  "handoff_note": "Escalate to ops owner to verify session."})
        assert saved.status_code == 200
        case = saved.json()
        assert case["draft"]["observations"][0] == {"text": notes[0], "citations": original_citations}
        assert case["disposition"] == "possible_compromise"
        assert case["disposition_label"] == "Possible compromise - escalate"
        assert admin.post(path + "/save", json={"version": case["version"], "summary": "Bad edit",
                                               "observations": []}).status_code == 422
        submitted = admin.post(path + "/submit", json={"version": case["version"]})
        assert submitted.status_code == 200
        rev_view = reviewer.get(path).json()
        assert rev_view["submitted"]["summary"] == "Updated summary"
        assert rev_view["disposition"] == "possible_compromise"
        assert rev_view["handoff_note"] == "Escalate to ops owner to verify session."
        review = {"version": submitted.json()["version"], "decision": "approve", "reason": "Checked cited evidence"}
        assert admin.post(path + "/review", json=review).status_code == 403
        approved = reviewer.post(path + "/review", json=review)
        assert approved.status_code == 200
        assert reviewer.post(path + "/resolve", json={"version": approved.json()["version"], "reason": "Review complete"}).status_code == 200
        resolved = reviewer.get(path).json()
        assert resolved["status"] == "Resolved"
        assert resolved["disposition_label"] == "Possible compromise - escalate"
        from app.siege.playbook import _clean_text
        assert _clean_text("a \u2014 b", 50) == "a - b"
        assert resolved["reviewer"] == "Reviewer"
        reviewer_id = reviewer.get("/api/siege/me").json()["id"]
        assert admin.post(f"/api/siege/team/{reviewer_id}/revoke").status_code == 200
        assert reviewer.get("/api/siege/me").status_code == 401
        recovery = admin.post("/api/siege/invites", json={"role": "reviewer", "member_id": reviewer_id}).json()["token"]
        assert reviewer.post("/api/siege/join", json={"token": recovery, "name": "Reviewer", "username": "reviewer", "password": "correct horse battery"}).json()["id"] == reviewer_id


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
        assert admin.post("/api/siege/join", json={"token": "fixture-bootstrap-token-only", "name": "Admin", "username": "admin", "password": "correct horse battery"}).status_code == 200
        invite = admin.post("/api/siege/invites", json={"role": "reviewer"}).json()["token"]
        assert reviewer.post("/api/siege/join", json={"token": invite, "name": "Reviewer", "username": "reviewer", "password": "correct horse battery"}).status_code == 200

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
        assert admin1.post("/api/siege/join", json={"token": "fixture-bootstrap-token-only", "name": "Admin One", "username": "adminone", "password": "correct horse battery"}).status_code == 200
        analyst_tok = admin1.post("/api/siege/invites", json={"role": "analyst"}).json()["token"]
        assert analyst.post("/api/siege/join", json={"token": analyst_tok, "name": "Analyst", "username": "analyst", "password": "correct horse battery"}).status_code == 200
        assert analyst.post("/api/siege/invites", json={"role": "admin"}).status_code == 403

        admin_tok = admin1.post("/api/siege/invites", json={"role": "admin"}).json()["token"]
        assert admin2.post("/api/siege/join", json={"token": admin_tok, "name": "Admin Two", "username": "admintwo", "password": "correct horse battery"}).json()["role"] == "admin"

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
        submitted = admin2.post(path + "/submit", json={"version": case["version"],
                                                       "disposition": "suspected_attempt",
                                                       "disposition_reason": "Failed attempts observed without matching success."})
        assert submitted.status_code == 200

        review = {"version": submitted.json()["version"], "decision": "approve", "reason": "Verified by peer admin"}
        assert admin2.post(path + "/review", json=review).status_code == 403
        approved = admin1.post(path + "/review", json=review)
        assert approved.status_code == 200
        assert admin1.post(path + "/resolve", json={"version": approved.json()["version"], "reason": "Closed"}).status_code == 200


def test_ensure_schema_adds_missing_context_columns_idempotently():
    from sqlalchemy import inspect, text
    from app.siege.store import connect, ensure_schema

    engine, _ = connect("sqlite+pysqlite:///:memory:")
    with engine.begin() as conn:
        conn.execute(text(
            "CREATE TABLE siege_cases (id VARCHAR(32) PRIMARY KEY, endpoint VARCHAR(32), ip VARCHAR(45), "
            "account VARCHAR(128), first VARCHAR(32), last VARCHAR(32), level INTEGER, status VARCHAR(32))"
        ))
        conn.execute(text(
            "INSERT INTO siege_cases (id, endpoint, ip, account, first, last, level, status) "
            "VALUES ('legacy1', '006', '192.0.2.1', 'ops', '2026-12-01T00:00:00+00:00', '2026-12-01T00:05:00+00:00', 10, 'Resolved')"
        ))
    ensure_schema(engine)
    ensure_schema(engine)
    cols = {c["name"] for c in inspect(engine).get_columns("siege_cases")}
    assert "context_checked" in cols
    assert "context_attempted" in cols
    with engine.connect() as conn:
        row = conn.execute(text("SELECT id, context_checked, context_attempted FROM siege_cases")).one()
    assert row == ("legacy1", None, None)


def test_automatic_context_preliminary_assessment_and_deduplication(monkeypatch):
    import asyncio
    from sqlalchemy import select
    from app.siege import collect, playbook
    from app.siege.store import Base, Case, Endpoint, Monitor, case_view, connect, evidence_for, ingest

    engine, sessions = connect("sqlite+pysqlite:///:memory:")
    Base.metadata.create_all(engine)

    def make_hit(doc, rule, level, minute, second="00"):
        return {"_index": "wazuh-alerts-4.x-fixture", "_id": doc, "_source": {
            "timestamp": f"2026-12-22T10:{minute}:{second}Z", "agent": {"id": "006"},
            "rule": {"id": rule, "level": level, "groups": ["sshd"]},
            "decoder": {"name": "sshd"}, "data": {"srcip": "192.0.2.44", "dstuser": "demo-user"},
        }}

    with sessions.begin() as db:
        db.add(Monitor(id=1))
        db.add(Endpoint(id="006", name="lab-linux"))
        case = ingest(db, make_hit("det-1", "5763", 10, "05"))
        case_id = case.id

    async def fake_context(_case):
        hits = [make_hit("fail-1", "5716", 5, "03"), make_hit("ok-1", "5715", 3, "06")]
        events = [collect.normalize(h) for h in hits]
        return events, "indexed_window"

    def forbid_cloud(*_args, **_kwargs):
        raise AssertionError("Background context retrieval must never call cloud AI.")

    monkeypatch.setattr(collect, "context_for", fake_context)
    monkeypatch.setattr(playbook, "enhance", forbid_cloud)

    async def run():
        coord = collect.ContextCoordinator(sessions, max_concurrent=2, cooldown_s=0.01, max_retries=3)
        assert coord.schedule(case_id) is True
        assert coord.schedule(case_id) is False  # coalesced while pending
        await coord.wait_idle()
        with sessions() as db:
            c = db.get(Case, case_id)
            view = case_view(db, c, detail=True, checking=coord.is_pending(case_id))
            assert view["owner"] is None
            assert view["status"] == "New"
            assert view["draft"] is None
            assert view["wazuh_severity"] == "High"
            assert view["priority"] == "Critical"
            assert "success" in view["priority_reason"].lower()
            assert view["preliminary"]["assessment"] == "Possible successful access"
            assert view["coverage"] == "indexed_window"
            assert view["context_checked"] is not None
            assert view["failures"] == 1 and view["successes"] == 1 and view["detections"] == 1
            v_before, ev_before = c.version, c.evidence_version
        # Repeat refresh with identical events must not duplicate or bump versions
        assert await collect.refresh(sessions, case_id, v_before, background=True) is True
        with sessions() as db:
            c = db.get(Case, case_id)
            assert c.version == v_before
            assert c.evidence_version == ev_before
            assert len(evidence_for(db, case_id)) == 3
            assert len(db.scalars(select(Case)).all()) == 1

    asyncio.run(run())


def test_context_states_backoff_stale_discard_and_resolved_protection(monkeypatch):
    import asyncio
    from app.siege import collect
    from app.siege.store import Base, Case, Endpoint, Monitor, connect

    engine, sessions = connect("sqlite+pysqlite:///:memory:")
    Base.metadata.create_all(engine)

    with sessions.begin() as db:
        db.add(Monitor(id=1))
        db.add(Endpoint(id="006", name="lab-linux"))
        db.add(Case(id="c-missing", endpoint="006", ip=None, account=None,
                    first="2026-12-22T10:00:00.000+00:00", last="2026-12-22T10:01:00.000+00:00", level=10))
        db.add(Case(id="c-unavail", endpoint="006", ip="192.0.2.50", account="ops",
                    first="2026-12-22T10:00:00.000+00:00", last="2026-12-22T10:01:00.000+00:00", level=10,
                    coverage="indexed_window", context_checked="2026-12-22T10:01:00.000+00:00"))
        db.add(Case(id="c-resolved", endpoint="006", ip="192.0.2.51", account="ops",
                    first="2026-12-22T10:00:00.000+00:00", last="2026-12-22T10:01:00.000+00:00", level=10,
                    status="Resolved", coverage="not_checked"))
        db.add(Case(id="c-partial", endpoint="006", ip="192.0.2.52", account="ops",
                    first="2026-12-22T10:00:00.000+00:00", last="2026-12-22T10:01:00.000+00:00", level=10))

    async def run():
        # Missing identity updates attempted only, not context_checked
        assert await collect.refresh(sessions, "c-missing", 1, background=True) is True
        with sessions() as db:
            c = db.get(Case, "c-missing")
            assert c.coverage == "identity_missing"
            assert c.context_attempted is not None
            assert c.context_checked is None

        # Resolved case is skipped in background mode
        assert await collect.refresh(sessions, "c-resolved", 1, background=True) is True
        with sessions() as db:
            assert db.get(Case, "c-resolved").coverage == "not_checked"

        # Unavailable source does not bump evidence_version or wipe prior context_checked
        calls = {"n": 0}
        async def unavailable_ctx(_case):
            calls["n"] += 1
            return [], "unavailable"

        monkeypatch.setattr(collect, "context_for", unavailable_ctx)
        coord = collect.ContextCoordinator(sessions, max_concurrent=1, cooldown_s=60.0, max_retries=2)
        assert coord.schedule("c-unavail") is True
        await coord.wait_idle()
        assert calls["n"] == 1
        assert coord.schedule("c-unavail") is False  # cooled down
        with sessions() as db:
            c = db.get(Case, "c-unavail")
            assert c.coverage == "indexed_window"
            assert c.context_checked == "2026-12-22T10:01:00.000+00:00"
            assert c.context_attempted is not None
            assert c.version == 1 and c.evidence_version == 1

        # Reset backoff allows retry; after max_retries stops retrying
        assert coord.schedule("c-unavail", reset_backoff=True) is True
        await coord.wait_idle()
        coord._state["c-unavail"]["next_at"] = 0.0
        assert coord.schedule("c-unavail") is True
        await coord.wait_idle()
        coord._state["c-unavail"]["next_at"] = 0.0
        assert coord.schedule("c-unavail") is False  # reached max_retries=2

        # Concurrent version change discards stale background result
        async def partial_ctx(_case):
            with sessions.begin() as db:
                row = db.get(Case, "c-partial")
                row.version += 1
                row.draft = {"summary": "Analyst working edit", "evidence_version": 1}
            return [], "partial"

        monkeypatch.setattr(collect, "context_for", partial_ctx)
        assert await collect.refresh(sessions, "c-partial", 1, background=True) is False
        with sessions() as db:
            c = db.get(Case, "c-partial")
            assert c.draft["summary"] == "Analyst working edit"
            assert c.coverage == "not_checked"

    asyncio.run(run())


def test_stale_draft_blocked_and_disposition_validation_and_legacy():
    import time
    from app.siege.api import create_app
    from app.siege.store import Case, Endpoint, Evidence, connect

    url = "sqlite+pysqlite:///file:siege_soc_rules?mode=memory&cache=shared&uri=true"
    application = create_app(url, bootstrap_token="fixture-bootstrap-token-only", secure_cookies=False)
    with TestClient(application) as admin, TestClient(application) as reviewer:
        assert admin.post("/api/siege/join", json={"token": "fixture-bootstrap-token-only", "name": "Analyst", "username": "analyst", "password": "correct horse battery"}).status_code == 200
        tok = admin.post("/api/siege/invites", json={"role": "reviewer"}).json()["token"]
        assert reviewer.post("/api/siege/join", json={"token": tok, "name": "Reviewer", "username": "reviewer", "password": "correct horse battery"}).status_code == 200

        # Legacy resolved case without disposition
        _, sessions = connect(url)
        with sessions.begin() as db:
            db.add(Endpoint(id="006", name="legacy-host", active=True, synthetic=False))
            db.flush()
            db.add(Case(id="legacy-case-00000000000000000001", endpoint="006", ip="192.0.2.99", account="old-user",
                        first="2026-11-01T00:00:00.000+00:00", last="2026-11-01T00:05:00.000+00:00",
                        level=10, status="Resolved", coverage="indexed_window",
                        submitted={"playbook": "ssh-bruteforce", "playbook_version": "1.0.0", "source": "offline",
                                   "assessment": "Suspected SSH brute force", "summary": "Legacy summary",
                                   "observations": [], "recommendations": [], "limitations": [], "evidence_version": 1}))
            db.add(Evidence(case_id="legacy-case-00000000000000000001", index="wazuh-alerts-4.x-legacy",
                            document="legacy-doc-1", at="2026-11-01T00:01:00.000+00:00", kind="detection", rule="5763", level=10))
        legacy = reviewer.get("/api/siege/cases/legacy-case-00000000000000000001").json()
        assert legacy["disposition"] is None
        assert legacy["disposition_label"] == "Not recorded (legacy case)"

        # New case disposition validation + revision flow + freshness block
        case = admin.post("/api/siege/demo", json={"scenario": "possible_access"}).json()
        path = f"/api/siege/cases/{case['id']}"
        claimed = admin.post(path + "/claim", json={"version": case["version"]}).json()
        assert admin.post(path + "/investigate", json={"version": claimed["version"]}).status_code == 202
        for _ in range(40):
            case = admin.get(path).json()
            if case["draft"]:
                break
            time.sleep(0.05)

        assert admin.post(path + "/submit", json={"version": case["version"]}).status_code == 422
        assert admin.post(path + "/submit", json={"version": case["version"], "disposition": "made_up",
                                                  "disposition_reason": "bad"}).status_code == 422
        assert admin.post(path + "/submit", json={"version": case["version"], "disposition": "suspected_attempt",
                                                  "disposition_reason": "   "}).status_code == 422
        assert admin.post(path + "/submit", json={"version": case["version"], "disposition": "possible_compromise",
                                                  "disposition_reason": "Valid reason", "handoff_note": "  "}).status_code == 422

        # Valid submission followed by revision request
        submitted = admin.post(path + "/submit", json={"version": case["version"], "disposition": "suspected_attempt",
                                                       "disposition_reason": "Initial assessment."})
        assert submitted.status_code == 200
        revised = reviewer.post(path + "/review", json={"version": submitted.json()["version"],
                                                        "decision": "revise", "reason": "Account for the linked success."})
        assert revised.status_code == 200
        assert revised.json()["status"] == "Needs Revision"
        # Prior review activity preserved
        assert any(a["action"] == "review" for a in revised.json()["activity"])

        # Simulate material new evidence arriving
        with sessions.begin() as db:
            row = db.get(Case, case["id"])
            row.evidence_version += 1
            row.version += 1
        stale = admin.get(path).json()
        assert stale["draft_stale"] is True
        assert admin.post(path + "/submit", json={"version": stale["version"], "disposition": "possible_compromise",
                                                  "disposition_reason": "Updated", "handoff_note": "Ticket-1"}).status_code == 409

        # Resubmit with updated draft after regeneration; analyst-entered disposition carried forward
        assert admin.post(path + "/investigate", json={"version": stale["version"]}).status_code == 202
        for _ in range(40):
            case = admin.get(path).json()
            if case["draft"] and not case["draft_stale"] and not case["draft_pending"]:
                break
            time.sleep(0.05)
        assert case["draft"]["disposition"] == "suspected_attempt"
        final_sub = admin.post(path + "/submit", json={"version": case["version"], "disposition": "possible_compromise",
                                                       "disposition_reason": "Linked login after failures.",
                                                       "handoff_note": "Escalated to host owner."})
        assert final_sub.status_code == 200
        # Simulate new evidence arriving while Awaiting Review blocks approve
        with sessions.begin() as db:
            row = db.get(Case, case["id"])
            row.evidence_version += 1
            row.version += 1
        stale_rev = reviewer.get(path).json()
        assert stale_rev["draft_stale"] is True
        assert reviewer.post(path + "/review", json={"version": stale_rev["version"], "decision": "approve",
                                                     "reason": "Should fail"}).status_code == 409


def test_case_queue_filters_sorts_and_paginates_on_backend():
    from app.siege.api import create_app

    application = create_app("sqlite+pysqlite:///:memory:",
                             bootstrap_token="fixture-bootstrap-token-only", secure_cookies=False)
    with TestClient(application) as admin:
        assert admin.post("/api/siege/join", json={"token": "fixture-bootstrap-token-only", "name": "Admin", "username": "admin", "password": "correct horse battery"}).status_code == 200
        c_high = admin.post("/api/siege/demo", json={"scenario": "failed_only"}).json()
        c_crit = admin.post("/api/siege/demo", json={"scenario": "possible_access"}).json()
        c_high2 = admin.post("/api/siege/demo", json={"scenario": "failed_only"}).json()
        admin.post(f"/api/siege/cases/{c_high['id']}/claim", json={"version": c_high["version"]})

        crit_only = admin.get("/api/siege/cases?priority=Critical").json()
        assert crit_only["total"] == 1
        assert [c["id"] for c in crit_only["cases"]] == [c_crit["id"]]

        mine = admin.get("/api/siege/cases?ownership=mine").json()
        assert mine["total"] == 1
        assert [c["id"] for c in mine["cases"]] == [c_high["id"]]

        unassigned = admin.get("/api/siege/cases?ownership=unassigned").json()
        assert unassigned["total"] == 2

        by_endpoint = admin.get(f"/api/siege/cases?endpoint={c_crit['endpoint']}").json()
        assert by_endpoint["total"] == 1

        by_prio = admin.get("/api/siege/cases?sort=priority").json()
        assert by_prio["cases"][0]["id"] == c_crit["id"]

        page1 = admin.get("/api/siege/cases?limit=2&offset=0&sort=priority").json()
        assert page1["total"] == 3
        assert len(page1["cases"]) == 2
        assert page1["next_offset"] == 2
        page2 = admin.get("/api/siege/cases?limit=2&offset=2&sort=priority").json()
        assert len(page2["cases"]) == 1
        assert page2["next_offset"] is None
        assert {c["id"] for c in page1["cases"] + page2["cases"]} == {c_high["id"], c_crit["id"], c_high2["id"]}


def test_draft_for_handles_missing_detection_record():
    from types import SimpleNamespace
    from app.siege.playbook import draft_for

    case = SimpleNamespace(coverage="partial", evidence_version=1)
    result = draft_for(case, [])
    assert result["assessment"] == "Insufficient context"
    assert result["observations"][0]["citations"] == []


def test_poll_schedules_context_coordinator_without_cloud_ai(monkeypatch):
    import asyncio
    from app.siege import collect, playbook
    from app.siege.store import Base, Case, Endpoint, Monitor, connect

    engine, sessions = connect("sqlite+pysqlite:///:memory:")
    Base.metadata.create_all(engine)
    with sessions.begin() as db:
        db.add(Monitor(id=1))
        db.add(Endpoint(id="006", name="lab-linux", active=True, synthetic=False))

    class FakeResponse:
        def __init__(self, payload):
            self._payload = payload
        def raise_for_status(self):
            return self
        def json(self):
            return self._payload

    class FakeClient:
        def __init__(self):
            self.step = 0
        async def __aenter__(self):
            return self
        async def __aexit__(self, *_):
            return False
        async def post(self, url, **_kwargs):
            self.step += 1
            if self.step == 1:
                return FakeResponse({
                    "_scroll_id": "s1",
                    "timed_out": False,
                    "_shards": {"failed": 0},
                    "hits": {"hits": [{"_index": "wazuh-alerts-4.x-fixture", "_id": "det-p1", "_source": {
                        "timestamp": "2026-12-22T11:00:00Z", "agent": {"id": "006"},
                        "rule": {"id": "5763", "level": 10, "groups": ["sshd"]},
                        "decoder": {"name": "sshd"}, "data": {"srcip": "192.0.2.88", "dstuser": "demo"},
                    }}]},
                })
            return FakeResponse({"_scroll_id": "s1", "timed_out": False, "_shards": {"failed": 0}, "hits": {"hits": []}})
        async def request(self, *_args, **_kwargs):
            return FakeResponse({})

    async def fake_context(_case):
        return [collect.normalize({"_index": "wazuh-alerts-4.x-fixture", "_id": "fail-p1", "_source": {
            "timestamp": "2026-12-22T10:59:00Z", "agent": {"id": "006"},
            "rule": {"id": "5716", "level": 5, "groups": ["sshd"]},
            "decoder": {"name": "sshd"}, "data": {"srcip": "192.0.2.88", "dstuser": "demo"},
        }})], "indexed_window"

    def forbid_cloud(*_args, **_kwargs):
        raise AssertionError("poll must not call cloud AI")

    monkeypatch.setattr(collect, "client", FakeClient)
    monkeypatch.setattr(collect, "context_for", fake_context)
    monkeypatch.setattr(playbook, "enhance", forbid_cloud)

    async def run():
        coord = collect.ContextCoordinator(sessions, max_concurrent=2, cooldown_s=0.01, max_retries=2)
        await collect.poll(sessions, coordinator=coord)
        await coord.wait_idle()
        with sessions() as db:
            cases = db.query(Case).all()
            assert len(cases) == 1
            assert cases[0].coverage == "indexed_window"
            assert cases[0].context_checked is not None
            assert cases[0].owner is None

    asyncio.run(run())


def test_poll_rechecks_recent_active_case_for_late_success(monkeypatch):
    import asyncio
    from datetime import UTC, datetime, timedelta
    from app.siege import collect
    from app.siege.store import Base, Case, Endpoint, Evidence, Monitor, case_view, connect

    engine, sessions = connect("sqlite+pysqlite:///:memory:")
    Base.metadata.create_all(engine)
    now_dt = datetime.now(UTC)
    iso = lambda dt: dt.isoformat(timespec="milliseconds")

    with sessions.begin() as db:
        db.add(Monitor(id=1))
        db.add(Endpoint(id="006", name="lab-linux", active=True, synthetic=False))
        db.flush()
        # Eligible: active, last 2m ago, attempted 30s ago
        db.add(Case(id="c-eligible", endpoint="006", ip="192.0.2.10", account="target",
                    first=iso(now_dt - timedelta(minutes=3)), last=iso(now_dt - timedelta(minutes=2)),
                    level=10, coverage="indexed_window", linked_success=False,
                    context_checked=iso(now_dt - timedelta(seconds=30)),
                    context_attempted=iso(now_dt - timedelta(seconds=30))))
        db.add(Evidence(case_id="c-eligible", index="wazuh-alerts-4.x-fixture", document="f1",
                        at=iso(now_dt - timedelta(minutes=3)), kind="failure", rule="5760", level=5))
        db.add(Evidence(case_id="c-eligible", index="wazuh-alerts-4.x-fixture", document="d1",
                        at=iso(now_dt - timedelta(minutes=2)), kind="detection", rule="5763", level=10))
        # Fresh: attempted 2s ago (must NOT be re-checked yet)
        db.add(Case(id="c-fresh", endpoint="006", ip="192.0.2.11", account="target",
                    first=iso(now_dt - timedelta(minutes=2)), last=iso(now_dt - timedelta(minutes=1)),
                    level=10, coverage="indexed_window", linked_success=False,
                    context_checked=iso(now_dt - timedelta(seconds=2)),
                    context_attempted=iso(now_dt - timedelta(seconds=2))))
        # Old: last 30m ago (outside 15m window, must NOT be re-checked)
        db.add(Case(id="c-old", endpoint="006", ip="192.0.2.12", account="target",
                    first=iso(now_dt - timedelta(minutes=31)), last=iso(now_dt - timedelta(minutes=30)),
                    level=10, coverage="indexed_window", linked_success=False,
                    context_checked=iso(now_dt - timedelta(minutes=20)),
                    context_attempted=iso(now_dt - timedelta(minutes=20))))

    class EmptyResponse:
        def raise_for_status(self):
            return self
        def json(self):
            return {"_scroll_id": None, "timed_out": False, "_shards": {"failed": 0}, "hits": {"hits": []}}

    class EmptyClient:
        async def __aenter__(self):
            return self
        async def __aexit__(self, *_):
            return False
        async def post(self, *_args, **_kwargs):
            return EmptyResponse()

    checked_ids = []
    async def fake_context(case):
        checked_ids.append(case.id)
        if case.id == "c-eligible":
            return [collect.normalize({"_index": "wazuh-alerts-4.x-fixture", "_id": "s-late", "_source": {
                "timestamp": iso(now_dt - timedelta(minutes=1)), "agent": {"id": "006"},
                "rule": {"id": "5715", "level": 3, "groups": ["sshd"]},
                "decoder": {"name": "sshd"}, "data": {"srcip": "192.0.2.10", "dstuser": "target"},
            }})], "indexed_window"
        return [], "indexed_window"

    monkeypatch.setattr(collect, "client", EmptyClient)
    monkeypatch.setattr(collect, "context_for", fake_context)

    async def run():
        coord = collect.ContextCoordinator(sessions, max_concurrent=2, cooldown_s=0.01, max_retries=2)
        await collect.poll(sessions, coordinator=coord)
        await coord.wait_idle()
        assert checked_ids == ["c-eligible"]
        with sessions() as db:
            c = db.get(Case, "c-eligible")
            assert c.linked_success is True
            assert case_view(db, c)["priority"] == "Critical"
            assert db.get(Case, "c-fresh").linked_success is False
            assert db.get(Case, "c-old").linked_success is False

    asyncio.run(run())


def test_normalize_accepts_sshd_rule_40112_as_success_context():
    from app.siege.store import Base, Endpoint, connect, ingest, normalize

    engine, sessions = connect("sqlite+pysqlite:///:memory:")
    Base.metadata.create_all(engine)
    with sessions.begin() as db:
        db.add(Endpoint(id="006", name="lab-linux", active=True, synthetic=False))

    sshd_40112 = {
        "_index": "wazuh-alerts-4.x-fixture",
        "_id": "ok-40112",
        "_source": {
            "timestamp": "2026-12-22T10:24:27.972+0000",
            "agent": {"id": "006"},
            "rule": {"id": "40112", "level": 12, "groups": ["syslog", "attacks"]},
            "decoder": {"name": "sshd"},
            "data": {"srcip": "192.0.2.10", "dstuser": "target"},
        },
    }
    pam_40112 = {
        **sshd_40112,
        "_id": "pam-40112",
        "_source": {**sshd_40112["_source"], "decoder": {"name": "pam"}},
    }
    event = normalize(sshd_40112)
    assert event is not None
    assert event["kind"] == "success"
    assert event["rule"] == "40112"
    assert normalize(pam_40112) is None
    with sessions.begin() as db:
        assert ingest(db, sshd_40112) is None


def test_ai_packet_includes_sanitized_timeline_and_strips_identifiers(monkeypatch):
    import asyncio
    import json
    from types import SimpleNamespace
    from app.siege import playbook

    case = SimpleNamespace(
        id="case-uuid-secret-999",
        endpoint="006",
        ip="100.113.46.112",
        account="secret-admin",
        level=10,
        linked_success=True,
        synthetic=False,
        coverage="indexed_window",
        evidence_version=2,
    )
    records = [
        SimpleNamespace(id="ev-uuid-111", at="2026-12-22T10:19:59+00:00", kind="failure", rule="5760", level=5,
                        index="wazuh-alerts-4.x-2026.12.22", document="doc-secret-1"),
        SimpleNamespace(id="ev-uuid-222", at="2026-12-22T10:20:43+00:00", kind="detection", rule="5763", level=10,
                        index="wazuh-alerts-4.x-2026.12.22", document="doc-secret-2"),
        SimpleNamespace(id="ev-uuid-333", at="2026-12-22T10:24:27+00:00", kind="success", rule="40112", level=12,
                        index="wazuh-alerts-4.x-2026.12.22", document="doc-secret-3"),
    ]
    draft = playbook.draft_for(case, records)
    packet = playbook.build_ai_packet(case, draft, records)
    raw = json.dumps(packet)

    # Zero identifiers, indices, document IDs, or UUIDs may leave the backend
    for secret in ("100.113.46.112", "secret-admin", "006", "case-uuid-secret-999",
                   "wazuh-alerts-4.x-2026.12.22", "doc-secret-1", "doc-secret-2", "doc-secret-3",
                   "ev-uuid-111", "ev-uuid-222", "ev-uuid-333"):
        assert secret not in raw

    assert packet["assessment"] == "Possible successful access"
    assert packet["coverage"] == "indexed_window"
    assert packet["post_login_checked"] is False
    assert packet["counts"] == {"detections": 1, "failures": 1, "successes": 1, "total_evidence": 3}
    assert packet["window_seconds"] == 268
    assert [t["rule"] for t in packet["timeline"]] == ["5760", "5763", "40112"]
    assert [t["offset_s"] for t in packet["timeline"]] == [0, 44, 268]

    monkeypatch.setenv("SIEGE_NVIDIA_API_KEY", "unit-test-placeholder")
    monkeypatch.delenv("SIEGE_CLOUD_LIVE", raising=False)
    offline_res = asyncio.run(playbook.enhance(case, draft, records))
    assert offline_res["source"] == "offline"
    assert "ai_summary" not in offline_res

    captured = {}
    reply_text = {"content": json.dumps({
        "ai_summary": "One failed SSH attempt preceded a brute-force detection and a linked success 268 seconds later.",
        "suggested_justification": "Rule 5760 failure followed by Rule 5763 detection and Rule 40112 linked success after 268s.",
        "suggested_handoff": "Escalate to the endpoint owner to verify session authorization.",
    })}

    class FakeResp:
        def raise_for_status(self):
            return self
        def json(self):
            return {"choices": [{"finish_reason": "stop", "message": {"content": reply_text["content"]}}]}

    class FakeClient:
        def __init__(self, **_kwargs):
            pass
        async def __aenter__(self):
            return self
        async def __aexit__(self, *_):
            return False
        async def post(self, _url, headers=None, json=None):
            captured["payload"] = json
            return FakeResp()

    monkeypatch.setenv("SIEGE_CLOUD_LIVE", "true")
    monkeypatch.setattr(playbook.httpx, "AsyncClient", FakeClient)
    cloud_res = asyncio.run(playbook.enhance(case, draft, records))
    assert cloud_res["source"] == "nemotron"
    assert cloud_res["assessment"] == "Possible successful access"
    assert "268 seconds" in cloud_res["ai_summary"]
    assert cloud_res["ai_suggestion"] == {
        "justification": "Rule 5760 failure followed by Rule 5763 detection and Rule 40112 linked success after 268s.",
        "handoff": "Escalate to the endpoint owner to verify session authorization.",
    }
    assert "disposition" not in cloud_res
    assert "disposition_reason" not in cloud_res
    assert "handoff_note" not in cloud_res
    sent_user = captured["payload"]["messages"][1]["content"]
    assert "100.113.46.112" not in sent_user
    assert "secret-admin" not in sent_user
    assert "40112" in sent_user

    # Plain-text non-JSON reply degrades cleanly without ai_suggestion
    reply_text["content"] = "Plain fallback summary from model."
    plain_res = asyncio.run(playbook.enhance(case, draft, records))
    assert plain_res["source"] == "nemotron"
    assert plain_res["ai_summary"] == "Plain fallback summary from model."
    assert "ai_suggestion" not in plain_res

    # Timeout and connection errors fall back to offline playbook with clear ai_note
    class TimeoutClient(FakeClient):
        async def post(self, _url, headers=None, json=None):
            raise playbook.httpx.TimeoutException("timed out")

    monkeypatch.setattr(playbook.httpx, "AsyncClient", TimeoutClient)
    timeout_res = asyncio.run(playbook.enhance(case, draft, records))
    assert timeout_res["source"] == "offline"
    assert "timed out" in timeout_res["ai_note"].lower()

    class ErrorClient(FakeClient):
        async def post(self, _url, headers=None, json=None):
            raise playbook.httpx.ConnectError("refused")

    monkeypatch.setattr(playbook.httpx, "AsyncClient", ErrorClient)
    error_res = asyncio.run(playbook.enhance(case, draft, records))
    assert error_res["source"] == "offline"
    assert "unavailable" in error_res["ai_note"].lower()


def test_admin_can_delete_case_permanently_and_delete_member():
    from app.siege.api import create_app
    from app.siege.store import Case, Endpoint, connect, ingest

    url = "sqlite+pysqlite:///file:siege_admin_delete?mode=memory&cache=shared&uri=true"
    application = create_app(url, bootstrap_token="fixture-bootstrap-token-only", secure_cookies=False)
    with TestClient(application) as admin, TestClient(application) as analyst:
        assert admin.post("/api/siege/join", json={"token": "fixture-bootstrap-token-only", "name": "Admin",
                                                   "username": "admin_del", "password": "test-password-1"}).status_code == 200
        tok = admin.post("/api/siege/invites", json={"role": "analyst"}).json()["token"]
        joined = analyst.post("/api/siege/join", json={"token": tok, "name": "Analyst",
                                                       "username": "analyst_del", "password": "test-password-2"})
        assert joined.status_code == 200
        analyst_id = joined.json()["id"]
        admin_id = admin.get("/api/siege/me").json()["id"]

        # Seed a live Wazuh case via ingest()
        hit = {"_index": "wazuh-alerts-4.x-fixture", "_id": "del-det-1", "_source": {
            "timestamp": "2026-12-22T11:00:00Z", "agent": {"id": "006"},
            "rule": {"id": "5763", "level": 10, "groups": ["sshd"]},
            "decoder": {"name": "sshd"}, "data": {"srcip": "192.0.2.77", "dstuser": "target"},
        }}
        _, sessions = connect(url)
        with sessions.begin() as db:
            db.add(Endpoint(id="006", name="lab-del", active=True, synthetic=False))
            db.flush()
            live = ingest(db, hit)
            live_id = live.id

        # Non-admin denied; empty reason 422; stale version 409
        assert analyst.post(f"/api/siege/cases/{live_id}/delete", json={"version": 1, "reason": "nope"}).status_code == 403
        assert analyst.post(f"/api/siege/team/{admin_id}/delete").status_code == 403
        assert admin.post(f"/api/siege/cases/{live_id}/delete", json={"version": 1, "reason": "   "}).status_code == 422
        assert admin.post(f"/api/siege/cases/{live_id}/delete", json={"version": 99, "reason": "stale"}).status_code == 409

        # Valid permanent delete removes case and prevents same alert reopening
        res = admin.post(f"/api/siege/cases/{live_id}/delete", json={"version": 1, "reason": "Test cleanup"})
        assert res.status_code == 200
        assert res.json() == {"ok": True, "deleted": live_id}
        assert admin.get(f"/api/siege/cases/{live_id}").status_code == 404
        with sessions.begin() as db:
            assert ingest(db, hit) is None
        audit = admin.get("/api/siege/audit").json()
        assert any(e["action"] == "Case deleted" and e["detail"].get("reason") == "Test cleanup" for e in audit)

        # Cannot delete self (also last active admin)
        assert admin.post(f"/api/siege/team/{admin_id}/delete").status_code == 409

        # Analyst claims a demo case, then admin deletes analyst -> case returns to New
        demo = admin.post("/api/siege/demo", json={"scenario": "failed_only"}).json()
        assert analyst.post(f"/api/siege/cases/{demo['id']}/claim", json={"version": demo["version"]}).status_code == 200
        del_m = admin.post(f"/api/siege/team/{analyst_id}/delete")
        assert del_m.status_code == 200
        assert del_m.json()["cases_returned"] == 1
        assert analyst.get("/api/siege/me").status_code == 401
        returned = admin.get(f"/api/siege/cases/{demo['id']}").json()
        assert returned["status"] == "New"
        assert returned["owner"] is None
        audit2 = admin.get("/api/siege/audit").json()
        assert any(e["action"] == "Member deleted" and e["detail"].get("cases_returned") == 1 for e in audit2)


def test_wazuh_dashboard_link_validation_auth_and_privacy():
    from app.siege.api import create_app

    application = create_app("sqlite+pysqlite:///:memory:",
                             bootstrap_token="fixture-bootstrap-token-only", secure_cookies=False)
    with TestClient(application) as admin, TestClient(application) as reviewer:
        assert admin.post("/api/siege/join", json={"token": "fixture-bootstrap-token-only", "name": "Admin",
                                                   "username": "admin_wlink", "password": "test-password-1"}).status_code == 200
        tok = admin.post("/api/siege/invites", json={"role": "reviewer"}).json()["token"]
        assert reviewer.post("/api/siege/join", json={"token": tok, "name": "Reviewer",
                                                      "username": "rev_wlink", "password": "test-password-2"}).status_code == 200

        assert reviewer.post("/api/siege/wazuh-link", json={"url": "https://wazuh.example.test/"}).status_code == 403
        for bad in ("javascript:alert(1)", "ftp://wazuh.example.test/", "https://user:pass@wazuh.example.test/", "not-a-url"):
            assert admin.post("/api/siege/wazuh-link", json={"url": bad}).status_code == 422

        saved = admin.post("/api/siege/wazuh-link", json={"url": "https://wazuh.example.test/", "note": "Requires Tailscale"})
        assert saved.status_code == 200
        assert saved.json() == {"url": "https://wazuh.example.test/", "note": "Requires Tailscale"}

        health = admin.get("/api/siege/health").json()
        assert "dashboard_url" not in health and "wazuh.example.test" not in str(health)

        listing = reviewer.get("/api/siege/cases").json()
        assert listing["wazuh"] == {"url": "https://wazuh.example.test/", "note": "Requires Tailscale"}

        audit = admin.get("/api/siege/audit").json()
        assert any(e["action"] == "Wazuh link updated" and e["detail"].get("url") == "https://wazuh.example.test/" for e in audit)

        cleared = admin.post("/api/siege/wazuh-link", json={"url": "", "note": "ignored"})
        assert cleared.status_code == 200
        assert cleared.json() == {"url": None, "note": None}
