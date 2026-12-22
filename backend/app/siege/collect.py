"""Read-only Wazuh queries and a restart-safe polling checkpoint."""

import asyncio
import logging
import os
import ssl
import time
from datetime import datetime, timedelta

import httpx
from sqlalchemy import and_, or_, select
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


async def poll(sessions, coordinator=None):
    with sessions() as db:
        mon = db.get(Monitor, 1)
        start = mon.cursor or (datetime.fromisoformat(now()) - timedelta(minutes=15)).isoformat(timespec="milliseconds")
        epoch = mon.epoch
        ids = list(db.scalars(select(Endpoint.id).where(Endpoint.active, ~Endpoint.synthetic)))
    end = now()
    touched = set()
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
                            case = ingest(db, hit)
                            if case is not None:
                                touched.add(case.id)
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
    if coordinator is not None:
        for case_id in touched:
            coordinator.schedule(case_id, reset_backoff=True)
        now_dt = datetime.fromisoformat(now())
        window_cutoff = (now_dt - timedelta(minutes=15)).isoformat(timespec="milliseconds")
        recheck_cutoff = (now_dt - timedelta(seconds=5)).isoformat(timespec="milliseconds")
        with sessions() as db:
            candidates = list(db.scalars(select(Case.id).where(
                ~Case.synthetic,
                Case.status.not_in(("Approved", "Resolved")),
                or_(
                    Case.coverage == "not_checked",
                    and_(
                        Case.last >= window_cutoff,
                        Case.ip.is_not(None),
                        Case.account.is_not(None),
                        or_(Case.context_attempted.is_(None), Case.context_attempted <= recheck_cutoff),
                    ),
                ),
            ).order_by(Case.last.desc(), Case.id).limit(20)))
        for case_id in candidates:
            if case_id not in touched:
                coordinator.schedule(case_id, reset_backoff=False)


async def watch(sessions, coordinator=None):
    while True:
        try:
            await poll(sessions, coordinator=coordinator)
        except (httpx.HTTPError, ValueError, KeyError, SQLAlchemyError) as error:
            log.warning("Wazuh poll failed (%s)", type(error).__name__)
            try:
                with sessions.begin() as db:
                    db.get(Monitor, 1, with_for_update=True).status = "unavailable"
            except SQLAlchemyError:
                log.warning("Unable to persist watcher status")
        await asyncio.sleep(5)


def context_query(case, moment):
    """Logins from the case's IP and account. While the case is open the window runs up to now, so the
    analyst can see whether the attempts are still happening; newest first, so the latest are never cut off."""
    iso = lambda value, delta: (datetime.fromisoformat(value) + timedelta(minutes=delta)).isoformat(timespec="milliseconds")
    end = iso(case.last, 15)
    if case.status not in ("Approved", "Resolved") and datetime.fromisoformat(moment) > datetime.fromisoformat(end):
        end = moment
    body = search_body(CONTEXT, [case.endpoint], iso(case.first, -15), end, 200)
    body["sort"] = [{"timestamp": "desc"}]
    filters = body["query"]["bool"]["filter"]
    filters.extend([{"term": {"data.srcip": case.ip}}, {"bool": {"should": [
        {"term": {"data.dstuser": case.account}}, {"term": {"data.srcuser": case.account}},
    ], "minimum_should_match": 1}}])
    body["track_total_hits"] = True
    return body


async def context_for(case):
    if case.synthetic:
        return [], "fixture"
    if not case.ip or not case.account:
        return [], "identity_missing"
    body = context_query(case, now())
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


async def _refresh_outcome(sessions, case_id, version, background=False):
    with sessions() as db:
        case = db.get(Case, case_id)
        if case is None:
            return "stale"
        if background and (case.synthetic or case.status in ("Approved", "Resolved")):
            return "skipped"
        attempt_at = now()
        events, coverage = await context_for(case)
    with sessions.begin() as db:
        case = db.get(Case, case_id, with_for_update=True, populate_existing=True)
        if case is None:
            return "stale"
        if background and case.status in ("Approved", "Resolved"):
            return "skipped"
        if case.version != version:
            return "stale"
        case.context_attempted = attempt_at
        if coverage in ("indexed_window", "partial", "fixture"):
            case.context_checked = attempt_at
        if coverage == "unavailable":
            if case.coverage == "not_checked":
                case.coverage = "unavailable"
            return "unavailable"
        added = sum(attach(db, case, event) for event in events)
        new_linked = linked_access(evidence_for(db, case_id))
        if added or new_linked != case.linked_success or coverage != case.coverage:
            case.version += 1
            case.evidence_version += 1
            case.coverage = coverage
            case.linked_success = new_linked
        return "ok"


async def refresh(sessions, case_id, version, background=False):
    return (await _refresh_outcome(sessions, case_id, version, background=background)) != "stale"


class ContextCoordinator:
    """Coalesced, bounded, offline-only background context refresh scheduler."""

    def __init__(self, sessions, max_concurrent=2, cooldown_s=15.0, max_retries=3):
        self.sessions = sessions
        self.max_concurrent = max_concurrent
        self.cooldown_s = cooldown_s
        self.max_retries = max_retries
        self._sem = asyncio.Semaphore(max_concurrent)
        self._pending = set()
        self._tasks = set()
        self._state = {}

    def is_pending(self, case_id):
        return case_id in self._pending

    def schedule(self, case_id, reset_backoff=False):
        if case_id in self._pending:
            return False
        info = self._state.get(case_id)
        if reset_backoff:
            self._state[case_id] = {"failures": 0, "next_at": 0.0}
        elif info:
            if info["failures"] >= self.max_retries:
                return False
            if time.monotonic() < info["next_at"]:
                return False
        self._pending.add(case_id)
        task = asyncio.create_task(self._run(case_id))
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)
        return True

    async def _run(self, case_id):
        try:
            async with self._sem:
                with self.sessions() as db:
                    case = db.get(Case, case_id)
                    if not case or case.synthetic or case.status in ("Approved", "Resolved"):
                        return
                    version = case.version
                outcome = await _refresh_outcome(self.sessions, case_id, version, background=True)
                if outcome in ("unavailable", "stale"):
                    prev = self._state.get(case_id, {"failures": 0})
                    failures = prev["failures"] + 1
                    delay = min(120.0, self.cooldown_s * (2 ** min(failures, 3)))
                    self._state[case_id] = {"failures": failures, "next_at": time.monotonic() + delay}
                else:
                    self._state.pop(case_id, None)
        except (httpx.HTTPError, ValueError, KeyError, SQLAlchemyError) as error:
            log.warning("Background context refresh failed (%s)", type(error).__name__)
            prev = self._state.get(case_id, {"failures": 0})
            failures = prev["failures"] + 1
            delay = min(120.0, self.cooldown_s * (2 ** min(failures, 3)))
            self._state[case_id] = {"failures": failures, "next_at": time.monotonic() + delay}
        finally:
            self._pending.discard(case_id)

    async def wait_idle(self):
        while self._tasks:
            pending = list(self._tasks)
            await asyncio.gather(*pending, return_exceptions=True)

    async def shutdown(self):
        pending = list(self._tasks)
        for task in pending:
            task.cancel()
        await asyncio.gather(*pending, return_exceptions=True)
        self._pending.clear()
