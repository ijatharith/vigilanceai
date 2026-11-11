from __future__ import annotations

import json
from typing import Any, TypedDict

from langgraph.graph import END, START, StateGraph

from vigil.core.models import AgentRequest, AgentResult, AlertEnvelope


class InvestigationState(TypedDict, total=False):
    job: dict[str, Any]
    request: AgentRequest
    result: AgentResult


def build_investigation_workflow(registry):
    """Build the explicit API-worker investigation state machine.

    Agent reasoning remains inside typed agent classes. LangGraph owns the
    durable workflow stages so validation, orchestration and future approval
    gates have one visible control plane.
    """

    async def prepare(state: InvestigationState) -> dict[str, Any]:
        job = state["job"]
        payload = json.loads(job["payload_json"])
        alert = AlertEnvelope.from_payload(payload, source="api-worker")
        return {"request": AgentRequest(alert=alert, case_id=job["case_id"])}

    async def investigate(state: InvestigationState) -> dict[str, Any]:
        result = await registry.create("orchestrator").run(state["request"])
        return {"result": result}

    graph = StateGraph(InvestigationState)
    graph.add_node("prepare", prepare)
    graph.add_node("investigate", investigate)
    graph.add_edge(START, "prepare")
    graph.add_edge("prepare", "investigate")
    graph.add_edge("investigate", END)
    return graph.compile()
