"""Isolated web API for the Vigilance castle and review workspace."""

import asyncio
import os
import re
import secrets
import threading
import time
from contextlib import asynccontextmanager, suppress
from datetime import datetime, timedelta
from ipaddress import ip_network
from typing import Literal
from urllib.parse import urlsplit

from fastapi import FastAPI, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import and_, case as sql_case, delete, func, or_, select

from app.integrations.wazuh import wazuh
from app.siege import collect, playbook
from app.siege.store import (Activity, AuthEvent, Base, Case, Endpoint, Evidence, KnownSource, Member, Monitor, Token, case_view,
                              check_password, connect, digest, ensure_schema, evidence_for, hash_password, known_view, now, uid)

COOKIE = "vigil_siege"
PREFIX = "/api/siege"
USERNAME = re.compile(r"[a-z0-9][a-z0-9._-]{2,31}")
INVALID_INVITE = "Invitation is invalid, expired, or already used."
TOO_MANY = "Too many attempts. Wait a few minutes and try again."


class Limiter:
    """Counts recent failures per key in memory; resets when the backend restarts."""

    def __init__(self, limit, window):
        self.limit, self.window, self.hits, self.lock = limit, window, {}, threading.Lock()

    def _recent(self, key, moment):
        return [t for t in self.hits.get(key, ()) if t > moment - self.window]

    def blocked(self, key):
        with self.lock:
            recent = self._recent(key, time.monotonic())
            if recent:
                self.hits[key] = recent
            else:
                self.hits.pop(key, None)
            return len(recent) >= self.limit

    def fail(self, key):
        with self.lock:
            moment = time.monotonic()
            if len(self.hits) > 10000:
                self.hits = {k: v for k in list(self.hits) if (v := self._recent(k, moment))}
            self.hits.setdefault(key, []).append(moment)

    def clear(self, key):
        with self.lock:
            self.hits.pop(key, None)


def client_ip(request):
    # nginx sets X-Real-IP; the backend port is reachable only through nginx.
    return request.headers.get("x-real-ip") or (request.client.host if request.client else "unknown")


def clean_username(value):
    username = (value or "").strip().lower()
    if not USERNAME.fullmatch(username):
        raise HTTPException(422, "Username must be 3-32 characters: letters, numbers, dots, dashes or underscores, "
                                 "starting with a letter or number.")
    return username


def check_new_password(password, username):
    if len(password) < 12:
        raise HTTPException(422, "Password must be at least 12 characters.")
    if password.strip().lower() == username:
        raise HTTPException(422, "Password must not be the same as the username.")


def expires(**kwargs):
    return (datetime.fromisoformat(now()) + timedelta(**kwargs)).isoformat(timespec="milliseconds")


class Join(BaseModel):
    token: str = Field(min_length=20, max_length=128)
    name: str | None = Field(default=None, max_length=80)
    username: str | None = Field(default=None, max_length=64)
    password: str = Field(max_length=128)


class InviteCheck(BaseModel):
    token: str = Field(min_length=20, max_length=128)


class Credentials(BaseModel):
    username: str = Field(max_length=64)
    password: str = Field(max_length=128)


class Invite(BaseModel):
    role: Literal["admin", "analyst", "reviewer"]
    member_id: str | None = Field(default=None, pattern=r"^[a-f0-9]{32}$")
    hours: int = Field(default=24, ge=1, le=168)


class Change(BaseModel):
    version: int = Field(ge=1)
    reason: str = Field(default="", max_length=1200)
    decision: Literal["approve", "revise"] | None = None
    summary: str | None = Field(default=None, max_length=1000)
    observations: list[str] | None = Field(default=None, max_length=8)
    recommendations: list[str] | None = Field(default=None, max_length=5)
    limitations: list[str] | None = Field(default=None, max_length=5)
    disposition: str | None = Field(default=None, max_length=40)
    disposition_reason: str | None = Field(default=None, max_length=1200)
    handoff_note: str | None = Field(default=None, max_length=1200)


class EndpointChoice(BaseModel):
    id: str = Field(pattern=r"^[0-9]{3,12}$")
    active: bool = True


class WazuhLink(BaseModel):
    url: str = Field(default="", max_length=255)
    note: str = Field(default="", max_length=280)


def clean_dashboard_url(raw):
    cleaned = (raw or "").strip()
    if not cleaned:
        return None
    if any(not (32 < ord(ch) < 127) for ch in cleaned):
        raise HTTPException(422, "Enter a valid http:// or https:// URL without embedded credentials.")
    parsed = urlsplit(cleaned)
    if parsed.scheme not in ("http", "https") or not parsed.hostname or parsed.username is not None or parsed.password is not None:
        raise HTTPException(422, "Enter a valid http:// or https:// URL without embedded credentials.")
    return cleaned


