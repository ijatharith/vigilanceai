from __future__ import annotations

import hashlib
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any
from uuid import uuid4

from sqlalchemy import Column, ForeignKey, Index, Integer, MetaData, Table, Text
from sqlalchemy import and_, create_engine, delete, insert, or_, select, text, update
from sqlalchemy.engine import Connection, Engine
from sqlalchemy.pool import StaticPool

from vigil.core.models import AgentResult, AlertEnvelope, CaseReport, EvidenceRecord


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


class IdempotencyConflict(ValueError):
    pass


class CaseDeleteConflict(ValueError):
    pass


class VigilStore:
    """Portable agent repository backed by PostgreSQL in production.

    PostgreSQL data is isolated in the ``agents`` schema. SQLite remains a
    supported test backend so the unit suite does not need external services.
    """

    def __init__(self, database: str | Path) -> None:
        self.engine = self._engine(database)
        self.schema = "agents" if self.engine.dialect.name == "postgresql" else None
        self.metadata = MetaData(schema=self.schema)
        case_fk = f"{self.schema}.cases.case_id" if self.schema else "cases.case_id"
        run_fk = f"{self.schema}.agent_runs.run_id" if self.schema else "agent_runs.run_id"

        self.cases = Table(
            "cases", self.metadata,
            Column("case_id", Text, primary_key=True),
            Column("alert_id", Text, nullable=False),
            Column("status", Text, nullable=False),
            Column("alert_json", Text, nullable=False),
            Column("created_at", Text, nullable=False),
            Column("updated_at", Text, nullable=False),
        )
        Index("ix_agents_cases_alert_id", self.cases.c.alert_id)
        self.agent_runs = Table(
            "agent_runs", self.metadata,
            Column("run_id", Text, primary_key=True),
            Column("case_id", Text, ForeignKey(case_fk), nullable=False),
            Column("agent_id", Text, nullable=False),
            Column("status", Text, nullable=False),
            Column("provider", Text, nullable=False),
            Column("model_id", Text, nullable=False),
            Column("result_json", Text, nullable=False),
            Column("started_at", Text, nullable=False),
            Column("completed_at", Text, nullable=False),
        )
        Index("ix_agents_runs_case_agent", self.agent_runs.c.case_id, self.agent_runs.c.agent_id)
        self.evidence = Table(
            "evidence", self.metadata,
            Column("evidence_id", Text, primary_key=True),
            Column("case_id", Text, ForeignKey(case_fk), nullable=False),
            Column("native_event_id", Text, nullable=False),
            Column("source_type", Text, nullable=False),
            Column("record_json", Text, nullable=False),
        )
        Index("ix_agents_evidence_case", self.evidence.c.case_id)
        self.tool_calls = Table(
            "tool_calls", self.metadata,
            Column("call_id", Text, primary_key=True),
            Column("run_id", Text, ForeignKey(run_fk), nullable=False),
            Column("agent_id", Text, nullable=False),
            Column("tool_name", Text, nullable=False),
            Column("status", Text, nullable=False),
            Column("call_json", Text, nullable=False),
        )
        self.memories = Table(
            "memories", self.metadata,
            Column("id", Integer, primary_key=True, autoincrement=True),
            Column("case_id", Text, nullable=False),
            Column("agent_id", Text, nullable=False),
            Column("kind", Text, nullable=False),
            Column("content_json", Text, nullable=False),
            Column("created_at", Text, nullable=False),
        )
        Index("ix_agents_memory_namespace", self.memories.c.case_id, self.memories.c.agent_id)
        self.model_assignments = Table(
            "model_assignments", self.metadata,
            Column("agent_id", Text, primary_key=True),
            Column("provider", Text, nullable=False),
            Column("model_id", Text, nullable=False),
            Column("updated_at", Text, nullable=False),
        )
        self.model_capabilities = Table(
            "model_capabilities", self.metadata,
            Column("provider", Text, primary_key=True),
            Column("model_id", Text, primary_key=True),
            Column("capability", Text, nullable=False),
            Column("checked_at", Text, nullable=False),
        )
        self.delegations = Table(
            "delegations", self.metadata,
            Column("id", Integer, primary_key=True, autoincrement=True),
            Column("case_id", Text, nullable=False),
            Column("source_agent", Text, nullable=False),
            Column("target_agent", Text, nullable=False),
            Column("purpose", Text, nullable=False),
            Column("status", Text, nullable=False),
            Column("created_at", Text, nullable=False),
        )
        self.reports = Table(
            "reports", self.metadata,
            Column("case_id", Text, ForeignKey(case_fk), primary_key=True),
            Column("report_json", Text, nullable=False),
            Column("updated_at", Text, nullable=False),
        )
        self.jobs = Table(
            "jobs", self.metadata,
            Column("job_id", Text, primary_key=True),
            Column("case_id", Text, ForeignKey(case_fk), nullable=False),
            Column("status", Text, nullable=False),
            Column("payload_json", Text, nullable=False),
            Column("idempotency_key", Text, unique=True),
            Column("attempts", Integer, nullable=False, default=0),
            Column("error", Text),
            Column("created_at", Text, nullable=False),
            Column("updated_at", Text, nullable=False),
            Column("payload_hash", Text, nullable=False),
            Column("lease_owner", Text),
            Column("lease_expires_at", Text),
            Column("heartbeat_at", Text),
        )
        Index("ix_agents_jobs_status", self.jobs.c.status, self.jobs.c.created_at)
        self.threat_intel_cache = Table(
            "threat_intel_cache", self.metadata,
            Column("indicator", Text, primary_key=True),
            Column("provider", Text, primary_key=True),
            Column("result_json", Text, nullable=False),
            Column("expires_at", Text, nullable=False),
            Column("updated_at", Text, nullable=False),
        )
        self._migrate()

    @staticmethod
    def _engine(database: str | Path) -> Engine:
        if isinstance(database, Path) or "://" not in str(database):
            path = Path(database)
            path.parent.mkdir(parents=True, exist_ok=True)
            database = f"sqlite+pysqlite:///{path.as_posix()}"
        url = str(database)
        options: dict[str, Any] = {"pool_pre_ping": True}
        if url.endswith(":memory:"):
            options.update(connect_args={"check_same_thread": False}, poolclass=StaticPool)
        elif url.startswith("sqlite"):
            options.update(connect_args={"check_same_thread": False})
        return create_engine(url, **options)

    def _migrate(self) -> None:
        if self.schema:
            with self.engine.begin() as conn:
                conn.execute(text(f"CREATE SCHEMA IF NOT EXISTS {self.schema}"))
        self.metadata.create_all(self.engine)

    @staticmethod
    def _dict(row: Any) -> dict[str, Any] | None:
        return dict(row._mapping) if row is not None else None

    @staticmethod
    def _upsert(conn: Connection, table: Table, where: Any, values: dict[str, Any]) -> None:
        if conn.execute(select(table).where(where).limit(1)).first():
            conn.execute(update(table).where(where).values(**values))
        else:
            conn.execute(insert(table).values(**values))

    def create_case(self, alert: AlertEnvelope, *, reuse_alert: bool = False) -> str:
        with self.engine.begin() as conn:
            if reuse_alert:
                row = conn.execute(select(self.cases.c.case_id).where(self.cases.c.alert_id == alert.alert_id).limit(1)).first()
                if row:
                    return str(row[0])
            case_id, now = f"case-{uuid4().hex[:12]}", _now()
            conn.execute(insert(self.cases).values(case_id=case_id, alert_id=alert.alert_id, status="queued", alert_json=alert.model_dump_json(), created_at=now, updated_at=now))
            return case_id

    def ensure_case(self, case_id: str, alert: AlertEnvelope) -> None:
        with self.engine.begin() as conn:
            if not conn.execute(select(self.cases.c.case_id).where(self.cases.c.case_id == case_id)).first():
                now = _now()
                conn.execute(insert(self.cases).values(case_id=case_id, alert_id=alert.alert_id, status="queued", alert_json=alert.model_dump_json(), created_at=now, updated_at=now))

    def set_case_status(self, case_id: str, status: str) -> None:
        with self.engine.begin() as conn:
            conn.execute(update(self.cases).where(self.cases.c.case_id == case_id).values(status=status, updated_at=_now()))

    def get_case(self, case_id: str) -> dict[str, Any] | None:
        with self.engine.connect() as conn:
            return self._dict(conn.execute(select(self.cases).where(self.cases.c.case_id == case_id)).first())

    def delete_case(self, case_id: str) -> bool:
        """Delete a finished case and all agent-owned records atomically."""
        with self.engine.begin() as conn:
            case = conn.execute(select(self.cases.c.case_id).where(self.cases.c.case_id == case_id)).first()
            if not case:
                return False
            active = conn.execute(
                select(self.jobs.c.job_id).where(
                    and_(self.jobs.c.case_id == case_id, self.jobs.c.status.in_(["queued", "running"]))
                ).limit(1)
            ).first()
            if active:
                raise CaseDeleteConflict("queued or running investigations cannot be deleted")

            run_ids = select(self.agent_runs.c.run_id).where(self.agent_runs.c.case_id == case_id)
            conn.execute(delete(self.tool_calls).where(self.tool_calls.c.run_id.in_(run_ids)))
            for table in (self.reports, self.delegations, self.memories, self.evidence, self.agent_runs, self.jobs):
                conn.execute(delete(table).where(table.c.case_id == case_id))
            conn.execute(delete(self.cases).where(self.cases.c.case_id == case_id))
            return True

    def list_cases(self, limit: int = 50) -> list[dict[str, Any]]:
        stmt = select(self.cases.c.case_id, self.cases.c.alert_id, self.cases.c.status, self.cases.c.created_at, self.cases.c.updated_at).order_by(self.cases.c.created_at.desc()).limit(min(limit, 200))
        with self.engine.connect() as conn:
            return [dict(row._mapping) for row in conn.execute(stmt)]

    def save_evidence(self, records: list[EvidenceRecord]) -> None:
        with self.engine.begin() as conn:
            for item in records:
                values = dict(evidence_id=item.evidence_id, case_id=item.case_id, native_event_id=item.native_event_id, source_type=item.source_type, record_json=item.model_dump_json())
                self._upsert(conn, self.evidence, self.evidence.c.evidence_id == item.evidence_id, values)

    def evidence_for_case(self, case_id: str) -> list[EvidenceRecord]:
        with self.engine.connect() as conn:
            rows = conn.execute(select(self.evidence.c.record_json).where(self.evidence.c.case_id == case_id))
            return [EvidenceRecord.model_validate_json(row[0]) for row in rows]

    def save_result(self, result: AgentResult) -> None:
        with self.engine.begin() as conn:
            values = dict(run_id=result.run_id, case_id=result.case_id, agent_id=result.agent_id, status=result.run_status.value, provider=result.model_provider, model_id=result.model_id, result_json=result.model_dump_json(), started_at=result.started_at.isoformat(), completed_at=result.completed_at.isoformat())
            self._upsert(conn, self.agent_runs, self.agent_runs.c.run_id == result.run_id, values)
            for call in result.tool_calls:
                call_values = dict(call_id=call.call_id, run_id=result.run_id, agent_id=result.agent_id, tool_name=call.tool_name, status=call.status, call_json=call.model_dump_json())
                self._upsert(conn, self.tool_calls, self.tool_calls.c.call_id == call.call_id, call_values)
            # Only finalize case status once no worker job or parent orchestration is still running.
            has_active_job = conn.execute(
                select(self.jobs.c.job_id).where(and_(self.jobs.c.case_id == result.case_id, self.jobs.c.status.in_(["queued", "running"]))).limit(1)
            ).first()
            has_delegation = result.agent_id != "orchestrator" and conn.execute(
                select(self.delegations.c.id).where(self.delegations.c.case_id == result.case_id).limit(1)
            ).first() is not None
            if not has_active_job and not has_delegation:
                conn.execute(update(self.cases).where(self.cases.c.case_id == result.case_id).values(status=result.run_status.value, updated_at=_now()))

    def results_for_case(self, case_id: str) -> list[AgentResult]:
        stmt = select(self.agent_runs.c.result_json).where(self.agent_runs.c.case_id == case_id).order_by(self.agent_runs.c.started_at)
        with self.engine.connect() as conn:
            return [AgentResult.model_validate_json(row[0]) for row in conn.execute(stmt)]

    def append_memory(self, case_id: str, agent_id: str, kind: str, content: dict[str, Any]) -> None:
        with self.engine.begin() as conn:
            conn.execute(insert(self.memories).values(case_id=case_id, agent_id=agent_id, kind=kind, content_json=json.dumps(content), created_at=_now()))

    def load_memory(self, case_id: str, agent_id: str, limit: int = 20) -> list[dict[str, Any]]:
        stmt = select(self.memories.c.kind, self.memories.c.content_json, self.memories.c.created_at).where(and_(self.memories.c.case_id == case_id, self.memories.c.agent_id == agent_id)).order_by(self.memories.c.id.desc()).limit(min(limit, 100))
        with self.engine.connect() as conn:
            return [{"kind": row[0], "content": json.loads(row[1]), "created_at": row[2]} for row in conn.execute(stmt)]

    def set_assignment(self, agent_id: str, provider: str, model_id: str) -> None:
        values = dict(agent_id=agent_id, provider=provider, model_id=model_id, updated_at=_now())
        with self.engine.begin() as conn:
            self._upsert(conn, self.model_assignments, self.model_assignments.c.agent_id == agent_id, values)

    def get_assignment(self, agent_id: str) -> tuple[str, str]:
        with self.engine.connect() as conn:
            row = conn.execute(select(self.model_assignments.c.provider, self.model_assignments.c.model_id).where(self.model_assignments.c.agent_id == agent_id)).first()
            return (str(row[0]), str(row[1])) if row else ("offline", "deterministic-readonly-v1")

    def all_assignments(self) -> dict[str, tuple[str, str]]:
        with self.engine.connect() as conn:
            rows = conn.execute(select(self.model_assignments.c.agent_id, self.model_assignments.c.provider, self.model_assignments.c.model_id))
            return {str(row[0]): (str(row[1]), str(row[2])) for row in rows}

    def set_model_capability(self, provider: str, model_id: str, capability: str) -> None:
        values = dict(provider=provider, model_id=model_id, capability=capability, checked_at=_now())
        where = and_(self.model_capabilities.c.provider == provider, self.model_capabilities.c.model_id == model_id)
        with self.engine.begin() as conn:
            self._upsert(conn, self.model_capabilities, where, values)

    def get_model_capability(self, provider: str, model_id: str) -> dict[str, str] | None:
        stmt = select(self.model_capabilities.c.capability, self.model_capabilities.c.checked_at).where(and_(self.model_capabilities.c.provider == provider, self.model_capabilities.c.model_id == model_id))
        with self.engine.connect() as conn:
            row = conn.execute(stmt).first()
            return {"capability": str(row[0]), "checked_at": str(row[1])} if row else None

    def record_delegation(self, case_id: str, source: str, target: str, purpose: str, status: str) -> None:
        with self.engine.begin() as conn:
            conn.execute(insert(self.delegations).values(case_id=case_id, source_agent=source, target_agent=target, purpose=purpose, status=status, created_at=_now()))

    def save_report(self, report: CaseReport) -> None:
        values = dict(case_id=report.case_id, report_json=report.model_dump_json(), updated_at=_now())
        with self.engine.begin() as conn:
            self._upsert(conn, self.reports, self.reports.c.case_id == report.case_id, values)

    def get_report(self, case_id: str) -> CaseReport | None:
        with self.engine.connect() as conn:
            row = conn.execute(select(self.reports.c.report_json).where(self.reports.c.case_id == case_id)).first()
            return CaseReport.model_validate_json(row[0]) if row else None

    def enqueue_job(self, case_id: str, payload: dict[str, Any], idempotency_key: str | None) -> tuple[str, bool]:
        serialized = json.dumps(payload, sort_keys=True, separators=(",", ":"), default=str)
        payload_hash = hashlib.sha256(serialized.encode("utf-8")).hexdigest()
        with self.engine.begin() as conn:
            if idempotency_key:
                row = conn.execute(select(self.jobs.c.job_id, self.jobs.c.payload_hash).where(self.jobs.c.idempotency_key == idempotency_key)).first()
                if row:
                    if row[1] != payload_hash:
                        raise IdempotencyConflict("idempotency key was already used with a different alert payload")
                    return str(row[0]), False
            job_id, now = f"job-{uuid4().hex[:12]}", _now()
            conn.execute(insert(self.jobs).values(job_id=job_id, case_id=case_id, status="queued", payload_json=serialized, idempotency_key=idempotency_key, attempts=0, created_at=now, updated_at=now, payload_hash=payload_hash))
            return job_id, True

    def get_job_by_idempotency(self, idempotency_key: str) -> dict[str, Any] | None:
        with self.engine.connect() as conn:
            return self._dict(conn.execute(select(self.jobs).where(self.jobs.c.idempotency_key == idempotency_key)).first())

    def claim_job(self, worker_id: str = "single-worker", lease_seconds: int = 120, max_attempts: int = 3) -> dict[str, Any] | None:
        now = datetime.now(timezone.utc)
        now_text = now.isoformat()
        eligible = and_(self.jobs.c.attempts < max_attempts, or_(self.jobs.c.status == "queued", and_(self.jobs.c.status == "running", self.jobs.c.lease_expires_at.is_not(None), self.jobs.c.lease_expires_at < now_text)))
        with self.engine.begin() as conn:
            stmt = select(self.jobs).where(eligible).order_by(self.jobs.c.created_at).limit(1)
            if self.engine.dialect.name == "postgresql":
                stmt = stmt.with_for_update(skip_locked=True)
            row = conn.execute(stmt).first()
            if not row:
                return None
            data = dict(row._mapping)
            lease_expires = (now + timedelta(seconds=max(30, lease_seconds))).isoformat()
            changed = conn.execute(update(self.jobs).where(and_(self.jobs.c.job_id == data["job_id"], eligible)).values(status="running", attempts=self.jobs.c.attempts + 1, updated_at=now_text, lease_owner=worker_id, lease_expires_at=lease_expires, heartbeat_at=now_text))
            if changed.rowcount != 1:
                return None
            data.update(status="running", attempts=int(data["attempts"]) + 1, lease_owner=worker_id, lease_expires_at=lease_expires, heartbeat_at=now_text)
            return data

    def update_job(self, job_id: str, status: str, error: str | None = None) -> None:
        with self.engine.begin() as conn:
            conn.execute(update(self.jobs).where(self.jobs.c.job_id == job_id).values(status=status, error=error, updated_at=_now(), lease_owner=None, lease_expires_at=None, heartbeat_at=None))

    def heartbeat_job(self, job_id: str, worker_id: str, lease_seconds: int = 120) -> bool:
        now = datetime.now(timezone.utc)
        with self.engine.begin() as conn:
            changed = conn.execute(update(self.jobs).where(and_(self.jobs.c.job_id == job_id, self.jobs.c.status == "running", self.jobs.c.lease_owner == worker_id)).values(heartbeat_at=now.isoformat(), lease_expires_at=(now + timedelta(seconds=max(30, lease_seconds))).isoformat(), updated_at=now.isoformat()))
            return changed.rowcount == 1

    def get_job_for_case(self, case_id: str) -> dict[str, Any] | None:
        stmt = select(self.jobs).where(self.jobs.c.case_id == case_id).order_by(self.jobs.c.created_at.desc()).limit(1)
        with self.engine.connect() as conn:
            return self._dict(conn.execute(stmt).first())

    def get_threat_intel_cache(self, indicator: str, provider: str) -> dict[str, Any] | None:
        stmt = select(self.threat_intel_cache.c.result_json).where(and_(self.threat_intel_cache.c.indicator == indicator, self.threat_intel_cache.c.provider == provider, self.threat_intel_cache.c.expires_at > _now()))
        with self.engine.connect() as conn:
            row = conn.execute(stmt).first()
            return json.loads(row[0]) if row else None

    def set_threat_intel_cache(self, indicator: str, provider: str, result: dict[str, Any], ttl_hours: int = 168) -> None:
        now = datetime.now(timezone.utc)
        values = dict(indicator=indicator, provider=provider, result_json=json.dumps(result, default=str), expires_at=(now + timedelta(hours=max(1, ttl_hours))).isoformat(), updated_at=now.isoformat())
        where = and_(self.threat_intel_cache.c.indicator == indicator, self.threat_intel_cache.c.provider == provider)
        with self.engine.begin() as conn:
            self._upsert(conn, self.threat_intel_cache, where, values)
