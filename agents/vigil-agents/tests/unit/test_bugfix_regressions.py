from __future__ import annotations

from datetime import datetime, timezone

import pytest

from vigil.agents.malware.tools import should_enrich_hash
from vigil.core.models import (
    AgentResult,
    AgentStatus,
    AlertEnvelope,
    CaseContext,
    EvidenceRecord,
    NormalizedEventKind,
    RuntimeResult,
    SecurityAssessment,
)
from vigil.core.validation import EvidenceValidator


def _ctx(agent_id: str, alert_payload: dict, provider: str = "nvidia", model_id: str = "test-model") -> CaseContext:
    alert = AlertEnvelope.from_payload(alert_payload)
    return CaseContext(
        case_id="case-111111111111",
        alert=alert,
        agent_id=agent_id,
        run_id="run-111111111111",
        scope=alert.asset_scope,
        model_provider=provider,
        model_id=model_id,
    )


def test_cloud_llm_narrative_preserved_and_validated(registry):
    now = datetime.now(timezone.utc)
    ctx = _ctx("triage", {"alert": {"attack": "SSH", "ip": "192.0.2.10"}})
    ev = EvidenceRecord(
        evidence_id="ev-1",
        case_id=ctx.case_id,
        native_event_id="wazuh-1",
        source_type="wazuh",
        connector_mode="wazuh",
        observed_at=now,
        source_ip="192.0.2.10",
        normalized_event_kind=NormalizedEventKind.AUTH_FAILED,
        event_count=5,
    )
    runtime_res = RuntimeResult(evidence=[ev], narrative="Repeated failed SSH logins from 192.0.2.10 warrant analyst review.")
    triage = registry.create("triage")
    res = triage.interpret_result(ctx, runtime_res, now)
    assert res.narrative == runtime_res.narrative
    assert any(f.kind == "model_inference" and runtime_res.narrative in f.statement for f in res.observed_facts)
    # No AUTH_SUCCESS event -> must not falsely claim a successful login happened.
    assert not any("successful login" in gap.lower() for gap in res.evidence_gaps)

    # Orchestrator integrates cloud narrative into CaseReport.executive_summary and sorts timeline.
    orch = registry.create("orchestrator")
    orch_ctx = _ctx("orchestrator", {"alert": {"attack": "SSH", "ip": "192.0.2.10"}})
    registry.dependencies.store.ensure_case(orch_ctx.case_id, orch_ctx.alert)
    registry.dependencies.store.save_evidence([ev])
    orch_res = orch.interpret_result(
        orch_ctx,
        RuntimeResult(specialist_results=[res], narrative="Synthesized LLM conclusion for analyst review."),
        now,
    )
    orch.after_persist(orch_res, orch_ctx)
    report = registry.dependencies.store.get_report(orch_ctx.case_id)
    assert report is not None
    assert report.executive_summary.startswith("Synthesized LLM conclusion for analyst review.")

    # Prohibited overclaim in narrative is still caught by EvidenceValidator.
    bad = res.model_copy(update={"narrative": "Confirmed brute force succeeded on host."})
    assert any("unsupported prohibited claim" in err for err in EvidenceValidator().validate(bad, [ev]))


def test_malware_reads_wazuh_file_hash_and_unwraps_source_for_vt(registry):
    now = datetime.now(timezone.utc)
    sha = "a" * 64
    wrapped_alert = {
        "_id": "wz-1",
        "_source": {
            "id": "wz-1",
            "timestamp": "2026-11-26T10:00:00Z",
            "rule": {"id": "554", "level": 12, "description": "FIM file hash changed", "groups": ["syscheck", "fim"]},
            "agent": {"id": "001", "name": "Bunny"},
            "data": {"sha256": sha},
        },
    }
    ctx = _ctx("malware", wrapped_alert, provider="offline")
    assert should_enrich_hash(ctx, sha) is True

    wazuh_ev = EvidenceRecord(
        evidence_id="ev-wz",
        case_id=ctx.case_id,
        native_event_id="wz-1",
        source_type="wazuh_indexer",
        connector_mode="wazuh",
        observed_at=now,
        host="Bunny",
        file_hash=sha,
        raw_fields={"_index": "wazuh-alerts-4.x", "_source": wrapped_alert["_source"]},
    )
    vt_ev = EvidenceRecord(
        evidence_id="ev-vt",
        case_id=ctx.case_id,
        native_event_id=f"virustotal:{sha}",
        source_type="threat_intel",
        connector_mode="virustotal",
        observed_at=now,
        file_hash=sha,
        raw_fields={"status": "not_found"},
    )
    malware = registry.create("malware")
    res = malware.interpret_result(ctx, RuntimeResult(evidence=[wazuh_ev, vt_ev]), now)
    statements = [f.statement for f in res.observed_facts]
    assert any(sha in s and "Bunny" in s for s in statements)
    assert any("VirusTotal hash reputation lookup status was not_found" in s for s in statements)


def test_specialist_save_does_not_prematurely_complete_case(registry):
    now = datetime.now(timezone.utc)
    store = registry.dependencies.store
    alert = AlertEnvelope.from_payload({"alert": {"attack": "SSH", "ip": "192.0.2.10"}})
    case_id = store.create_case(alert, reuse_alert=False)
    store.set_case_status(case_id, AgentStatus.RUNNING.value)
    store.record_delegation(case_id, "orchestrator", "triage", "triage", "running")

    specialist_result = AgentResult(
        case_id=case_id,
        agent_id="triage",
        run_id="run-spec",
        run_status=AgentStatus.COMPLETED,
        security_assessment=SecurityAssessment.UNKNOWN,
        model_provider="offline",
        model_id="test",
        started_at=now,
        completed_at=now,
    )
    store.save_result(specialist_result)
    assert store.get_case(case_id)["status"] == AgentStatus.RUNNING.value

    orch_result = specialist_result.model_copy(update={"agent_id": "orchestrator", "run_id": "run-orch"})
    store.save_result(orch_result)
    assert store.get_case(case_id)["status"] == AgentStatus.COMPLETED.value


def test_long_model_narrative_is_not_cut_mid_sentence():
    from vigil.agents.base import BaseAgent

    ctx = _ctx("orchestrator", {"alert": {"attack": "SSH", "ip": "192.0.2.10"}})
    # A realistic ~3.5k-char markdown report must survive intact.
    report = "### Assessment\n\n" + ("Single isolated sshd invalid-user event. " * 60) + "\n\n### Analyst Review Recommended\n\n1. Verify the account.\n2. Confirm whether 192.0.2.10 is an expected scanner, then close."
    assert len(report) > 2000
    assert BaseAgent.model_narrative(ctx, RuntimeResult(narrative=report)) == report

    # An oversized narrative is still bounded, cut at a line boundary, and marked as shortened.
    huge = "\n".join(f"Line {i}: " + "x" * 80 for i in range(400))
    out = BaseAgent.model_narrative(ctx, RuntimeResult(narrative=huge))
    assert out is not None and len(out) <= BaseAgent.MAX_NARRATIVE_CHARS + 200
    body, _, note = out.rpartition("\n\n")
    assert "shortened" in note.lower()
    assert body.splitlines()[-1].endswith("x" * 80)  # last kept line is complete
