"""Tables and evidence rules for the independent SSH case workspace."""

import hashlib
import hmac
import secrets
from datetime import UTC, datetime, timedelta
from ipaddress import ip_address, ip_network

from sqlalchemy import JSON, Boolean, ForeignKey, Integer, String, UniqueConstraint, create_engine, inspect, select, text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, sessionmaker
from sqlalchemy.pool import StaticPool

TRIGGERS = {"5712", "5719", "5720", "5763"}
CONTEXT = {"5715": "success", "40112": "success", **dict.fromkeys(("5710", "5716", "5718", "5760"), "failure")}
FIELDS = ["timestamp", "agent.id", "rule.id", "rule.level", "rule.groups", "decoder.name", "data.srcip", "data.srcuser", "data.dstuser"]


def now():
    return datetime.now(UTC).isoformat(timespec="milliseconds")


def timestamp(value):
    result = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if result.tzinfo is None:
        raise ValueError("Expected a timestamp with a time zone")
    return result.astimezone(UTC).isoformat(timespec="milliseconds")


def uid():
    return secrets.token_hex(16)


def digest(token):
    return hashlib.sha256(token.encode()).hexdigest()


SCRYPT = {"n": 2 ** 14, "r": 8, "p": 1}


def hash_password(password, salt=None):
    salt = salt or secrets.token_bytes(16)
    key = hashlib.scrypt(password.encode(), salt=salt, dklen=32, **SCRYPT)
    return f"scrypt${SCRYPT['n']}${SCRYPT['r']}${SCRYPT['p']}${salt.hex()}${key.hex()}"


def check_password(password, stored):
    """Constant-time check; a missing hash still costs one scrypt so unknown usernames take as long."""
    try:
        _, n, r, p, salt, key = (stored or "").split("$")
        expected, salt, params = bytes.fromhex(key), bytes.fromhex(salt), dict(n=int(n), r=int(r), p=int(p))
    except ValueError:
        expected, salt, params = b"", b"\0" * 16, SCRYPT
    actual = hashlib.scrypt(password.encode(), salt=salt, dklen=32, **params)
    return bool(expected) and hmac.compare_digest(actual, expected)


class Base(DeclarativeBase):
    pass


class Member(Base):
    __tablename__ = "siege_members"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=uid)
    name: Mapped[str] = mapped_column(String(80))
    role: Mapped[str] = mapped_column(String(16))
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    username: Mapped[str | None] = mapped_column(String(32), unique=True, index=True)
    password_hash: Mapped[str | None] = mapped_column(String(255))


class Token(Base):
    __tablename__ = "siege_tokens"
    hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    kind: Mapped[str] = mapped_column(String(16))
    expires: Mapped[str] = mapped_column(String(32))
    role: Mapped[str | None] = mapped_column(String(16))
    member_id: Mapped[str | None] = mapped_column(ForeignKey(Member.id))
    created_by: Mapped[str | None] = mapped_column(String(32))
    created: Mapped[str | None] = mapped_column(String(32))


class AuthEvent(Base):
    """Sign-in and team changes. Never holds tokens or passwords."""
    __tablename__ = "siege_auth_events"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=uid)
    at: Mapped[str] = mapped_column(String(32), default=now, index=True)
    actor: Mapped[str] = mapped_column(String(80))
    action: Mapped[str] = mapped_column(String(40))
    detail: Mapped[dict] = mapped_column(JSON, default=dict)


class KnownSource(Base):
    """An admin-named machine or network, e.g. the Kali lab VM. Stored as a CIDR network; a single address is a /32 or /128."""
    __tablename__ = "siege_known_sources"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=uid)
    network: Mapped[str] = mapped_column(String(49), unique=True)
    name: Mapped[str] = mapped_column(String(80))
    note: Mapped[str | None] = mapped_column(String(200))
    added_by: Mapped[str] = mapped_column(String(80))
    added: Mapped[str] = mapped_column(String(32), default=now)


def known_view(row):
    network = ip_network(row.network)
    address = str(network.network_address) if network.prefixlen == network.max_prefixlen else str(network)
    return dict(id=row.id, address=address, name=row.name, note=row.note, added_by=row.added_by, added=row.added)


