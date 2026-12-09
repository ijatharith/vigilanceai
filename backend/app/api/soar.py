from __future__ import annotations

import hashlib
import secrets
from datetime import datetime, timezone
from typing import Any, Literal
from uuid import uuid4

import httpx
from fastapi import APIRouter, Depends, Header, Path, Query, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, model_validator
from sqlalchemy.orm import Session

from app.api.errors import api_error
from app.core.config import settings
from app.database.connection import get_db
from app.database.models import InvestigationCase, ResponseRequest
from app.services.audit import record_audit
from app.services.soar_policy import (
    ACTIONS, ENDPOINT_ACTIONS, IP_ACTIONS, SCRIPT_FOR, UNDO_OF, USER_ACTIONS,
    PolicyError, check_agent, check_ip, check_user,
)

router = APIRouter()
REQUEST_ID = r"^resp-[0-9a-f]{12}$"
ActionType = Literal[
    "document_finding", "isolate_endpoint", "release_endpoint", "block_ip", "unblock_ip",
    "disable_user", "enable_user", "collect_forensics",
]


def _mode() -> str:
    return "dry_run" if settings.N8N_DRY_RUN else "live"


class CreateResponseRequest(BaseModel):
    case_id: str | None = Field(default=None, pattern=r"^case-[0-9a-f]{12}$")
    action_type: ActionType
    target: str | None = Field(default=None, max_length=200)
    agent_id: str | None = Field(default=None, max_length=10)
    parent_request_id: str | None = Field(default=None, pattern=REQUEST_ID)
    reason: str = Field(min_length=10, max_length=1000)
    idempotency_key: str | None = Field(default=None, min_length=8, max_length=200)

    @model_validator(mode="after")
    def normalise(self):
        if self.target is not None:
            self.target = self.target.strip()
            if any(ord(char) < 32 for char in self.target):
                raise ValueError("target contains unsupported characters")
        if self.agent_id is not None:
            self.agent_id = self.agent_id.strip() or None
        self.reason = self.reason.strip()
        if len(self.reason) < 10:
            raise ValueError("reason must contain at least 10 non-whitespace characters")
        if self.idempotency_key is not None:
            self.idempotency_key = self.idempotency_key.strip()
            if len(self.idempotency_key) < 8:
                raise ValueError("idempotency_key must contain at least 8 non-whitespace characters")
        return self


class DecisionRequest(BaseModel):
    decision: Literal["approve", "reject"]
    note: str = Field(default="", max_length=1000)


class CallbackRequest(BaseModel):
    request_id: str = Field(pattern=REQUEST_ID)
    status: Literal["succeeded", "failed", "dry_run_completed"]
    execution_id: str | None = Field(default=None, max_length=200)
    result: dict[str, Any] = Field(default_factory=dict)


def _check_target(action_type: str, target: str | None, agent_id: str | None, live: bool) -> tuple[str, str | None]:
    """Apply the SOAR policy. Returns the normalised (target, agent_id)."""
    if action_type not in ENDPOINT_ACTIONS:
        if not target:
            raise PolicyError("TARGET_REQUIRED", "Describe what this finding refers to.")
        return target, agent_id
    if not agent_id:
        raise PolicyError("AGENT_REQUIRED", "Choose the Wazuh endpoint this action runs on.")
    agent = check_agent(agent_id, live, settings.SOAR_ALLOWED_AGENTS)
    if action_type in IP_ACTIONS:
        return check_ip(target or "", settings.SOAR_PROTECTED_IPS), agent
    if action_type in USER_ACTIONS:
        return check_user(target or "", settings.SOAR_PROTECTED_USERS), agent
    return agent, agent


def _undo_child(db: Session, request_id: str, *, exclude_request_id: str | None = None) -> ResponseRequest | None:
    query = db.query(ResponseRequest).filter(
        ResponseRequest.parent_request_id == request_id,
        ResponseRequest.status != "rejected",
    )
    if exclude_request_id:
        query = query.filter(ResponseRequest.request_id != exclude_request_id)
    return query.first()