class Known(BaseModel):
    address: str = Field(max_length=64)
    name: str = Field(max_length=80)
    note: str = Field(default="", max_length=200)


def clean_network(raw):
    """A single address or a range no wider than /16 (IPv4) or /48 (IPv6), so one entry can't cover the internet."""
    try:
        network = ip_network((raw or "").strip(), strict=False)
    except ValueError:
        raise HTTPException(422, "Enter an IP address such as 100.64.0.5, or a range such as 10.0.0.0/24.") from None
    if network.prefixlen < (16 if network.version == 4 else 48):
        raise HTTPException(422, "That range is too wide. Use /16 or narrower for IPv4, /48 or narrower for IPv6.")
    return str(network)


class Fixture(BaseModel):
    scenario: Literal["possible_access", "failed_only"]


def create_app(url, bootstrap_token="", secure_cookies=True, live=False):
    if live and not os.getenv("SIEGE_ORIGIN"):
        raise RuntimeError("SIEGE_ORIGIN must be set (for example https://docker.tailfec4f0.ts.net) before live mode starts.")
    engine, sessions = connect(url)
    login_limit, invite_limit = Limiter(5, 15 * 60), Limiter(20, 10 * 60)
    coordinator = collect.ContextCoordinator(sessions)
    jobs = set()

    @asynccontextmanager
    async def lifespan(_):
        Base.metadata.create_all(engine)
        ensure_schema(engine)
        with sessions.begin() as db:
            if db.get(Monitor, 1) is None:
                db.add(Monitor(id=1))
            purge(db)
            for case in db.scalars(select(Case).where(Case.job.is_not(None))):
                case.job, case.job_expires = None, None
                case.version += 1
                db.add(Activity(case_id=case.id, actor="System", action="Draft interrupted"))
        task = asyncio.create_task(collect.watch(sessions, coordinator)) if live else None
        try:
            yield
        finally:
            if task:
                task.cancel()
                with suppress(asyncio.CancelledError):
                    await task
            await coordinator.shutdown()
            pending = list(jobs)
            for job in pending:
                job.cancel()
            await asyncio.gather(*pending, return_exceptions=True)
            engine.dispose()

    app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    app.state.context_coordinator = coordinator

    @app.middleware("http")
    async def browser_boundary(request, call_next):
        if request.method not in ("GET", "HEAD", "OPTIONS"):
            origin = request.headers.get("origin")
            expected = os.getenv("SIEGE_ORIGIN")
            if (expected and origin != expected) or request.headers.get("sec-fetch-site") == "cross-site":
                return Response(status_code=403)
        response = await call_next(request)
        response.headers["Cache-Control"] = "no-store"
        return response

    def current(db, request, roles=()):
        token = request.cookies.get(COOKIE)
        row = db.get(Token, digest(token)) if token else None
        member = db.get(Member, row.member_id) if row and row.kind == "session" and row.expires > now() else None
        if not member or not member.active:
            raise HTTPException(401, "Sign in to continue.")
        if roles and member.role not in roles:
            raise HTTPException(403, "Your role cannot perform this action.")
        return member

    def member_view(member):
        return {"id": member.id, "name": member.name, "role": member.role, "username": member.username,
                "needs_credentials": member.password_hash is None}

    def purge(db):
        db.execute(delete(Token).where(Token.expires <= now()))

    def record(db, actor, action, **detail):
        db.add(AuthEvent(actor=actor, action=action, detail=detail))

    def record_alone(actor, action, **detail):
        with sessions.begin() as db:
            record(db, actor, action, **detail)

    def username_taken(db, username, member_id=None):
        return db.scalar(select(Member.id).where(Member.username == username, Member.id != member_id).limit(1)) is not None

    def start_session(db, member, response):
        raw = secrets.token_urlsafe(32)
        db.add(Token(hash=digest(raw), kind="session", expires=expires(days=7), member_id=member.id, created=now()))
        response.set_cookie(COOKIE, raw, max_age=604800, httponly=True, secure=secure_cookies, samesite="strict")

    def find_invite(db, token, lock=False):
        """Return (row, role, returning member) for a usable invitation or bootstrap token, else None."""
        row = db.get(Token, digest(token), with_for_update=lock)
        if row and row.kind == "invite" and row.expires > now():
            returning = db.get(Member, row.member_id, with_for_update=lock) if row.member_id else None
            if row.member_id and (not returning or returning.active):
                return None
            return row, row.role, returning
        if (bootstrap_token and secrets.compare_digest(token.encode(), bootstrap_token.encode())
                and not db.scalar(select(Member.id).where(Member.role == "admin").limit(1))):
            return None, "admin", None
        return None

    @app.get(PREFIX + "/health")
    def health():
        with sessions() as db:
            mon = db.get(Monitor, 1)
            return {"status": "ok", "monitor": mon.status, "checked": mon.checked}

    @app.post(PREFIX + "/invite/check")
    def check_invite(data: InviteCheck, request: Request):
        ip = client_ip(request)
        if invite_limit.blocked(ip):
            raise HTTPException(429, TOO_MANY)
        with sessions() as db:
            found = find_invite(db, data.token)
            if found:
                row, role, returning = found
                creator = db.get(Member, row.created_by) if row and row.created_by else None
                return {"role": role, "expires": row.expires if row else None, "invited_by": creator.name if creator else None,
                        "recovery": returning is not None, "name": returning.name if returning else None,
                        "username": returning.username if returning else None}
        invite_limit.fail(ip)
        raise HTTPException(403, INVALID_INVITE)

    @app.post(PREFIX + "/join")
    def join(data: Join, request: Request, response: Response):
        ip = client_ip(request)
        if invite_limit.blocked(ip):
            raise HTTPException(429, TOO_MANY)
        with sessions.begin() as db:
            db.get(Monitor, 1, with_for_update=True)
            purge(db)
            found = find_invite(db, data.token, lock=True)
            if found:
                row, role, returning = found
                if returning:
                    name = returning.name
                    username = returning.username or clean_username(data.username)
                else:
                    name = (data.name or "").strip()
                    if not name:
                        raise HTTPException(422, "Enter your name.")
                    username = clean_username(data.username)
                check_new_password(data.password, username)
                if username_taken(db, username, returning.id if returning else None):
                    raise HTTPException(409, "That username is taken.")
                creator = db.get(Member, row.created_by) if row and row.created_by else None
                if row:
                    db.delete(row)
                member = returning or Member(name=name, role=role)
                if returning:
                    member.active = True
                else:
                    db.add(member)
                member.username, member.password_hash = username, hash_password(data.password)
                db.flush()
                start_session(db, member, response)
                record(db, member.name, "Joined", role=role, username=username, recovery=returning is not None,
                       invited_by=creator.name if creator else "Bootstrap" if row is None else None)
                return member_view(member)
        invite_limit.fail(ip)
        record_alone("Unknown", "Join failed", ip=ip)
        raise HTTPException(403, INVALID_INVITE)

    @app.post(PREFIX + "/login")
    def login(data: Credentials, request: Request, response: Response):
        username = data.username.strip().lower()
        key = (client_ip(request), username)
        if login_limit.blocked(key):
            raise HTTPException(429, TOO_MANY)
        with sessions.begin() as db:
            purge(db)
            member = db.scalar(select(Member).where(Member.username == username)) if username else None
            accepted = check_password(data.password, member.password_hash if member else None) and member.active
            if accepted:
                start_session(db, member, response)
                record(db, member.name, "Signed in", username=username)
        if not accepted:
            login_limit.fail(key)
            # Only name accounts that exist, so a password typed into the username box is never stored.
            record_alone(member.name if member else "Unknown", "Sign-in failed",
                         **({"username": username} if member else {}), ip=key[0])
            raise HTTPException(401, "Username or password is incorrect.")
        login_limit.clear(key)
        return member_view(member)

    @app.post(PREFIX + "/account/credentials")
    def set_credentials(data: Credentials, request: Request):
        with sessions.begin() as db:
            db.get(Monitor, 1, with_for_update=True)
            member = current(db, request)
            if member.password_hash:
                raise HTTPException(409, "Your username and password are already set.")
            username = clean_username(data.username)
            check_new_password(data.password, username)
            if username_taken(db, username, member.id):
                raise HTTPException(409, "That username is taken.")
            member.username, member.password_hash = username, hash_password(data.password)
            record(db, member.name, "Credentials set", username=username)
            return member_view(member)

    @app.get(PREFIX + "/me")
    def me(request: Request):
        with sessions() as db:
            return member_view(current(db, request))

    @app.post(PREFIX + "/logout")
    def logout(request: Request, response: Response):
        with sessions.begin() as db:
            member = current(db, request)
            db.delete(db.get(Token, digest(request.cookies[COOKIE])))
            record(db, member.name, "Signed out")
        response.delete_cookie(COOKIE, secure=secure_cookies, httponly=True, samesite="strict")
        return {"ok": True}

    @app.post(PREFIX + "/invites")
    def invite(data: Invite, request: Request):
        with sessions.begin() as db:
            admin = current(db, request, ("admin",))
            recovering = None
            if data.member_id:
                recovering = db.get(Member, data.member_id)
                if not recovering or recovering.active or recovering.role != data.role:
                    raise HTTPException(409, "Select a revoked member to recover.")
            raw, until = secrets.token_urlsafe(32), expires(hours=data.hours)
            db.add(Token(hash=digest(raw), kind="invite", role=data.role, expires=until, member_id=data.member_id,
                         created_by=admin.id, created=now()))
            record(db, admin.name, "Invite created", role=data.role, hours=data.hours,
                   recovery_for=recovering.name if recovering else None)
            return {"token": raw, "expires": until}

    @app.get(PREFIX + "/invites")
    def pending_invites(request: Request):
        with sessions() as db:
            current(db, request, ("admin",))
            rows = db.scalars(select(Token).where(Token.kind == "invite", Token.expires > now()).order_by(Token.expires))
            names = {m.id: m.name for m in db.scalars(select(Member))}
            return [{"id": row.hash, "role": row.role, "expires": row.expires, "created": row.created,
                     "created_by": names.get(row.created_by), "recovery_for": names.get(row.member_id)} for row in rows]

    @app.post(PREFIX + "/invites/{invite_id}/revoke")
    def revoke_invite(invite_id: str, request: Request):
        with sessions.begin() as db:
            admin = current(db, request, ("admin",))
            row = db.get(Token, invite_id, with_for_update=True)
            if not row or row.kind != "invite":
                raise HTTPException(404, "Invitation is unavailable.")
            db.delete(row)
            record(db, admin.name, "Invite revoked", role=row.role)
        return {"ok": True}

    @app.get(PREFIX + "/audit")
    def audit(request: Request):
        with sessions() as db:
            current(db, request, ("admin",))
            rows = db.scalars(select(AuthEvent).order_by(AuthEvent.at.desc(), AuthEvent.id.desc()).limit(100))
            return [{"at": e.at, "actor": e.actor, "action": e.action, "detail": e.detail} for e in rows]

    @app.get(PREFIX + "/team")
    def team(request: Request):
        with sessions() as db:
            current(db, request, ("admin",))
            return [{**member_view(member), "active": member.active} for member in db.scalars(select(Member).order_by(Member.name))]

    @app.post(PREFIX + "/team/{member_id}/revoke")
    def revoke(member_id: str, request: Request):
        with sessions.begin() as db:
            db.get(Monitor, 1, with_for_update=True)
            admin = current(db, request, ("admin",))
            member = db.get(Member, member_id, with_for_update=True)
            if not member:
                raise HTTPException(404, "Member is unavailable.")
            if member.id == admin.id:
                raise HTTPException(409, "You can't revoke yourself. Ask another admin, or sign out.")
            if member.role == "admin" and not db.scalar(select(func.count()).select_from(Member).where(
                    Member.role == "admin", Member.active, Member.id != member.id)):
                raise HTTPException(409, "Fortress needs at least one active admin.")
            member.active = False
            for token in db.scalars(select(Token).where(Token.member_id == member.id)):
                db.delete(token)
            record(db, admin.name, "Member revoked", member=member.name, role=member.role)
        return {"ok": True}

    @app.post(PREFIX + "/team/{member_id}/delete")
    def delete_member(member_id: str, request: Request):
        with sessions.begin() as db:
            db.get(Monitor, 1, with_for_update=True)
            admin = current(db, request, ("admin",))
            member = db.get(Member, member_id, with_for_update=True)
            if not member:
                raise HTTPException(404, "Member is unavailable.")
            if member.id == admin.id:
                raise HTTPException(409, "You can't delete yourself. Ask another admin.")
            if member.role == "admin" and not db.scalar(select(func.count()).select_from(Member).where(
                    Member.role == "admin", Member.active, Member.id != member.id)):
                raise HTTPException(409, "Fortress needs at least one active admin.")
            for token in db.scalars(select(Token).where(Token.member_id == member.id)):
                db.delete(token)
            cases_returned = 0
            for owned in db.scalars(select(Case).where(Case.owner == member.id).with_for_update()):
                owned.owner = None
                if owned.status not in ("Approved", "Resolved"):
                    owned.status = "New"
                    owned.job, owned.job_expires = None, None
                    owned.version += 1
                    cases_returned += 1
            name, role, username = member.name, member.role, member.username
            db.delete(member)
            record(db, admin.name, "Member deleted", member=name, role=role, username=username, cases_returned=cases_returned)
        return {"ok": True, "deleted": member_id, "cases_returned": cases_returned}

    @app.get(PREFIX + "/agents")
    async def agents(request: Request):
        with sessions() as db:
            current(db, request, ("admin",))
        try:
            result = await wazuh.get_agents(limit=500)
            return [{"id": a["id"], "name": a["name"], "status": a["status"]} for a in result["data"]["affected_items"] if a["id"] != "000"]
        except Exception:
            raise HTTPException(503, "Wazuh Manager inventory is unavailable.") from None

    @app.post(PREFIX + "/endpoints")
    async def choose_endpoint(data: EndpointChoice, request: Request):
        with sessions() as db:
            current(db, request, ("admin",))
        match = next((a for a in await agents(request) if a["id"] == data.id), None) if data.active else None
        if data.active and not match:
            raise HTTPException(404, "Agent is absent from Wazuh inventory.")
        with sessions.begin() as db:
            current(db, request, ("admin",))
            mon = db.get(Monitor, 1, with_for_update=True)
            row = db.get(Endpoint, data.id)
            if data.active:
                active = list(db.scalars(select(Endpoint).where(Endpoint.active)))
                if len(active) >= 4 and not (row and row.active):
                    raise HTTPException(409, "At most four endpoints can be monitored.")
                if row is None:
                    db.add(Endpoint(id=data.id, name=match["name"][:100]))
                else:
                    row.active = True
            elif row:
                row.active = False
            mon.epoch += 1
            mon.cursor = None
        return {"ok": True}

    @app.post(PREFIX + "/wazuh-link")
    def set_wazuh_link(data: WazuhLink, request: Request):
        url = clean_dashboard_url(data.url)
        note = data.note.strip() or None
        with sessions.begin() as db:
            admin = current(db, request, ("admin",))
            mon = db.get(Monitor, 1, with_for_update=True)
            mon.dashboard_url = url
            mon.dashboard_note = note if url else None
            record(db, admin.name, "Wazuh link updated", url=url or "(cleared)")
            return {"url": mon.dashboard_url, "note": mon.dashboard_note}

    @app.get(PREFIX + "/known")
    def known_sources(request: Request):
        with sessions() as db:
            current(db, request, ("admin",))
            return [known_view(row) for row in db.scalars(select(KnownSource).order_by(KnownSource.network))]

    @app.post(PREFIX + "/known")
    def add_known_source(data: Known, request: Request):
        network, name, note = clean_network(data.address), data.name.strip(), data.note.strip() or None
        if not name:
            raise HTTPException(422, "Give the machine a name, for example Kali lab VM.")
        with sessions.begin() as db:
            admin = current(db, request, ("admin",))
            if db.scalar(select(KnownSource.id).where(KnownSource.network == network)):
                raise HTTPException(409, "That address is already on the list.")
            row = KnownSource(network=network, name=name, note=note, added_by=admin.name)
            db.add(row)
            db.flush()
            view = known_view(row)
            record(db, admin.name, "Known machine added", machine=name, address=view["address"])
            return view

    @app.post(PREFIX + "/known/{known_id}/delete")
    def remove_known_source(known_id: str, request: Request):
        with sessions.begin() as db:
            admin = current(db, request, ("admin",))
            row = db.get(KnownSource, known_id)
            if not row:
                raise HTTPException(404, "That machine is no longer on the list.")
            record(db, admin.name, "Known machine removed", machine=row.name, address=known_view(row)["address"])
            db.delete(row)
        return {"ok": True}

    @app.get(PREFIX + "/cases")
    def cases(
        request: Request,
        history: bool = False,
        offset: int = 0,
        limit: int = 100,
        priority: Literal["Critical", "High"] | None = None,
        status: str | None = None,
        endpoint: str | None = None,
        ownership: Literal["assigned", "unassigned", "mine"] | None = None,
        sort: Literal["recent", "priority"] = "recent",
    ):
        with sessions() as db:
            member = current(db, request)
            safe_offset = max(0, offset)
            safe_limit = min(max(1, limit), 100)
            conditions = [Case.status == "Resolved" if history else Case.status != "Resolved"]
            if status:
                conditions.append(Case.status == status)
            if endpoint:
                conditions.append(Case.endpoint == endpoint)
            if ownership == "assigned":
                conditions.append(Case.owner.is_not(None))
            elif ownership == "unassigned":
                conditions.append(Case.owner.is_(None))
            elif ownership == "mine":
                conditions.append(Case.owner == member.id)
            if priority == "Critical":
                conditions.append(or_(Case.linked_success.is_(True), Case.level >= 13))
            elif priority == "High":
                conditions.append(and_(Case.linked_success.is_(False), Case.level < 13))
            ordering = [Case.last.desc(), Case.id]
            if sort == "priority":
                rank = sql_case((or_(Case.linked_success.is_(True), Case.level >= 13), 1), else_=0)
                ordering.insert(0, rank.desc())
            total = db.scalar(select(func.count(Case.id)).where(*conditions)) or 0
            records = list(db.scalars(select(Case).where(*conditions).order_by(*ordering).offset(safe_offset).limit(safe_limit)))
            mon = db.get(Monitor, 1)
            return {"cases": [case_view(db, c, checking=coordinator.is_pending(c.id)) for c in records],
                    "total": total,
                    "offset": safe_offset,
                    "next_offset": safe_offset + safe_limit if safe_offset + safe_limit < total else None,
                    "wazuh": {"url": mon.dashboard_url if mon else None, "note": mon.dashboard_note if mon else None},
                    "endpoints": [{"id": e.id, "name": e.name, "synthetic": e.synthetic}
                                  for e in db.scalars(select(Endpoint).where(Endpoint.active).order_by(Endpoint.id))]}

    @app.get(PREFIX + "/cases/{case_id}")
    def detail(case_id: str, request: Request):
        with sessions() as db:
            current(db, request)
            case = db.get(Case, case_id)
            if not case:
                raise HTTPException(404, "Case not found.")
            return case_view(db, case, detail=True, checking=coordinator.is_pending(case.id))

    def locked(db, case_id, version):
        case = db.get(Case, case_id, with_for_update=True)
        if not case:
            raise HTTPException(404, "Case not found.")
        if case.version != version:
            raise HTTPException(409, "This case changed. Reload it and try again.")
        return case

    def merge_disposition(draft, data):
        updated = {**draft}
        if data.disposition is not None:
            cleaned = data.disposition.strip()
            if cleaned and cleaned not in playbook.DISPOSITIONS:
                raise HTTPException(422, "Select a valid investigation disposition.")
            updated["disposition"] = cleaned or None
            updated["disposition_label"] = playbook.DISPOSITIONS.get(cleaned) if cleaned else None
        if data.disposition_reason is not None:
            updated["disposition_reason"] = data.disposition_reason.strip()
        if data.handoff_note is not None:
            updated["handoff_note"] = data.handoff_note.strip()
        return updated

    def edit_draft(draft, data):
        edited = {**merge_disposition(draft, data), "summary": data.summary.strip()}
        for field in ("observations", "recommendations", "limitations"):
            supplied = getattr(data, field)
            if supplied is None:
                continue
            if len(supplied) != len(draft[field]) or any(not t.strip() or len(t) > 1200 for t in supplied):
                raise HTTPException(422, "Each section must keep its cited items and contain valid text.")
            edited[field] = [t.strip() if field == "limitations" else {**old, "text": t.strip()}
                             for old, t in zip(draft[field], supplied)]
        return edited

    async def run_draft(case_id, job):
        try:
            with sessions() as db:
                case = db.get(Case, case_id)
                version = case.version
            if not await collect.refresh(sessions, case_id, version):
                return
            with sessions() as db:
                case = db.get(Case, case_id)
                if case.job != job:
                    return
                version = case.version
                records = evidence_for(db, case_id)
                draft = playbook.draft_for(case, records)
            draft = await playbook.enhance(case, draft, records)
            with sessions.begin() as db:
                case = db.get(Case, case_id, with_for_update=True)
                if case.job == job and case.version == version:
                    if case.draft:
                        for field in ("disposition", "disposition_label", "disposition_reason", "handoff_note"):
                            if case.draft.get(field) is not None:
                                draft[field] = case.draft[field]
                    case.draft = draft
                    case.status = "In Investigation"
                    case.version += 1
                    db.add(Activity(case_id=case_id, actor="Playbook", action="Draft generated", detail={"source": draft["source"]}))
        finally:
            with sessions.begin() as db:
                case = db.get(Case, case_id, with_for_update=True)
                if case.job == job:
                    case.job, case.job_expires = None, None
                    case.version += 1

    @app.post(PREFIX + "/cases/{case_id}/investigate", status_code=202)
    async def investigate(case_id: str, data: Change, request: Request):
        with sessions.begin() as db:
            member = current(db, request)
            case = locked(db, case_id, data.version)
            if case.owner != member.id or case.status not in ("In Investigation", "Needs Revision"):
                raise HTTPException(403, "Only the case owner can draft this report.")
            if case.job and case.job_expires > now():
                raise HTTPException(409, "Draft is already running.")
            case.job, case.job_expires = uid(), expires(minutes=2)
            case.version += 1
            job = case.job
        task = asyncio.create_task(run_draft(case_id, job))
        jobs.add(task)
        task.add_done_callback(jobs.discard)
        return {"job": job}

    @app.post(PREFIX + "/cases/{case_id}/refresh")
    async def refresh(case_id: str, data: Change, request: Request):
        with sessions() as db:
            member = current(db, request)
            case = locked(db, case_id, data.version)
            if case.owner != member.id or case.status not in ("In Investigation", "Needs Revision"):
                raise HTTPException(403, "Only the case owner can refresh evidence during investigation.")
        if not await collect.refresh(sessions, case_id, data.version):
            raise HTTPException(409, "This case changed. Reload it and try again.")
        return detail(case_id, request)

    @app.post(PREFIX + "/cases/{case_id}/delete")
    def delete_case(case_id: str, data: Change, request: Request):
        with sessions.begin() as db:
            db.get(Monitor, 1, with_for_update=True)
            admin = current(db, request, ("admin",))
            reason = data.reason.strip()
            if not reason:
                raise HTTPException(422, "Enter a reason for deleting this case.")
            case = locked(db, case_id, data.version)
            endpoint_id = case.endpoint
            endpoint = db.get(Endpoint, endpoint_id)
            endpoint_name = endpoint.name if endpoint else endpoint_id
            ip, account, status, is_synthetic = case.ip, case.account, case.status, case.synthetic
            db.execute(delete(Activity).where(Activity.case_id == case.id))
            db.execute(delete(Evidence).where(Evidence.case_id == case.id))
            db.delete(case)
            db.flush()
            if is_synthetic and db.scalar(select(Case.id).where(Case.endpoint == endpoint_id).limit(1)) is None and endpoint:
                endpoint.active = False
            record(db, admin.name, "Case deleted", case_id=case_id, endpoint=endpoint_name,
                   ip=ip, account=account, status=status, reason=reason)
        return {"ok": True, "deleted": case_id}

    @app.post(PREFIX + "/cases/{case_id}/{action}")
    def change(case_id: str, action: Literal["claim", "save", "submit", "review", "resolve", "comment"], data: Change, request: Request):
        with sessions.begin() as db:
            member = current(db, request)
            case = locked(db, case_id, data.version)
            editable = case.status in ("In Investigation", "Needs Revision") and case.owner == member.id
            if action == "claim":
                if member.role not in ("admin", "analyst") or case.status != "New":
                    raise HTTPException(403, "This case cannot be claimed.")
                case.owner, case.status = member.id, "In Investigation"
            elif action in ("save", "submit"):
                if not editable:
                    raise HTTPException(403, "Only the owner can edit or submit this case.")
                if not case.draft or (case.job and case.job_expires > now()):
                    raise HTTPException(409, "Generate a draft first.")
                if action == "save":
                    if not data.summary or not data.summary.strip():
                        raise HTTPException(422, "Enter a summary.")
                    case.draft = edit_draft(case.draft, data)
                else:
                    if case.draft["evidence_version"] != case.evidence_version:
                        raise HTTPException(409, "Evidence changed. Generate an updated draft first.")
                    candidate = merge_disposition(case.draft, data)
                    disposition = candidate.get("disposition")
                    if not disposition or disposition not in playbook.DISPOSITIONS:
                        raise HTTPException(422, "Select a valid investigation disposition before submitting.")
                    disposition_reason = (candidate.get("disposition_reason") or "").strip()
                    if not disposition_reason:
                        raise HTTPException(422, "Enter a justification for the selected disposition.")
                    handoff_note = (candidate.get("handoff_note") or "").strip()
                    if disposition == "possible_compromise" and not handoff_note:
                        raise HTTPException(422, "Add an escalation hand-off note for a possible compromise disposition.")
                    candidate["disposition_label"] = playbook.DISPOSITIONS[disposition]
                    candidate["disposition_reason"] = disposition_reason
                    candidate["handoff_note"] = handoff_note
                    case.draft = candidate
                    case.submitted = {**candidate, "author_id": member.id, "at": now()}
                    case.status = "Awaiting Review"
            elif action in ("review", "resolve"):
                author = case.submitted.get("author_id") if case.submitted else None
                if member.role not in ("reviewer", "admin") or member.id in (case.owner, author):
                    raise HTTPException(403, "A different reviewer must make this decision.")
                expected = "Awaiting Review" if action == "review" else "Approved"
                if case.status != expected:
                    raise HTTPException(409, "Case is not ready for this decision.")
                if not data.reason.strip() or (action == "review" and data.decision is None):
                    raise HTTPException(422, "Enter the reason for this decision.")
                if action == "review":
                    if data.decision == "approve" and case.submitted["evidence_version"] != case.evidence_version:
                        raise HTTPException(409, "New evidence arrived. Return this case for an updated draft.")
                    case.status = "Approved" if data.decision == "approve" else "Needs Revision"
                    owner = db.get(Member, case.owner) if case.owner else None
                    if case.status == "Needs Revision" and not (owner and owner.active):
                        case.owner, case.status = None, "New"
                else:
                    case.status = "Resolved"
            elif not data.reason.strip() or case.status == "Resolved":
                raise HTTPException(422, "Add a comment to an active case.")
            case.version += 1
            db.add(Activity(case_id=case.id, actor=member.name, action=action,
                            detail={"reason": data.reason.strip(), "decision": data.decision,
                                    **({"disposition": case.submitted["disposition"],
                                        "disposition_label": case.submitted["disposition_label"],
                                        "revision": case.submitted} if action == "submit" else {})}))
            db.flush()
            return case_view(db, case, detail=True, checking=coordinator.is_pending(case.id))

    @app.post(PREFIX + "/demo")
    def fixture(data: Fixture, request: Request):
        if live and os.getenv("SIEGE_ALLOW_FIXTURES") != "true":
            raise HTTPException(404, "Demo fixtures are disabled.")
        with sessions.begin() as db:
            current(db, request, ("admin",))
            db.get(Monitor, 1, with_for_update=True)
            endpoint_id = "fixture-a" if data.scenario == "possible_access" else "fixture-b"
            endpoint = db.get(Endpoint, endpoint_id)
            if endpoint is None or not endpoint.active:
                if len(list(db.scalars(select(Endpoint.id).where(Endpoint.active)))) >= 4:
                    raise HTTPException(409, "Free an endpoint slot before adding a demo fortress.")
                if endpoint is None:
                    endpoint = Endpoint(id=endpoint_id, name="Demo Gateway" if endpoint_id == "fixture-a" else "Demo Bastion", synthetic=True)
                    db.add(endpoint)
                    db.flush()
                else:
                    endpoint.active = True
            case_id = uid()
            first, last = expires(minutes=-4), now()
            success = data.scenario == "possible_access"
            case = Case(id=case_id, endpoint=endpoint_id, ip="192.0.2.10", account="demo-operator", first=first,
                        last=last, level=10, synthetic=True, coverage="fixture",
                        context_checked=last, context_attempted=last, linked_success=success)
            db.add(case)
            db.flush()
            kinds = [("failure", "5716", 5)] * 12 + [("detection", "5763", 10)]
            if success:
                kinds.append(("success", "5715", 3))
            for i, (kind, rule, level) in enumerate(kinds):
                db.add(Evidence(case_id=case_id, index="synthetic-fixture", document=f"{case_id}-{i}",
                                at=expires(minutes=-4, seconds=i * 12), kind=kind, rule=rule, level=level))
            db.add(Activity(case_id=case_id, actor="Demo", action="Synthetic case created"))
            db.flush()
            return case_view(db, case, detail=True, checking=coordinator.is_pending(case.id))

    @app.post(PREFIX + "/demo/{case_id}/delete")
    def delete_demo(case_id: str, request: Request):
        with sessions.begin() as db:
            current(db, request, ("admin",))
            db.get(Monitor, 1, with_for_update=True)
            case = db.get(Case, case_id, with_for_update=True)
            if not case:
                raise HTTPException(404, "Case not found.")
            if not case.synthetic:
                raise HTTPException(403, "Only synthetic demo cases can be deleted.")
            endpoint_id = case.endpoint
            db.execute(delete(Activity).where(Activity.case_id == case.id))
            db.execute(delete(Evidence).where(Evidence.case_id == case.id))
            db.delete(case)
            db.flush()
            remaining = db.scalar(select(Case.id).where(Case.endpoint == endpoint_id).limit(1))
            if remaining is None:
                endpoint = db.get(Endpoint, endpoint_id)
                if endpoint and endpoint.synthetic:
                    endpoint.active = False
            return {"ok": True, "deleted": case_id}

    @app.post(PREFIX + "/demo/clear")
    def clear_demos(request: Request):
        with sessions.begin() as db:
            current(db, request, ("admin",))
            db.get(Monitor, 1, with_for_update=True)
            ids = list(db.scalars(select(Case.id).where(Case.synthetic.is_(True))))
            if ids:
                db.execute(delete(Activity).where(Activity.case_id.in_(ids)))
                db.execute(delete(Evidence).where(Evidence.case_id.in_(ids)))
                db.execute(delete(Case).where(Case.id.in_(ids)))
            for endpoint in db.scalars(select(Endpoint).where(Endpoint.synthetic.is_(True))):
                endpoint.active = False
            return {"ok": True, "deleted_cases": len(ids)}

    return app


def application():
    return create_app(os.environ["SIEGE_DATABASE_URL"], os.getenv("SIEGE_BOOTSTRAP_TOKEN", ""),
                      secure_cookies=os.getenv("SIEGE_SECURE_COOKIES", "true") == "true",
                      live=os.getenv("SIEGE_WATCH_ENABLED") == "true")
