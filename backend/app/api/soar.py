from __future__ import annotations

import hashlib
import re
import secrets
from datetime import datetime, timezone
from ipaddress import ip_address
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

router = APIRouter()
REQUEST_ID = r"^resp-[0-9a-f]{12}$"
ActionType = Literal["document_finding", "isolate_endpoint", "block_ip", "disable_user", "collect_forensics"]


class CreateResponseRequest(BaseModel):
    case_id: str = Field(pattern=r"^case-[0-9a-f]{12}$")
    action_type: ActionType
    target: str = Field(min_length=1, max_length=200)
    reason: str = Field(min_length=10, max_length=1000)
    idempotency_key: str | None = Field(default=None, min_length=8, max_length=200)

    @model_validator(mode="after")
    def validate_target(self):
        target = self.target.strip()
        if any(ord(char) < 32 for char in target):
            raise ValueError("target contains unsupported characters")
        if self.action_type == "block_ip":
            ip_address(target)
        elif self.action_type in {"isolate_endpoint", "disable_user", "collect_forensics"} and not re.fullmatch(r"[A-Za-z0-9._@\\-]{1,200}", target):
            raise ValueError("target format is not valid for this action")
        self.target = target
        self.reason = self.reason.strip()
        return self


class DecisionRequest(BaseModel):
    decision: Literal["approve", "reject"]
    note: str = Field(default="", max_length=1000)


class CallbackRequest(BaseModel):
    request_id: str = Field(pattern=REQUEST_ID)
    status: Literal["succeeded", "failed", "dry_run_completed"]
    execution_id: str | None = Field(default=None, max_length=200)
    result: dict[str, Any] = Field(default_factory=dict)


def _serialize(row: ResponseRequest) -> dict[str, Any]:
    return {
        "request_id": row.request_id,
        "case_id": row.case_id,
        "action_type": row.action_type,
        "target": row.target,
        "reason": row.reason,
        "status": row.status,
        "dry_run": row.dry_run,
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
        return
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
        "reason": row.reason,
        "dry_run": bool(row.dry_run),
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
        record_audit(db, "response.dispatch", resource=row.request_id, context={"action_type": row.action_type, "dry_run": row.dry_run})
    except (httpx.HTTPError, RuntimeError) as exc:
        db.refresh(row)
        if row.status == "dispatched":
            row.status = "approved"
            row.dispatched_at = None
            row.result = {"error": "n8n did not accept the request", "error_type": type(exc).__name__}
            db.commit()
        record_audit(db, "response.dispatch", resource=row.request_id, result="failure", context={"error_type": type(exc).__name__})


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
    return {"success": True, "data": [_serialize(row) for row in rows], "meta": {"count": len(rows), "dry_run_default": settings.N8N_DRY_RUN}}


@router.post("/requests", status_code=201)
def create_request(body: CreateResponseRequest, db: Session = Depends(get_db)):
    case = db.query(InvestigationCase).filter(InvestigationCase.case_id == body.case_id).first()
    if case is None:
        return api_error("CASE_NOT_FOUND", "Create the response request from an existing Vigilance case.", 404)
    material = body.idempotency_key or f"{body.case_id}|{body.action_type}|{body.target}|{body.reason}"
    key = hashlib.sha256(material.encode("utf-8")).hexdigest()
    existing = db.query(ResponseRequest).filter(ResponseRequest.idempotency_key == key).first()
    if existing:
        return {"success": True, "data": _serialize(existing), "meta": {"created": False}}
    row = ResponseRequest(
        request_id=f"resp-{uuid4().hex[:12]}", case_id=body.case_id,
        action_type=body.action_type, target=body.target, reason=body.reason,
        status="pending_approval", dry_run=settings.N8N_DRY_RUN, idempotency_key=key,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    record_audit(db, "response.request", resource=row.request_id, context={"case_id": row.case_id, "action_type": row.action_type, "target": row.target, "dry_run": row.dry_run})
    return {"success": True, "data": _serialize(row), "meta": {"created": True}}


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
    row.decided_by = "local-analyst"
    row.decision_note = body.note.strip() or None
    row.decided_at = datetime.now(timezone.utc)
    row.status = "approved" if body.decision == "approve" else "rejected"
    db.commit()
    record_audit(db, "response.decision", resource=row.request_id, context={"decision": body.decision, "dry_run": row.dry_run})
    if body.decision == "approve":
        await _dispatch(row, db)
    return {"success": True, "data": _serialize(row)}


@router.post("/requests/{request_id}/dispatch")
async def retry_dispatch(request_id: str = Path(..., pattern=REQUEST_ID), db: Session = Depends(get_db)):
    row = db.query(ResponseRequest).filter(ResponseRequest.request_id == request_id).first()
    if row is None:
        return api_error("RESPONSE_NOT_FOUND", "Response request not found.", 404)
    if row.status != "approved":
        return api_error("RESPONSE_NOT_APPROVED", "Only an approved, undispatched request can be retried.", 409)
    await _dispatch(row, db)
    return {"success": True, "data": _serialize(row)}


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
        return {"success": True, "data": _serialize(row), "meta": {"duplicate": True}}
    if row.status != "dispatched":
        return api_error("RESPONSE_NOT_DISPATCHED", "Only a dispatched response request can be completed.", 409)
    row.status = body.status
    row.execution_id = body.execution_id
    row.result = body.result
    row.completed_at = datetime.now(timezone.utc)
    db.commit()
    record_audit(db, "response.complete", resource=row.request_id, result="failure" if body.status == "failed" else "success", context={"status": body.status, "execution_id": body.execution_id})
    return {"success": True, "data": _serialize(row)}
