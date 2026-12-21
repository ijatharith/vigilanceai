"""Read-only Wazuh queries and a restart-safe polling checkpoint."""

import asyncio
import logging
import os
import ssl
from datetime import datetime, timedelta

import httpx
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError

from app.core.config import settings
from app.siege.store import CONTEXT, FIELDS, TRIGGERS, Case, Endpoint, Monitor, attach, evidence_for, ingest, linked_access, normalize, now

log = logging.getLogger(__name__)


def client():
    ca_file = os.getenv("SIEGE_WAZUH_CA")
    trust = ssl.create_default_context(cafile=ca_file) if ca_file else settings.WAZUH_INDEXER_VERIFY_SSL
    if ca_file and os.getenv("SIEGE_LEGACY_WAZUH_CA") == "true":
        # Wazuh's lab CA omits the keyUsage extension. Still verify the
        # explicit trust anchor, certificate chain and endpoint name.
        trust.verify_flags &= ~ssl.VERIFY_X509_STRICT
    return httpx.AsyncClient(
        verify=trust, timeout=8,
        auth=(settings.WAZUH_INDEXER_USERNAME, settings.WAZUH_INDEXER_PASSWORD),
    )


def base():
    return settings.WAZUH_INDEXER_URL.rstrip("/")


def search_body(rules, endpoints, start, end, limit=100):
    return {"size": limit, "_source": FIELDS, "sort": [{"timestamp": "asc"}],
            "query": {"bool": {"filter": [{"terms": {"rule.id": sorted(rules)}},
                                         {"terms": {"agent.id": endpoints}},
                                         {"range": {"timestamp": {"gte": start, "lte": end}}}]}}}


async def poll(sessions):
    with sessions() as db:
        mon = db.get(Monitor, 1)
        start = mon.cursor or (datetime.fromisoformat(now()) - timedelta(minutes=15)).isoformat(timespec="milliseconds")
        epoch = mon.epoch
        ids = list(db.scalars(select(Endpoint.id).where(Endpoint.active, ~Endpoint.synthetic)))
    end = now()
    if ids:
        query_start = (datetime.fromisoformat(start) - timedelta(minutes=2)).isoformat(timespec="milliseconds")
        body = search_body(TRIGGERS, ids, query_start, end)
        async with client() as conn:
            scroll = None
            try:
                response = await conn.post(base() + "/wazuh-alerts-4.x-*/_search", params={"scroll": "1m"}, json=body)
                while True:
                    result = response.raise_for_status().json()
                    scroll = result.get("_scroll_id")
                    if result.get("timed_out") or result.get("_shards", {}).get("failed"):
                        raise ValueError("Incomplete indexer page")
                    hits = result["hits"]["hits"]
                    if hits and not scroll:
                        raise ValueError("Missing indexer cursor")
                    if not hits:
                        break
                    with sessions.begin() as db:
                        mon = db.get(Monitor, 1, with_for_update=True)
                        if mon.epoch != epoch:
                            return
                        for hit in hits:
                            ingest(db, hit)
                    response = await conn.post(base() + "/_search/scroll", json={"scroll": "1m", "scroll_id": scroll})
            finally:
                if scroll:
                    try:
                        await conn.request("DELETE", base() + "/_search/scroll", json={"scroll_id": [scroll]})
                    except httpx.HTTPError:
                        pass
    with sessions.begin() as db:
        mon = db.get(Monitor, 1, with_for_update=True)
        if mon.epoch == epoch:
            mon.checked, mon.status = end, "connected" if ids else "no_endpoints"
            if ids:
                mon.cursor = end


async def watch(sessions):
    while True:
        try:
            await poll(sessions)
        except (httpx.HTTPError, ValueError, KeyError, SQLAlchemyError) as error:
            log.warning("Wazuh poll failed (%s)", type(error).__name__)
            try:
                with sessions.begin() as db:
                    db.get(Monitor, 1, with_for_update=True).status = "unavailable"
            except SQLAlchemyError:
                log.warning("Unable to persist watcher status")
        await asyncio.sleep(5)


async def context_for(case):
    if case.synthetic:
        return [], "fixture"
    if not case.ip or not case.account:
        return [], "identity_missing"
    iso = lambda value, delta: (datetime.fromisoformat(value) + timedelta(minutes=delta)).isoformat(timespec="milliseconds")
    body = search_body(CONTEXT, [case.endpoint], iso(case.first, -15), iso(case.last, 15), 200)
    filters = body["query"]["bool"]["filter"]
    filters.extend([{"term": {"data.srcip": case.ip}}, {"bool": {"should": [
        {"term": {"data.dstuser": case.account}}, {"term": {"data.srcuser": case.account}},
    ], "minimum_should_match": 1}}])
    body["track_total_hits"] = True
    try:
        async with client() as conn:
            response = await conn.post(base() + "/wazuh-alerts-4.x-*/_search", json=body)
        result = response.raise_for_status().json()
        if result.get("timed_out") or result.get("_shards", {}).get("failed"):
            return [], "partial"
        hits = result["hits"]["hits"]
        total = result["hits"].get("total", {})
        total = total if isinstance(total, int) else total.get("value", len(hits))
        events = [e for hit in hits if (e := normalize(hit)) and e["kind"] in ("failure", "success")
                  and (e["endpoint"], e["ip"], e["account"]) == (case.endpoint, case.ip, case.account)]
        return events, "partial" if total > len(hits) else "indexed_window"
    except (httpx.HTTPError, ValueError, KeyError):
        return [], "unavailable"


async def refresh(sessions, case_id, version):
    with sessions() as db:
        case = db.get(Case, case_id)
        events, coverage = await context_for(case)
    with sessions.begin() as db:
        case = db.get(Case, case_id, with_for_update=True, populate_existing=True)
        if case.version != version:
            return False
        added = sum(attach(db, case, event) for event in events)
        if added or coverage != case.coverage:
            case.version += 1
            case.evidence_version += 1
            case.coverage = coverage
            case.linked_success = linked_access(evidence_for(db, case_id))
        return True