def _validate_for_dispatch(row: ResponseRequest, db: Session) -> None:
    """Revalidate mode, target allowlists, and undo eligibility before dispatch."""
    mode = row.execution_mode or "dry_run"
    if mode != _mode():
        raise PolicyError("MODE_CHANGED", "The live/dry-run mode changed since this request was created. Create a new request.")
    live = mode == "live"
    _check_target(row.action_type, row.target, row.agent_id, live)
    if row.action_type in UNDO_OF:
        if not row.parent_request_id:
            raise PolicyError("PARENT_REQUIRED", "An undo must reference the request it reverses.")
        parent = db.query(ResponseRequest).filter(ResponseRequest.request_id == row.parent_request_id).first()
        expected_status = "succeeded" if live else "dry_run_completed"
        if (
            parent is None
            or UNDO_OF[row.action_type] != parent.action_type
            or parent.status != expected_status
            or (parent.execution_mode or "dry_run") != mode
            or _undo_child(db, parent.request_id, exclude_request_id=row.request_id) is not None
        ):
            raise PolicyError("UNDO_NOT_ALLOWED", "The parent request is no longer eligible to be undone under the current mode.")


def _serialize(row: ResponseRequest, db: Session | None = None) -> dict[str, Any]:
    child = _undo_child(db, row.request_id) if db is not None else None
    return {
        "request_id": row.request_id,
        "case_id": row.case_id,
        "action_type": row.action_type,
        "target": row.target,
        "agent_id": row.agent_id,
        "parent_request_id": row.parent_request_id,
        "undone_by": child.request_id if child else None,
        "reason": row.reason,
        "status": row.status,
        "dry_run": row.dry_run,
        "execution_mode": row.execution_mode or ("dry_run" if row.dry_run else "live"),
        "requested_by": row.requested_by,
        "decided_by": row.decided_by,
        "decision_note": row.decision_note,
        "decided_at": row.decided_at.isoformat() if row.decided_at else None,
        "dispatched_at": row.dispatched_at.isoformat() if row.dispatched_at else None,
        "completed_at": row.completed_at.isoformat() if row.completed_at else None,
        "execution_id": row.execution_id,
        "result": row.result or {},
        "created_at": row.created_at.isoformat() if row.created_at else None,
        "updated_at": row.updated_at.isoformat() if row.updated_at else None,
    }


async def _dispatch(row: ResponseRequest, db: Session) -> None:
    if not settings.N8N_WEBHOOK_URL or not settings.N8N_WEBHOOK_TOKEN:
        row.result = {"error": "n8n webhook is not configured"}
        db.commit()
        record_audit(db, "response.dispatch", resource=row.request_id, result="failure", context={"error_type": "NotConfigured"})
        return
    script, op = SCRIPT_FOR.get(row.action_type, (None, None))
    # Mark dispatched before calling n8n so synchronous (lastNode) callbacks pass
    # the state check and are not overwritten when the webhook HTTP call returns.
    row.status = "dispatched"
    row.dispatched_at = datetime.now(timezone.utc)
    db.commit()
    payload = {
        "request_id": row.request_id,
        "case_id": row.case_id,
        "action_type": row.action_type,
        "target": row.target,
        "agent_id": row.agent_id,
        "reason": row.reason,
        "dry_run": bool(row.dry_run),
        "execution_mode": row.execution_mode,
        "script": script,
        "op": op,
        "parent_request_id": row.parent_request_id,
        "idempotency_key": row.idempotency_key,
    }
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(15, connect=5), follow_redirects=False) as client:
            response = await client.post(settings.N8N_WEBHOOK_URL, json=payload, headers={"Authorization": f"Bearer {settings.N8N_WEBHOOK_TOKEN}"})
            if response.status_code not in {200, 201, 202}:
                raise RuntimeError(f"n8n returned {response.status_code}")
        db.refresh(row)
        if row.status == "dispatched":
            row.result = {"accepted_by_n8n": True}
            db.commit()
        record_audit(db, "response.dispatch", resource=row.request_id, context={"action_type": row.action_type, "execution_mode": row.execution_mode})
    except (httpx.HTTPError, RuntimeError) as exc:
        db.refresh(row)
        if row.status == "dispatched":
            row.status = "approved"
            row.dispatched_at = None
            row.result = {"error": "n8n did not accept the request", "error_type": type(exc).__name__}
            db.commit()
        record_audit(db, "response.dispatch", resource=row.request_id, result="failure", context={"error_type": type(exc).__name__})


@router.get("/policy")
def get_policy():
    return {
        "success": True,
        "data": {
            "live": not settings.N8N_DRY_RUN,
            "allowed_agents": settings.SOAR_ALLOWED_AGENTS,
            "protected_ips": settings.SOAR_PROTECTED_IPS,
            "protected_users": settings.SOAR_PROTECTED_USERS,
            "actions": list(ACTIONS),
            "undo_of": UNDO_OF,
        },
    }


