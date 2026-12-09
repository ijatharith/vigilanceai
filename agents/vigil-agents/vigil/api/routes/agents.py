from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field, SecretStr, field_validator

from vigil.api.auth import require_bearer
from vigil.llm.model_catalog import ModelCatalogError
from vigil.llm.provider_registry import PREFERRED_MODELS, PREFERRED_PROVIDER_ID, PROVIDERS

router = APIRouter(prefix="/api/v1", dependencies=[Depends(require_bearer)])


class ModelAssignment(BaseModel):
    provider: str = Field(min_length=2, max_length=50)
    model_id: str = Field(min_length=1, max_length=300)

    @field_validator("provider", "model_id")
    @classmethod
    def safe_text(cls, value: str) -> str:
        value = value.strip()
        if not value or any(ord(char) < 32 for char in value):
            raise ValueError("value contains unsupported characters")
        return value


class ProviderCredential(BaseModel):
    api_key: SecretStr = Field(min_length=8, max_length=10_000)


@router.get("/agents", tags=["agents"])
def agents(request: Request):
    registry = request.app.state.registry
    output = []
    for agent_id in registry.list():
        agent = registry.create(agent_id)
        config = agent.get_config()
        provider, model = registry.dependencies.model_manager.assignment(agent_id)
        output.append({"agent_id": agent_id, "display_name": config.display_name, "purpose": config.purpose, "tools": sorted(config.allowed_tools), "skills": [s.name for s in agent.get_skills()], "provider": provider, "model_id": model})
    return {"agents": output, "plugins": registry.list_plugins()}


@router.get("/providers", tags=["models"])
def providers(request: Request):
    credentials = request.app.state.registry.dependencies.model_manager.credentials
    return {
        "providers": [
            {
                "provider_id": provider.provider_id,
                "display_name": provider.display_name,
                "configured": credentials.configured(provider.provider_id),
                "preferred": provider.provider_id == PREFERRED_PROVIDER_ID,
                **({"recommended_models": PREFERRED_MODELS} if provider.provider_id == PREFERRED_PROVIDER_ID else {}),
            }
            for provider in PROVIDERS.values()
        ],
    }


@router.get("/providers/{provider_id}/models", tags=["models"])
async def provider_models(
    provider_id: str,
    request: Request,
    refresh: bool = Query(default=False),
):
    if provider_id not in PROVIDERS:
        raise HTTPException(404, detail={"code": "provider_not_found", "message": "Unknown or unsupported model provider."})
    try:
        models, stale = await request.app.state.registry.dependencies.model_manager.models(provider_id, refresh=refresh)
    except (RuntimeError, ModelCatalogError) as exc:
        raise HTTPException(409, detail={"code": "model_catalog_unavailable", "message": str(exc)}) from exc
    return {
        "provider_id": provider_id,
        "models": [{"model_id": model.model_id, "display_name": model.display_name} for model in models],
        "stale": stale,
    }


@router.put("/providers/{provider_id}/credential", tags=["models"])
async def configure_provider(provider_id: str, body: ProviderCredential, request: Request):
    if provider_id not in PROVIDERS:
        raise HTTPException(404, detail={"code": "provider_not_found", "message": "Unknown model provider."})
    try:
        models, stale = await request.app.state.registry.dependencies.model_manager.configure_provider(
            provider_id, body.api_key.get_secret_value()
        )
    except ValueError as exc:
        raise HTTPException(422, detail={"code": "invalid_credential", "message": str(exc)}) from exc
    except ModelCatalogError as exc:
        raise HTTPException(409, detail={"code": "credential_rejected", "message": str(exc)}) from exc
    except OSError as exc:
        raise HTTPException(
            503,
            detail={"code": "credential_storage_error", "message": "Unable to persist provider credentials on the server."},
        ) from exc
    return {
        "provider_id": provider_id,
        "configured": True,
        "models": [{"model_id": model.model_id, "display_name": model.display_name} for model in models],
        "stale": stale,
    }


@router.delete("/providers/{provider_id}/credential", tags=["models"])
def remove_provider_credential(provider_id: str, request: Request):
    if provider_id not in PROVIDERS:
        raise HTTPException(404, detail={"code": "provider_not_found", "message": "Unknown model provider."})
    manager = request.app.state.registry.dependencies.model_manager
    try:
        manager.credentials.remove(provider_id)
    except OSError as exc:
        raise HTTPException(
            503,
            detail={"code": "credential_storage_error", "message": "Unable to persist provider credentials on the server."},
        ) from exc
    return {"provider_id": provider_id, "configured": manager.credentials.configured(provider_id)}


@router.put("/agents/{agent_id}/model", tags=["models"])
def assign_model(agent_id: str, body: ModelAssignment, request: Request):
    manager = request.app.state.registry.dependencies.model_manager
    try:
        manager.assign(agent_id, body.provider, body.model_id, allow_internal_offline=False)
    except ValueError as exc:
        raise HTTPException(422, detail={"code": "invalid_model_assignment", "message": str(exc)}) from exc
    provider, model_id = manager.assignment(agent_id)
    return {"agent_id": agent_id, "provider": provider, "model_id": model_id, "capability": manager.capability(agent_id)}


@router.post("/agents/{agent_id}/model/probe", tags=["models"])
async def probe_model(agent_id: str, request: Request):
    manager = request.app.state.registry.dependencies.model_manager
    if agent_id not in request.app.state.registry.list():
        raise HTTPException(404, detail={"code": "agent_not_found", "message": "Unknown agent."})
    try:
        capability = await manager.probe_tool_capability(agent_id)
    except RuntimeError as exc:
        raise HTTPException(409, detail={"code": "model_probe_failed", "message": str(exc)}) from exc
    return {"agent_id": agent_id, "capability": capability}

