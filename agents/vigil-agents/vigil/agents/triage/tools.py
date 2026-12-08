from __future__ import annotations

from datetime import datetime, timedelta, timezone

from pydantic import BaseModel, Field, field_validator

from vigil.core.models import CaseContext, EvidenceRecord, NormalizedEventKind
from vigil.core.tool_registry import ToolDefinition
from vigil.integrations import SearchFilters


class EventSearchArgs(BaseModel):
    source_ip: str | None = None
    host: str | None = None
    user: str | None = None
    start: datetime
    end: datetime
    limit: int = Field(default=100, ge=1, le=100)

    @field_validator("source_ip")
    @classmethod
    def ip(cls, value):
        if value:
            from ipaddress import ip_address
            ip_address(value)
        return value


class AgentContextArgs(BaseModel):
    agent_id: str = Field(min_length=1, max_length=50, pattern=r"^[A-Za-z0-9._-]+$")


def _defaults(context: CaseContext) -> dict:
    window = context.scope.time_window
    observed = context.alert.normalized_fields.get("observed_at")
    anchor = datetime.fromisoformat(str(observed).replace("Z", "+00:00")) if observed else datetime.now(timezone.utc)
    return {
        "source_ip": context.scope.source_ips[0] if context.scope.source_ips else None,
        "host": context.scope.hosts[0] if context.scope.hosts else None,
        "user": context.scope.users[0] if context.scope.users else None,
        "start": window.start if window else anchor - timedelta(days=1),
        "end": window.end if window else anchor + timedelta(days=1),
        "limit": 100,
    }


def build_tools(dependencies) -> list[ToolDefinition]:
    def enforce(args: EventSearchArgs, context: CaseContext) -> None:
        if not any((args.source_ip, args.host, args.user)):
            raise PermissionError("triage search requires a scoped IP, host, or user")
        checks = ((args.source_ip, context.scope.source_ips, "source IP"), (args.host, context.scope.hosts, "host"), (args.user, context.scope.users, "user"))
        for value, allowed, label in checks:
            if value and (not allowed or value not in allowed):
                raise PermissionError(f"{label} is outside the authorized case scope")
        allowed_window = context.scope.time_window
        if allowed_window and (args.start < allowed_window.start or args.end > allowed_window.end):
            raise PermissionError("requested time window is outside the authorized case scope")

    async def auth(args: EventSearchArgs, context: CaseContext):
        enforce(args, context)
        return await dependencies.connector.search_authentication_events(context.case_id, SearchFilters(**args.model_dump()))

    async def sessions(args: EventSearchArgs, context: CaseContext):
        enforce(args, context)
        return await dependencies.connector.search_session_events(context.case_id, SearchFilters(**args.model_dump()))

    async def events(args: EventSearchArgs, context: CaseContext):
        enforce(args, context)
        return await dependencies.connector.search_events(context.case_id, SearchFilters(**args.model_dump()))

    async def agent_context(args: AgentContextArgs, context: CaseContext):
        expected = context.alert.normalized_fields.get("agent_id")
        if not expected or str(args.agent_id) != str(expected):
            raise PermissionError("agent ID is outside the submitted alert scope")
        value = await dependencies.connector.get_agent_context(args.agent_id)
        return [EvidenceRecord(
            case_id=context.case_id,
            native_event_id=f"wazuh-agent:{args.agent_id}",
            source_type="wazuh_manager_agent",
            connector_mode=dependencies.connector.mode,
            observed_at=dependencies.clock(),
            agent_id=args.agent_id,
            normalized_event_kind=NormalizedEventKind.UNKNOWN,
            event_count=1,
            raw_fields=value,
            query_scope={"agent_id": args.agent_id},
            provenance={"source": "wazuh-manager-api"},
            simulated=dependencies.connector.mode == "mock",
        )]

    tools = [
        ToolDefinition("search_authentication_events", "Read bounded authentication events", EventSearchArgs, auth, _defaults),
        ToolDefinition("search_session_events", "Read bounded session and command events", EventSearchArgs, sessions, _defaults),
        ToolDefinition("search_events", "Read bounded surrounding security events", EventSearchArgs, events, _defaults),
    ]
    if hasattr(dependencies.connector, "get_agent_context"):
        tools.append(ToolDefinition("get_endpoint_context", "Read Wazuh enrollment and endpoint status for the alert agent", AgentContextArgs, agent_context, lambda c: {"agent_id": c.alert.normalized_fields.get("agent_id")}))
    return tools

