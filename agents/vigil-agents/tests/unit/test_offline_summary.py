from __future__ import annotations

from datetime import datetime, timedelta, timezone

from vigil.core.models import AlertEnvelope, CaseContext, EvidenceRecord, NormalizedEventKind, RuntimeResult

PAYLOAD = {"alert": {"attack": "SSH", "ip": "192.0.2.10"}}


def _ctx(agent_id: str) -> CaseContext:
    alert = AlertEnvelope.from_payload(PAYLOAD)
    return CaseContext(case_id="case-222222222222", alert=alert, agent_id=agent_id, run_id="run-222222222222",
                       scope=alert.asset_scope, model_provider="offline", model_id="deterministic-readonly-v1")


def _ev(i: int, kind: NormalizedEventKind, at: datetime, **kw) -> EvidenceRecord:
    return EvidenceRecord(evidence_id=f"ev-{i}", case_id="case-222222222222", native_event_id=f"wz-{i}",
                          source_type="wazuh", connector_mode="wazuh", observed_at=at, host="kali-vm",
                          normalized_event_kind=kind, **kw)


def _report(registry, evidence: list[EvidenceRecord]):
    now = datetime(2026, 12, 9, 14, 0, tzinfo=timezone.utc)
    triage = registry.create("triage").interpret_result(_ctx("triage"), RuntimeResult(evidence=evidence), now)
    orch = registry.create("orchestrator")
    ctx = _ctx("orchestrator")
    store = registry.dependencies.store
    store.ensure_case(ctx.case_id, ctx.alert)
    if evidence:
        store.save_evidence(evidence)
    result = orch.interpret_result(ctx, RuntimeResult(specialist_results=[triage]), now)
    orch.after_persist(result, ctx)
    return store.get_report(ctx.case_id)


def test_offline_summary_describes_evidence(registry):
    t0 = datetime(2026, 12, 9, 14, 2, tzinfo=timezone.utc)
    evidence = [
        _ev(1, NormalizedEventKind.AUTH_FAILED, t0, user="root", source_ip="203.0.113.7", event_count=40),
        _ev(2, NormalizedEventKind.AUTH_FAILED, t0 + timedelta(minutes=5), user="admin", source_ip="203.0.113.7", event_count=8),
        _ev(3, NormalizedEventKind.AUTH_SUCCESS, t0 + timedelta(minutes=9), user="admin", source_ip="203.0.113.7"),
        _ev(4, NormalizedEventKind.COMMAND, t0 + timedelta(minutes=10), user="admin", command="whoami"),
    ]
    text = _report(registry, evidence).executive_summary
    assert "reviewed 4 evidence record(s) covering 50 event(s)" in text
    assert "2026-12-09 14:02 UTC and 2026-12-09 14:12 UTC" in text
    assert "48 failed SSH login(s) for root (40), admin (8) from 203.0.113.7 (48)" in text
    assert "1 successful SSH login(s)" in text
    assert "'whoami'" in text
    assert "Assessment (suspicious): failed logins were followed by at least one successful login" in text
    assert "Open questions:" in text and "Suggested next step:" in text
    assert "no AI model was used" in text
    assert "supported finding(s)" not in text


def test_offline_summary_failed_only_is_inconclusive(registry):
    t0 = datetime(2026, 12, 9, 14, 2, tzinfo=timezone.utc)
    text = _report(registry, [_ev(1, NormalizedEventKind.AUTH_FAILED, t0, user="root", source_ip="203.0.113.7", event_count=12)]).executive_summary
    assert "at 2026-12-09 14:02 UTC" in text
    assert "Assessment (inconclusive): only failed logins appear" in text


def test_offline_summary_no_evidence_is_gap_not_all_clear(registry):
    text = _report(registry, []).executive_summary
    assert "retrieved no matching events" in text
    assert "not an all-clear" in text
