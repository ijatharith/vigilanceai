"""Sign-in, invitation and team-management rules for the Fortress API."""

import json
from datetime import datetime, timedelta, UTC

import pytest
from fastapi.testclient import TestClient

BOOT = "fixture-bootstrap-token-only"
PASSWORD = "correct horse battery"
MEMORY = "sqlite+pysqlite:///:memory:"


def make(url=MEMORY):
    from app.siege.api import create_app

    return create_app(url, bootstrap_token=BOOT, secure_cookies=False)


def shared(name):
    return f"sqlite+pysqlite:///file:{name}?mode=memory&cache=shared&uri=true"


def join(client, token, name="Person", username="person", password=PASSWORD):
    return client.post("/api/siege/join", json={"token": token, "name": name, "username": username, "password": password})


def login(client, username, password=PASSWORD):
    return client.post("/api/siege/login", json={"username": username, "password": password})


def invite(admin, role="reviewer", **extra):
    response = admin.post("/api/siege/invites", json={"role": role, **extra})
    assert response.status_code == 200, response.text
    return response.json()["token"]


def test_join_requires_username_and_password():
    with TestClient(make()) as client:
        assert client.post("/api/siege/join", json={"token": BOOT, "name": "Admin"}).status_code == 422
        assert join(client, BOOT, "Admin", "admin1", password="short").status_code == 422
        assert join(client, BOOT, "Admin", "x", password=PASSWORD).status_code == 422
        assert join(client, BOOT, "Admin", "admin1").status_code == 200
        me = client.get("/api/siege/me").json()
        assert me["username"] == "admin1"
        assert me["role"] == "admin"
        assert me["needs_credentials"] is False


def test_password_equal_to_username_is_rejected():
    with TestClient(make()) as client:
        assert join(client, BOOT, "Admin", "longusername1", password="LongUsername1").status_code == 422


def test_sign_in_with_username_and_password():
    with TestClient(make()) as client:
        assert join(client, BOOT, "Admin", "admin1").status_code == 200
        assert client.post("/api/siege/logout").status_code == 200
        assert client.get("/api/siege/me").status_code == 401
        assert login(client, "admin1", "wrong password here").status_code == 401
        assert login(client, "nobody", PASSWORD).status_code == 401
        signed_in = login(client, "  Admin1 ")
        assert signed_in.status_code == 200
        assert signed_in.json()["username"] == "admin1"
        assert client.get("/api/siege/me").status_code == 200


def test_taken_username_keeps_invite_usable():
    app = make()
    with TestClient(app) as admin, TestClient(app) as other:
        assert join(admin, BOOT, "Admin", "admin1").status_code == 200
        token = invite(admin)
        taken = join(other, token, "Reviewer", "ADMIN1")
        assert taken.status_code == 409
        assert join(other, token, "Reviewer", "reviewer1").status_code == 200


def test_invite_check_shows_details_without_consuming_it():
    app = make()
    with TestClient(app) as admin, TestClient(app) as guest:
        assert join(admin, BOOT, "Admin Person", "admin1").status_code == 200
        token = invite(admin, "reviewer")
        details = guest.post("/api/siege/invite/check", json={"token": token})
        assert details.status_code == 200
        body = details.json()
        assert body["role"] == "reviewer"
        assert body["invited_by"] == "Admin Person"
        assert body["recovery"] is False
        assert body["expires"] > datetime.now(UTC).isoformat()
        assert join(guest, token, "Reviewer", "reviewer1").status_code == 200
        assert guest.post("/api/siege/invite/check", json={"token": token}).status_code == 403


def test_invite_lifetime_is_chosen_by_admin():
    with TestClient(make()) as admin:
        assert join(admin, BOOT, "Admin", "admin1").status_code == 200
        created = admin.post("/api/siege/invites", json={"role": "analyst", "hours": 1}).json()
        expires = datetime.fromisoformat(created["expires"])
        assert timedelta(minutes=55) < expires - datetime.now(UTC) <= timedelta(hours=1)
        assert admin.post("/api/siege/invites", json={"role": "analyst", "hours": 0}).status_code == 422
        assert admin.post("/api/siege/invites", json={"role": "analyst", "hours": 169}).status_code == 422
        default = datetime.fromisoformat(admin.post("/api/siege/invites", json={"role": "analyst"}).json()["expires"])
        assert timedelta(hours=23) < default - datetime.now(UTC) <= timedelta(hours=24)


