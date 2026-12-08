from __future__ import annotations

import asyncio
from uuid import uuid4

from vigil.agents.registry import build_registry
from vigil.workflows.investigation import build_investigation_workflow


async def _heartbeat(store, job_id: str, worker_id: str, lease_seconds: int, stop: asyncio.Event) -> None:
    interval = max(10, lease_seconds // 3)
    while not stop.is_set():
        try:
            await asyncio.wait_for(stop.wait(), timeout=interval)
        except asyncio.TimeoutError:
            if not store.heartbeat_job(job_id, worker_id, lease_seconds):
                return


async def process_one(registry=None) -> bool:
    registry = registry or build_registry()
    store = registry.dependencies.store
    worker_id = f"worker-{uuid4().hex[:8]}"
    job = store.claim_job(
        worker_id=worker_id,
        lease_seconds=registry.dependencies.settings.worker_lease_seconds,
        max_attempts=registry.dependencies.settings.worker_max_attempts,
    )
    if not job:
        return False
    stop = asyncio.Event()
    heartbeat = asyncio.create_task(_heartbeat(store, job["job_id"], worker_id, registry.dependencies.settings.worker_lease_seconds, stop))
    try:
        state = await build_investigation_workflow(registry).ainvoke({"job": job})
        result = state["result"]
        status = result.run_status.value
        store.update_job(job["job_id"], status, None if status in {"completed", "partial"} else "orchestrator run failed")
        store.set_case_status(job["case_id"], status)
    except Exception as exc:
        status = "queued" if int(job["attempts"]) < registry.dependencies.settings.worker_max_attempts else "failed"
        store.update_job(job["job_id"], status, f"{type(exc).__name__}: {exc}")
        store.set_case_status(job["case_id"], status)
    finally:
        stop.set()
        await heartbeat
    return True


async def run_worker(*, once: bool = False, poll_seconds: float = 1.0) -> None:
    registry = build_registry()
    while True:
        worked = await process_one(registry)
        if once:
            return
        if not worked:
            await asyncio.sleep(poll_seconds)


if __name__ == "__main__":
    asyncio.run(run_worker())

