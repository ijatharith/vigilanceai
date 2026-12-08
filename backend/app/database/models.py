from sqlalchemy import (
    Column,
    Boolean,
    Integer,
    String,
    DateTime,
    JSON,
    Text,
    func
)

from app.database.connection import Base


class Alert(Base):

    __tablename__ = "alerts"

    id = Column(Integer, primary_key=True, index=True)

    alert_id = Column(String, unique=True, nullable=False, index=True)

    timestamp = Column(String, nullable=True)

    rule_id = Column(String, nullable=True)

    rule_description = Column(String, nullable=True)

    severity = Column(Integer, nullable=True)

    agent_id = Column(String, nullable=True)

    agent_name = Column(String, nullable=True)

    full_event = Column(JSON, nullable=False)

    created_at = Column(
        DateTime(timezone=True),
        server_default=func.now()
    )


class InvestigationCase(Base):
    """A case this backend submitted to the VIGIL agents service.

    The agents service owns the case, its evidence and its report. This row
    only remembers which cases were started from Vigilance so the dashboard
    can list them, plus a cached status and the analyst's review decision.
    """

    __tablename__ = "investigation_cases"

    id = Column(Integer, primary_key=True, index=True)
    case_id = Column(String, unique=True, nullable=False, index=True)

    # Where the alert came from: stored_alert | live_alert | manual
    origin = Column(String, nullable=False, default="manual")
    alert_id = Column(String, nullable=True, index=True)
    alert_summary = Column(String, nullable=True)
    alert_level = Column(Integer, nullable=True)

    # Cached from the agents service; refreshed when the dashboard polls.
    status = Column(String, nullable=False, default="queued")
    security_assessment = Column(String, nullable=True)

    # Human-owned lifecycle. The upstream agent job status above is technical;
    # this status describes where the SOC team is in its handling process.
    lifecycle_status = Column(String, nullable=False, default="new", server_default="new", index=True)
    assigned_to = Column(String, nullable=True)
    disposition = Column(String, nullable=True)
    resolution_summary = Column(Text, nullable=True)
    resolved_at = Column(DateTime(timezone=True), nullable=True)
    closed_at = Column(DateTime(timezone=True), nullable=True)

    # Analyst review: findings_accepted | findings_rejected | escalated
    review_decision = Column(String, nullable=True)
    review_note = Column(Text, nullable=True)
    reviewed_at = Column(DateTime(timezone=True), nullable=True)

    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class AuditEvent(Base):
    """Append-only record of analyst and system actions. Never updated or deleted."""

    __tablename__ = "audit_events"

    id = Column(Integer, primary_key=True, index=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), index=True)
    actor = Column(String, nullable=False)
    action = Column(String, nullable=False, index=True)
    resource = Column(String, nullable=True)
    result = Column(String, nullable=False)  # success | failure
    context = Column(JSON, nullable=True)


class ResponseRequest(Base):
    """Human-approved request dispatched to the n8n response workflow."""

    __tablename__ = "response_requests"

    id = Column(Integer, primary_key=True, index=True)
    request_id = Column(String, unique=True, nullable=False, index=True)
    case_id = Column(String, nullable=False, index=True)
    action_type = Column(String, nullable=False)
    target = Column(String, nullable=False)
    agent_id = Column(String, nullable=True)
    parent_request_id = Column(String, nullable=True, index=True)
    reason = Column(Text, nullable=False)
    status = Column(String, nullable=False, default="pending_approval", index=True)
    dry_run = Column(Boolean, nullable=False, default=True)
    execution_mode = Column(String, nullable=False, default="dry_run", server_default="dry_run")
    idempotency_key = Column(String, unique=True, nullable=False)

    requested_by = Column(String, nullable=False, default="local-analyst")
    decided_by = Column(String, nullable=True)
    decision_note = Column(Text, nullable=True)
    decided_at = Column(DateTime(timezone=True), nullable=True)
    dispatched_at = Column(DateTime(timezone=True), nullable=True)
    completed_at = Column(DateTime(timezone=True), nullable=True)
    execution_id = Column(String, nullable=True)
    result = Column(JSON, nullable=True)

    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