def known_source_for(db, ip):
    """The most specific known machine or network containing ip, or None."""
    try:
        address = ip_address(ip) if ip else None
    except ValueError:
        address = None
    if address is None:
        return None
    best = None
    for row in db.scalars(select(KnownSource)):
        network = ip_network(row.network)
        if network.version == address.version and address in network and (best is None or network.prefixlen > best[0]):
            best = (network.prefixlen, row)
    return known_view(best[1]) if best else None


ACTIVITY_WINDOW = timedelta(minutes=10)


def attempt_activity(records):
    """(last attempt, login attempts per minute over the 10 minutes before it). Rate is None with fewer than two attempts."""
    if not records:
        return None, None
    last = max(e.at for e in records)
    cutoff = (datetime.fromisoformat(last) - ACTIVITY_WINDOW).isoformat(timespec="milliseconds")
    recent = sorted(datetime.fromisoformat(e.at) for e in records if e.kind in ("failure", "success") and e.at >= cutoff)
    if len(recent) < 2:
        return last, None
    minutes = max(1.0, (recent[-1] - recent[0]).total_seconds() / 60)
    return last, round(len(recent) / minutes, 1)


class Endpoint(Base):
    __tablename__ = "siege_endpoints"
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    name: Mapped[str] = mapped_column(String(100))
    active: Mapped[bool] = mapped_column(default=True)
    synthetic: Mapped[bool] = mapped_column(default=False)


class Monitor(Base):
    __tablename__ = "siege_monitor"
    id: Mapped[int] = mapped_column(primary_key=True)
    cursor: Mapped[str | None] = mapped_column(String(32))
    checked: Mapped[str | None] = mapped_column(String(32))
    status: Mapped[str] = mapped_column(String(32), default="waiting")
    epoch: Mapped[int] = mapped_column(default=0)
    dashboard_url: Mapped[str | None] = mapped_column(String(255))
    dashboard_note: Mapped[str | None] = mapped_column(String(280))


class Case(Base):
    __tablename__ = "siege_cases"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=uid)
    endpoint: Mapped[str] = mapped_column(ForeignKey(Endpoint.id), index=True)
    ip: Mapped[str | None] = mapped_column(String(45))
    account: Mapped[str | None] = mapped_column(String(128))
    first: Mapped[str] = mapped_column(String(32))
    last: Mapped[str] = mapped_column(String(32))
    level: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(32), default="New")
    owner: Mapped[str | None] = mapped_column(ForeignKey(Member.id))
    version: Mapped[int] = mapped_column(default=1)
    evidence_version: Mapped[int] = mapped_column(default=1)
    synthetic: Mapped[bool] = mapped_column(default=False)
    linked_success: Mapped[bool] = mapped_column(default=False)
    draft: Mapped[dict | None] = mapped_column(JSON)
    submitted: Mapped[dict | None] = mapped_column(JSON)
    coverage: Mapped[str] = mapped_column(String(32), default="not_checked")
    context_checked: Mapped[str | None] = mapped_column(String(32))
    context_attempted: Mapped[str | None] = mapped_column(String(32))
    job: Mapped[str | None] = mapped_column(String(32))
    job_expires: Mapped[str | None] = mapped_column(String(32))


class Evidence(Base):
    __tablename__ = "siege_evidence"
    __table_args__ = (UniqueConstraint("case_id", "index", "document"),)
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=uid)
    case_id: Mapped[str] = mapped_column(ForeignKey(Case.id), index=True)
    index: Mapped[str] = mapped_column(String(255))
    document: Mapped[str] = mapped_column(String(512))
    at: Mapped[str] = mapped_column(String(32))
    kind: Mapped[str] = mapped_column(String(16))
    rule: Mapped[str] = mapped_column(String(16))
    level: Mapped[int] = mapped_column()


class Detection(Base):
    __tablename__ = "siege_detection_ids"
    index: Mapped[str] = mapped_column(String(255), primary_key=True)
    document: Mapped[str] = mapped_column(String(512), primary_key=True)