def test_admin_lists_and_revokes_pending_invites():
    app = make()
    with TestClient(app) as admin, TestClient(app) as guest:
        assert join(admin, BOOT, "Admin", "admin1").status_code == 200
        keep, drop = invite(admin, "analyst"), invite(admin, "reviewer")
        listing = admin.get("/api/siege/invites")
        assert listing.status_code == 200
        assert keep not in listing.text and drop not in listing.text
        pending = listing.json()
        assert sorted(i["role"] for i in pending) == ["analyst", "reviewer"]
        assert all(i["created_by"] == "Admin" for i in pending)
        target = next(i for i in pending if i["role"] == "reviewer")
        assert admin.post(f"/api/siege/invites/{target['id']}/revoke").status_code == 200
        assert admin.post(f"/api/siege/invites/{target['id']}/revoke").status_code == 404
        assert join(guest, drop, "Guest", "guest1").status_code == 403
        assert [i["role"] for i in admin.get("/api/siege/invites").json()] == ["analyst"]
        assert guest.get("/api/siege/invites").status_code == 401


def test_admin_can_revoke_another_admin_but_not_themself():
    app = make()
    with TestClient(app) as admin1, TestClient(app) as admin2:
        assert join(admin1, BOOT, "Admin One", "admin1").status_code == 200
        assert join(admin2, invite(admin1, "admin"), "Admin Two", "admin2").status_code == 200
        own_id = admin1.get("/api/siege/me").json()["id"]
        assert admin1.post(f"/api/siege/team/{own_id}/revoke").status_code == 409
        other_id = admin2.get("/api/siege/me").json()["id"]
        assert admin1.post(f"/api/siege/team/{other_id}/revoke").status_code == 200
        assert admin2.get("/api/siege/me").status_code == 401
        assert login(admin2, "admin2").status_code == 401


def test_recovery_sets_new_password_and_keeps_username():
    app = make()
    with TestClient(app) as admin, TestClient(app) as member:
        assert join(admin, BOOT, "Admin", "admin1").status_code == 200
        assert join(member, invite(admin, "analyst"), "Ana Lyst", "analyst1").status_code == 200
        member_id = member.get("/api/siege/me").json()["id"]
        assert admin.post(f"/api/siege/team/{member_id}/revoke").status_code == 200
        token = invite(admin, "analyst", member_id=member_id)
        details = member.post("/api/siege/invite/check", json={"token": token}).json()
        assert details["recovery"] is True
        assert details["name"] == "Ana Lyst"
        assert details["username"] == "analyst1"
        recovered = member.post("/api/siege/join", json={"token": token, "password": "a brand new password"})
        assert recovered.status_code == 200
        assert recovered.json()["id"] == member_id
        assert member.post("/api/siege/logout").status_code == 200
        assert login(member, "analyst1").status_code == 401
        assert login(member, "analyst1", "a brand new password").status_code == 200


def test_repeated_wrong_passwords_are_rate_limited():
    with TestClient(make()) as client:
        assert join(client, BOOT, "Admin", "admin1").status_code == 200
        for _ in range(5):
            assert login(client, "admin1", "not the password").status_code == 401
        assert login(client, "admin1").status_code == 429


def test_repeated_bad_invitations_are_rate_limited():
    with TestClient(make()) as client:
        for attempt in range(20):
            assert join(client, f"wrong-invitation-token-{attempt:04d}").status_code == 403
        assert client.post("/api/siege/invite/check", json={"token": BOOT}).status_code == 429
        assert join(client, BOOT, "Admin", "admin1").status_code == 429


def test_expired_tokens_are_deleted():
    from app.siege.store import Token, connect

    url = shared("siege_purge")
    app = make(url)
    _, sessions = connect(url)
    with TestClient(app) as client:
        past = (datetime.now(UTC) - timedelta(minutes=1)).isoformat(timespec="milliseconds")
        with sessions.begin() as db:
            db.add(Token(hash="a" * 64, kind="invite", role="analyst", expires=past))
            db.add(Token(hash="b" * 64, kind="session", expires=past))
        assert join(client, BOOT, "Admin", "admin1").status_code == 200
        with sessions() as db:
            assert db.get(Token, "a" * 64) is None
            assert db.get(Token, "b" * 64) is None