@router.get("/requests")
def list_requests(
    status: str | None = Query(default=None, max_length=40),
    limit: int = Query(default=100, ge=1, le=200),
    db: Session = Depends(get_db),
):
    query = db.query(ResponseRequest)
    if status:
        query = query.filter(ResponseRequest.status == status)
    rows = query.order_by(ResponseRequest.created_at.desc()).limit(limit).all()
    return {"success": True, "data": [_serialize(row, db) for row in rows], "meta": {"count": len(rows), "dry_run_default": settings.N8N_DRY_RUN, "execution_mode": _mode()}}


def _idempotency_key(
    body: CreateResponseRequest, case_id: str, agent_id: str | None, target: str
) -> str:
    material = body.idempotency_key or f"{case_id}|{body.action_type}|{agent_id}|{target}|{body.parent_request_id}|{body.reason}"
    return hashlib.sha256(material.encode("utf-8")).hexdigest()


@router.post("/requests", status_code=201)
def create_request(body: CreateResponseRequest, db: Session = Depends(get_db)):
    mode = _mode()
    live = mode == "live"
    case_id, target, agent_id = body.case_id, body.target, body.agent_id
    parent: ResponseRequest | None = None
    if body.action_type in UNDO_OF:
        if not body.parent_request_id:
            return api_error("PARENT_REQUIRED", "An undo must reference the request it reverses.", 422)
        parent = db.query(ResponseRequest).filter(ResponseRequest.request_id == body.parent_request_id).first()
        if parent is None or UNDO_OF[body.action_type] != parent.action_type:
            return api_error("UNDO_NOT_ALLOWED", "Only a completed request of the matching type, in the current mode and not already undone, can be undone.", 409)
        case_id, target, agent_id = parent.case_id, parent.target, parent.agent_id
    elif body.parent_request_id:
        return api_error("PARENT_NOT_ALLOWED", "Only undo actions reference a parent request.", 422)
    if not case_id:
        return api_error("CASE_REQUIRED", "Create the response request from an existing Vigilance case.", 422)
    case = db.query(InvestigationCase).filter(InvestigationCase.case_id == case_id).first()
    if case is None:
        return api_error("CASE_NOT_FOUND", "Create the response request from an existing Vigilance case.", 404)
    if parent is not None:
        existing = db.query(ResponseRequest).filter(
            ResponseRequest.idempotency_key == _idempotency_key(body, case_id, agent_id, target)
        ).first()
        if existing:
            return {"success": True, "data": _serialize(existing, db), "meta": {"created": False}}
        done = "live" if live else "dry_run"
        expected_status = "succeeded" if live else "dry_run_completed"
        if (
            parent.status != expected_status
            or (parent.execution_mode or "dry_run") != done
            or _undo_child(db, parent.request_id) is not None
        ):
            return api_error("UNDO_NOT_ALLOWED", "Only a completed request of the matching type, in the current mode and not already undone, can be undone.", 409)
    try:
        target, agent_id = _check_target(body.action_type, target, agent_id, live)
    except PolicyError as exc:
        record_audit(db, "response.request", resource=case_id, result="failure", context={"action_type": body.action_type, "policy": exc.code})
        return api_error(exc.code, exc.message, 422)
    key = _idempotency_key(body, case_id, agent_id, target)
    existing = db.query(ResponseRequest).filter(ResponseRequest.idempotency_key == key).first()
    if existing:
        return {"success": True, "data": _serialize(existing, db), "meta": {"created": False}}
    row = ResponseRequest(
        request_id=f"resp-{uuid4().hex[:12]}", case_id=case_id,
        action_type=body.action_type, target=target, agent_id=agent_id,
        parent_request_id=body.parent_request_id, reason=body.reason,
        status="pending_approval", dry_run=not live, execution_mode=mode, idempotency_key=key,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    record_audit(db, "response.request", resource=row.request_id, context={"case_id": row.case_id, "action_type": row.action_type, "target": row.target, "agent_id": row.agent_id, "execution_mode": mode, "parent_request_id": row.parent_request_id})
    return {"success": True, "data": _serialize(row, db), "meta": {"created": True}}


@router.post("/requests/{request_id}/decision")
async def decide_request(
    body: DecisionRequest,
    request_id: str = Path(..., pattern=REQUEST_ID),
    db: Session = Depends(get_db),
):
    row = db.query(ResponseRequest).filter(ResponseRequest.request_id == request_id).first()
    if row is None:
        return api_error("RESPONSE_NOT_FOUND", "Response request not found.", 404)
    if row.status != "pending_approval":
        return api_error("RESPONSE_ALREADY_DECIDED", "This response request already has a decision.", 409)
    if body.decision == "approve":
        try:
            _validate_for_dispatch(row, db)
        except PolicyError as exc:
            record_audit(db, "response.decision", resource=row.request_id, result="failure", context={"policy": exc.code})
            return api_error("POLICY_CHANGED", f"The request no longer passes policy: {exc.message}", 409)
    row.decided_by = "local-analyst"
    row.decision_note = body.note.strip() or None
    row.decided_at = datetime.now(timezone.utc)
    row.status = "approved" if body.decision == "approve" else "rejected"
    db.commit()
    record_audit(db, "response.decision", resource=row.request_id, context={"decision": body.decision, "execution_mode": row.execution_mode})
    if body.decision == "approve":
        await _dispatch(row, db)
    return {"success": True, "data": _serialize(row, db)}


@router.post("/requests/{request_id}/dispatch")
async def retry_dispatch(request_id: str = Path(..., pattern=REQUEST_ID), db: Session = Depends(get_db)):
    row = db.query(ResponseRequest).filter(ResponseRequest.request_id == request_id).first()
    if row is None:
        return api_error("RESPONSE_NOT_FOUND", "Response request not found.", 404)
    if row.status != "approved":
        return api_error("RESPONSE_NOT_APPROVED", "Only an approved, undispatched request can be retried.", 409)
    try:
        _validate_for_dispatch(row, db)
    except PolicyError as exc:
        record_audit(db, "response.dispatch", resource=row.request_id, result="failure", context={"policy": exc.code})
        return api_error("POLICY_CHANGED", f"The request no longer passes policy: {exc.message}", 409)
    await _dispatch(row, db)
    return {"success": True, "data": _serialize(row, db)}


@router.delete("/requests/{request_id}")
def delete_request(request_id: str = Path(..., pattern=REQUEST_ID), db: Session = Depends(get_db)):
    row = db.query(ResponseRequest).filter(ResponseRequest.request_id == request_id).first()
    if row is None:
        return api_error("RESPONSE_NOT_FOUND", "Response request not found.", 404)
    if row.status == "dispatched":
        return api_error("RESPONSE_IN_PROGRESS", "Wait for the n8n callback before deleting this request.", 409)
    status = row.status
    db.delete(row)
    db.commit()
    record_audit(db, "response.delete", resource=request_id, context={"status": status})
    return {"success": True, "data": {"deleted": True, "request_id": request_id}}


@router.post("/callback")
def n8n_callback(body: CallbackRequest, request: Request, db: Session = Depends(get_db)):
    expected = settings.N8N_CALLBACK_TOKEN
    scheme, _, supplied = request.headers.get("Authorization", "").partition(" ")
    if not expected or scheme.lower() != "bearer" or not secrets.compare_digest(supplied, expected):
        return api_error("CALLBACK_UNAUTHORIZED", "The n8n callback token is invalid.", 401)
    row = db.query(ResponseRequest).filter(ResponseRequest.request_id == body.request_id).first()
    if row is None:
        return api_error("RESPONSE_NOT_FOUND", "Response request not found.", 404)
    if row.status in {"succeeded", "failed", "dry_run_completed"}:
        return {"success": True, "data": _serialize(row, db), "meta": {"duplicate": True}}
    if row.status != "dispatched":
        return api_error("RESPONSE_NOT_DISPATCHED", "Only a dispatched response request can be completed.", 409)
    mode = row.execution_mode or ("dry_run" if row.dry_run else "live")
    if (mode == "dry_run" and body.status == "succeeded") or (mode == "live" and body.status == "dry_run_completed"):
        return api_error("INVALID_CALLBACK_STATUS", f"Callback status {body.status} is incompatible with {mode} mode.", 422)
    row.status = body.status
    row.execution_id = body.execution_id
    row.result = body.result
    row.completed_at = datetime.now(timezone.utc)
    db.commit()
    record_audit(db, "response.complete", resource=row.request_id, result="failure" if body.status == "failed" else "success", context={"status": body.status, "execution_id": body.execution_id})
    return {"success": True, "data": _serialize(row, db)}
