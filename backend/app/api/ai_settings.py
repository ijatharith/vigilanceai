from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, Path, Query
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, SecretStr, field_validator
from sqlalchemy.orm import Session

from app.database.connection import get_db
from app.integrations.vigil_agents import AgentsServiceError, vigil_agents
from app.services.audit import record_audit

router = APIRouter()
AgentId = Literal["orchestrator", "triage", "malware", "hunter"]
ProviderId = Literal["nvidia", "deepseek", "openai", "openrouter"]


class ModelAssignmentRequest(BaseModel):
    provider: str = Field(min_length=2, max_length=50)
    model_id: str = Field(min_length=1, max_length=300)

    @field_validator("provider", "model_id")
    @classmethod
    def clean(cls, value: str) -> str:
        value = value.strip()
        if not value or any(ord(char) < 32 for char in value):
            raise ValueError("unsupported characters")
        return value


class ProviderCredentialRequest(BaseModel):
    api_key: SecretStr = Field(min_length=8, max_length=10_000)


def _error(exc: AgentsServiceError) -> JSONResponse:
    return JSONResponse(status_code=exc.status_code, content={"success": False, "error": {"code": exc.code, "message": exc.message}})


@router.get("/providers")
async def providers():
    try:
        return {"success": True, "data": await vigil_agents.providers()}
    except AgentsServiceError as exc:
        return _error(exc)


@router.get("/providers/{provider_id}/models")
async def provider_models(
    provider_id: str = Path(..., pattern=r"^[a-z0-9_-]{2,50}$"),
    refresh: bool = Query(default=False),
):
    try:
        return {"success": True, "data": await vigil_agents.models(provider_id, refresh=refresh)}
    except AgentsServiceError as exc:
        return _error(exc)


@router.put("/providers/{provider_id}/credential")
async def configure_provider(
    body: ProviderCredentialRequest,
    provider_id: ProviderId,
    db: Session = Depends(get_db),
):
    try:
        data = await vigil_agents.configure_provider(provider_id, body.api_key.get_secret_value())
    except AgentsServiceError as exc:
        record_audit(db, "ai.provider.configure", resource=provider_id, result="failure", context={"code": exc.code})
        return _error(exc)
    record_audit(db, "ai.provider.configure", resource=provider_id, context={"models_loaded": len(data.get("models", []))})
    return {"success": True, "data": data}


@router.delete("/providers/{provider_id}/credential")
async def remove_provider_credential(
    provider_id: ProviderId,
    db: Session = Depends(get_db),
):
    try:
        data = await vigil_agents.remove_provider_credential(provider_id)
    except AgentsServiceError as exc:
        record_audit(db, "ai.provider.remove", resource=provider_id, result="failure", context={"code": exc.code})
        return _error(exc)
    record_audit(db, "ai.provider.remove", resource=provider_id)
    return {"success": True, "data": data}


@router.put("/agents/{agent_id}/model")
async def assign_model(
    body: ModelAssignmentRequest,
    agent_id: AgentId,
    db: Session = Depends(get_db),
):
    try:
        data = await vigil_agents.assign_model(agent_id, body.provider, body.model_id)
    except AgentsServiceError as exc:
        record_audit(db, "ai.model.update", resource=agent_id, result="failure", context={"provider": body.provider, "code": exc.code})
        return _error(exc)
    record_audit(db, "ai.model.update", resource=agent_id, context={"provider": body.provider, "model_id": body.model_id})
    return {"success": True, "data": data}


@router.post("/agents/{agent_id}/model/probe")
async def probe_model(agent_id: AgentId, db: Session = Depends(get_db)):
    try:
        data = await vigil_agents.probe_model(agent_id)
    except AgentsServiceError as exc:
        record_audit(db, "ai.model.probe", resource=agent_id, result="failure", context={"code": exc.code})
        return _error(exc)
    record_audit(db, "ai.model.probe", resource=agent_id, context={"capability": data.get("capability")})
    return {"success": True, "data": data}