def test_live_mode_refuses_to_start_without_origin(monkeypatch):
    from app.siege.api import create_app

    monkeypatch.delenv("SIEGE_ORIGIN", raising=False)
    with pytest.raises(RuntimeError, match="SIEGE_ORIGIN"):
        create_app(MEMORY, bootstrap_token=BOOT, live=True)


def test_configured_origin_is_required_on_changes(monkeypatch):
    monkeypatch.setenv("SIEGE_ORIGIN", "https://fortress.example")
    with TestClient(make()) as client:
        body = {"token": BOOT, "name": "Admin", "username": "admin1", "password": PASSWORD}
        assert client.post("/api/siege/join", json=body).status_code == 403
        assert client.post("/api/siege/join", json=body, headers={"Origin": "https://evil.example"}).status_code == 403
        assert client.post("/api/siege/join", json=body, headers={"Origin": "https://fortress.example"}).status_code == 200


def test_auth_events_are_recorded_without_secrets():
    app = make()
    with TestClient(app) as admin, TestClient(app) as member:
        assert join(admin, BOOT, "Admin", "admin1").status_code == 200
        token = invite(admin, "analyst")
        assert join(member, token, "Ana", "analyst1").status_code == 200
        assert login(member, "analyst1", "wrong password!!").status_code == 401
        assert member.get("/api/siege/audit").status_code == 403
        member_id = member.get("/api/siege/me").json()["id"]
        assert admin.post(f"/api/siege/team/{member_id}/revoke").status_code == 200
        events = admin.get("/api/siege/audit")
        assert events.status_code == 200
        text = json.dumps(events.json())
        assert token not in text and PASSWORD not in text and "wrong password!!" not in text
        actions = [e["action"] for e in events.json()]
        for expected in ("Joined", "Invite created", "Sign-in failed", "Member revoked"):
            assert expected in actions
        latest = events.json()[0]
        assert latest["action"] == "Member revoked" and latest["actor"] == "Admin"


def test_existing_member_without_password_sets_credentials():
    from app.siege.store import Member, Token, connect, digest

    url = shared("siege_legacy")
    app = make(url)
    _, sessions = connect(url)
    with TestClient(app) as client:
        future = (datetime.now(UTC) + timedelta(days=1)).isoformat(timespec="milliseconds")
        with sessions.begin() as db:
            db.add(Member(id="c" * 32, name="Legacy", role="reviewer"))
            db.flush()
            db.add(Token(hash=digest("legacy-session-token-value"), kind="session", expires=future, member_id="c" * 32))
        client.cookies.set("vigil_siege", "legacy-session-token-value")
        assert client.get("/api/siege/me").json()["needs_credentials"] is True
        body = {"username": "legacy1", "password": PASSWORD}
        assert client.post("/api/siege/account/credentials", json=body).status_code == 200
        assert client.get("/api/siege/me").json()["needs_credentials"] is False
        assert client.post("/api/siege/account/credentials", json=body).status_code == 409
        client.cookies.clear()
        assert login(client, "legacy1").status_code == 200


def test_ensure_schema_adds_auth_columns_idempotently():
    from sqlalchemy import inspect, text
    from app.siege.store import connect, ensure_schema

    engine, _ = connect(MEMORY)
    with engine.begin() as conn:
        conn.execute(text("CREATE TABLE siege_members (id VARCHAR(32) PRIMARY KEY, name VARCHAR(80), role VARCHAR(16), active BOOLEAN)"))
        conn.execute(text("CREATE TABLE siege_tokens (hash VARCHAR(64) PRIMARY KEY, kind VARCHAR(16), expires VARCHAR(32), "
                          "role VARCHAR(16), member_id VARCHAR(32))"))
        conn.execute(text("INSERT INTO siege_members VALUES ('m1', 'Old', 'admin', 1)"))
    ensure_schema(engine)
    ensure_schema(engine)
    inspector = inspect(engine)
    assert {"username", "password_hash"} <= {c["name"] for c in inspector.get_columns("siege_members")}
    assert {"created_by", "created"} <= {c["name"] for c in inspector.get_columns("siege_tokens")}
    assert any(ix["unique"] and ix["column_names"] == ["username"] for ix in inspector.get_indexes("siege_members"))
    with engine.connect() as conn:
        assert conn.execute(text("SELECT id, username, password_hash FROM siege_members")).one() == ("m1", None, None)