class Activity(Base):
    __tablename__ = "siege_activity"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=uid)
    case_id: Mapped[str] = mapped_column(ForeignKey(Case.id), index=True)
    at: Mapped[str] = mapped_column(String(32), default=now)
    actor: Mapped[str] = mapped_column(String(80))
    action: Mapped[str] = mapped_column(String(40))
    detail: Mapped[dict] = mapped_column(JSON, default=dict)


def connect(url):
    if url.endswith(":memory:"):
        engine = create_engine(url, poolclass=StaticPool, connect_args={"check_same_thread": False})
    else:
        engine = create_engine(url, pool_pre_ping=True)
    return engine, sessionmaker(engine, expire_on_commit=False)


LATER_COLUMNS = {
    "siege_cases": {"context_checked": "VARCHAR(32)", "context_attempted": "VARCHAR(32)"},
    "siege_members": {"username": "VARCHAR(32)", "password_hash": "VARCHAR(255)"},
    "siege_tokens": {"created_by": "VARCHAR(32)", "created": "VARCHAR(32)"},
    "siege_monitor": {"dashboard_url": "VARCHAR(255)", "dashboard_note": "VARCHAR(280)"},
}


def ensure_schema(engine):
    """Idempotently add nullable columns introduced after the initial Siege schema."""
    inspector = inspect(engine)
    tables = set(inspector.get_table_names())
    with engine.begin() as conn:
        for table, columns in LATER_COLUMNS.items():
            if table not in tables:
                continue
            existing = {col["name"] for col in inspector.get_columns(table)}
            for column, kind in columns.items():
                if column not in existing:
                    conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {column} {kind}"))
        if "siege_members" in tables:
            conn.execute(text("CREATE UNIQUE INDEX IF NOT EXISTS ix_siege_members_username ON siege_members (username)"))


def normalize(hit):
    try:
        source = hit["_source"]
        rule, decoder = source["rule"], source["decoder"]
        rule_id, level = str(rule["id"]), int(rule["level"])
        if decoder["name"] != "sshd" or ("sshd" not in rule["groups"] and rule_id != "40112"):
            return None
        kind = CONTEXT.get(rule_id)
        if rule_id in TRIGGERS and 10 <= level <= 16:
            kind = "detection"
        if not kind:
            return None
        data = source.get("data", {})
        account = data.get("dstuser") or data.get("srcuser")
        try:
            ip = str(ip_address(data.get("srcip")))
        except ValueError:
            ip = None
        endpoint, index, document = str(source["agent"]["id"]), hit["_index"], hit["_id"]
        if not (index.startswith("wazuh-alerts-4.x-") and 0 < len(index) <= 255 and 0 < len(document) <= 512):
            return None
        return dict(endpoint=endpoint, ip=ip, account=account if isinstance(account, str) and 0 < len(account) <= 128 else None,
                    index=index, document=document, at=timestamp(source["timestamp"]), kind=kind, rule=rule_id, level=level)
    except (KeyError, ValueError, TypeError, AttributeError):
        return None


def attach(db, case, event):
    key = select(Evidence.id).where(Evidence.case_id == case.id, Evidence.index == event["index"], Evidence.document == event["document"])
    if db.scalar(key):
        return False
    db.add(Evidence(case_id=case.id, **{k: event[k] for k in ("index", "document", "at", "kind", "rule", "level")}))
    db.flush()
    return True


def ingest(db, hit):
    event = normalize(hit)
    if event is None or event["kind"] != "detection":
        return None
    endpoint = db.get(Endpoint, event["endpoint"])
    identity = (event["index"], event["document"])
    if endpoint is None or not endpoint.active or endpoint.synthetic or db.get(Detection, identity):
        return None
    at = datetime.fromisoformat(event["at"])
    case = None
    if event["ip"] and event["account"]:
        earliest = (at - timedelta(minutes=15)).isoformat(timespec="milliseconds")
        latest = (at + timedelta(minutes=15)).isoformat(timespec="milliseconds")
        case = db.scalar(select(Case).where(
            Case.endpoint == endpoint.id, Case.ip == event["ip"], Case.account == event["account"],
            Case.status.not_in(("Approved", "Resolved")), Case.last >= earliest, Case.first <= latest,
        ).order_by(Case.last.desc(), Case.id).limit(1).with_for_update())
    if case is None:
        case = Case(endpoint=endpoint.id, ip=event["ip"], account=event["account"], first=event["at"], last=event["at"], level=event["level"])
        db.add(case)
        db.flush()
        db.add(Activity(case_id=case.id, actor="Wazuh watcher", action="Case opened"))
    else:
        case.first, case.last = min(case.first, event["at"]), max(case.last, event["at"])
        case.level = max(case.level, event["level"])
        case.version += 1
        case.evidence_version += 1
    db.add(Detection(index=identity[0], document=identity[1]))
    attach(db, case, event)
    return case


