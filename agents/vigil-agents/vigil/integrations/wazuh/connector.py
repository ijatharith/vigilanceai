from __future__ import annotations

from vigil.core.models import EvidenceRecord, NormalizedEventKind
from vigil.integrations import SearchFilters
from vigil.integrations.wazuh.indexer import WazuhIndexerClient
from vigil.integrations.wazuh.manager import WazuhManagerClient
from vigil.integrations.wazuh.normalizer import normalize_hit


class WazuhTelemetryConnector:
    mode = "wazuh"

    def __init__(self, indexer: WazuhIndexerClient, manager: WazuhManagerClient | None = None) -> None:
        self.indexer = indexer
        self.manager = manager

    async def _search(self, case_id: str, filters: SearchFilters, kind: str) -> list[EvidenceRecord]:
        hits = await self.indexer.search(filters, kind)
        scope = filters.model_dump(mode="json")
        return [normalize_hit(case_id, hit, scope) for hit in hits]

    async def search_authentication_events(self, case_id: str, filters: SearchFilters) -> list[EvidenceRecord]:
        return await self._search(case_id, filters, "authentication")

    async def search_session_events(self, case_id: str, filters: SearchFilters) -> list[EvidenceRecord]:
        return await self._search(case_id, filters, "session")

    async def search_events(self, case_id: str, filters: SearchFilters) -> list[EvidenceRecord]:
        return await self._search(case_id, filters, "generic")

    async def search_by_indicator(self, case_id: str, filters: SearchFilters) -> list[EvidenceRecord]:
        return await self._search(case_id, filters, "indicator")

    async def get_agent_context(self, agent_id: str) -> dict:
        if not self.manager:
            return {"agent_id": agent_id, "status": "manager_not_configured"}
        return await self.manager.get_agent(agent_id)

    async def search_state(self, case_id: str, state: str, *, agent_id: str | None = None, host: str | None = None, limit: int = 50) -> list[EvidenceRecord]:
        hits = await self.indexer.search_state(state, agent_id=agent_id, host=host, limit=limit)
        records: list[EvidenceRecord] = []
        for hit in hits:
            source = hit.get("_source") if isinstance(hit.get("_source"), dict) else {}
            agent = source.get("agent") if isinstance(source.get("agent"), dict) else {}
            records.append(EvidenceRecord(
                case_id=case_id,
                native_event_id=str(hit.get("_id") or f"{state}:{len(records)}"),
                source_type=f"wazuh_{state}_state",
                connector_mode=self.mode,
                index_name=str(hit.get("_index") or "") or None,
                host=str(agent.get("name")) if agent.get("name") else host,
                agent_id=str(agent.get("id")) if agent.get("id") else agent_id,
                normalized_event_kind=NormalizedEventKind.UNKNOWN,
                event_count=1,
                raw_fields=source,
                query_scope={"state": state, "agent_id": agent_id, "host": host, "limit": limit},
                provenance={"source": "wazuh-indexer-state"},
            ))
        return records