def evidence_for(db, case_id):
    return list(db.scalars(select(Evidence).where(Evidence.case_id == case_id).order_by(Evidence.at, Evidence.id)))


def linked_access(records):
    first_failure = next((e for e in records if e.kind == "failure"), None)
    return first_failure is not None and any(e.kind == "success" and e.at > first_failure.at for e in records)


def case_view(db, case, detail=False, checking=False):
    from app.siege.playbook import DISPOSITIONS, draft_for

    records = evidence_for(db, case.id)
    endpoint = db.get(Endpoint, case.endpoint)
    owner = db.get(Member, case.owner) if case.owner else None
    severity = "Critical" if case.level >= 13 else "High"
    priority = "Critical" if case.linked_success else severity
    if case.linked_success:
        priority_reason = "Linked authentication success observed after prior failure"
    elif case.level >= 13:
        priority_reason = f"Original Wazuh rule level L{case.level} meets Critical threshold"
    else:
        priority_reason = f"Original Wazuh rule level L{case.level} ({severity}); no linked success verified"
    active_draft = case.submitted if case.status in ("Awaiting Review", "Approved", "Resolved") else case.draft
    draft_stale = bool(active_draft and active_draft.get("evidence_version") != case.evidence_version)
    preliminary = draft_for(case, records)
    last_attempt, per_minute = attempt_activity(records)
    disposition = active_draft.get("disposition") if active_draft else None
    if disposition:
        disposition_label = DISPOSITIONS.get(disposition, disposition)
    elif case.submitted is not None or case.status in ("Awaiting Review", "Approved", "Resolved"):
        disposition_label = "Not recorded (legacy case)"
    else:
        disposition_label = None
    result = dict(id=case.id, endpoint=case.endpoint, endpoint_name=endpoint.name, source_ip=case.ip, account=case.account,
                  status=case.status, version=case.version, evidence_version=case.evidence_version, owner_id=case.owner,
                  owner=owner.name if owner else None, first=case.first, last=case.last, level=case.level,
                  wazuh_severity=severity, priority=priority, priority_reason=priority_reason, synthetic=case.synthetic,
                  failures=sum(e.kind == "failure" for e in records), successes=sum(e.kind == "success" for e in records),
                  detections=sum(e.kind == "detection" for e in records), coverage=case.coverage,
                  context_state="checking" if checking else case.coverage,
                  context_checked=case.context_checked, context_attempted=case.context_attempted,
                  draft_stale=draft_stale, preliminary_assessment=preliminary["assessment"],
                  disposition=disposition, disposition_label=disposition_label,
                  draft_pending=bool(case.job and case.job_expires > now()),
                  last_attempt=last_attempt, attempts_per_minute=per_minute, known_source=known_source_for(db, case.ip))
    if detail:
        trail = list(db.scalars(select(Activity).where(Activity.case_id == case.id).order_by(Activity.at.desc(), Activity.id.desc()).limit(100)))
        reviewer = next((a.actor for a in trail if a.action in ("review", "resolve")), None)
        result.update(draft=case.draft, submitted=case.submitted, preliminary=preliminary,
                      disposition_reason=active_draft.get("disposition_reason") if active_draft else None,
                      handoff_note=active_draft.get("handoff_note") if active_draft else None,
                      reviewer=reviewer,
                      evidence=[dict(id=e.id, at=e.at, kind=e.kind, rule=e.rule, level=e.level, index=e.index, document=e.document) for e in records],
                      activity=[dict(at=a.at, actor=a.actor, action=a.action, detail=a.detail) for a in trail])
    return result
