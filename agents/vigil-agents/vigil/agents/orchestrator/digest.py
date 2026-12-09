"""Deterministic executive summary used when no model narrative is available.

Every sentence is derived from stored evidence records or from the specialists'
structured output, so the summary stays truthful in offline mode.
"""
from __future__ import annotations

from collections import Counter
from datetime import datetime, timezone

from vigil.core.models import AgentResult, EvidenceRecord, NormalizedEventKind, SecurityAssessment

_KIND_LABELS = {
    NormalizedEventKind.AUTH_FAILED: "failed SSH login(s)",
    NormalizedEventKind.AUTH_SUCCESS: "successful SSH login(s)",
    NormalizedEventKind.SESSION_START: "session start(s)",
    NormalizedEventKind.COMMAND: "command execution(s)",
    NormalizedEventKind.FILE_EVENT: "file event(s)",
    NormalizedEventKind.PROCESS_EVENT: "process event(s)",
    NormalizedEventKind.NETWORK_EVENT: "network event(s)",
    NormalizedEventKind.MALWARE_ALERT: "malware alert(s)",
    NormalizedEventKind.UNKNOWN: "event(s) with an unrecognised Wazuh layout",
}


def _count(record: EvidenceRecord) -> int:
    return record.event_count or 1


def _top(counter: Counter[str], limit: int = 3) -> str:
    items = counter.most_common(limit)
    text = ", ".join(f"{value} ({count})" for value, count in items)
    rest = len(counter) - len(items)
    return f"{text} and {rest} more" if rest > 0 else text


def _fmt_time(value: datetime) -> str:
    if value.tzinfo is not None:
        value = value.astimezone(timezone.utc)
    return value.strftime("%Y-%m-%d %H:%M UTC")


def _clip(text: str, limit: int = 60) -> str:
    text = " ".join(text.split())
    return text if len(text) <= limit else text[: limit - 1] + "…"


def build_offline_summary(result: AgentResult, records: list[EvidenceRecord], *, model_used: bool) -> str:
    names = ", ".join(r.agent_id.title() for r in result.specialist_results) or "No specialist"
    lines: list[str] = []

    if not records:
        lines.append(f"{names} ran a read-only investigation but retrieved no matching events.")
        lines.append("")
        lines.append("Assessment: no events were found for the alert's scope. This is an evidence gap, not an all-clear.")
    else:
        total = sum(_count(r) for r in records)
        header = f"{names} reviewed {len(records)} evidence record(s) covering {total} event(s)"
        times = sorted(r.observed_at for r in records if r.observed_at)
        if times:
            header += f" between {_fmt_time(times[0])} and {_fmt_time(times[-1])}" if times[0] != times[-1] else f" at {_fmt_time(times[0])}"
        hosts = Counter(r.host or f"agent {r.agent_id}" for r in records if r.host or r.agent_id)
        if hosts:
            header += f" on {_top(hosts, 2)}"
        lines.append(header + ".")

        by_kind: dict[NormalizedEventKind, list[EvidenceRecord]] = {}
        for record in records:
            by_kind.setdefault(record.normalized_event_kind, []).append(record)

        lines.append("")
        lines.append("What was seen:")
        for kind, label in _KIND_LABELS.items():
            group = by_kind.get(kind)
            if not group:
                continue
            line = f"• {sum(_count(r) for r in group)} {label}"
            users = Counter()
            sources = Counter()
            for r in group:
                if r.user:
                    users[r.user] += _count(r)
                if r.source_ip:
                    sources[r.source_ip] += _count(r)
            if kind == NormalizedEventKind.COMMAND:
                commands = Counter(_clip(r.command) for r in group if r.command)
                if commands:
                    line += ": " + ", ".join(repr(c) for c, _ in commands.most_common(5))
                    if len(commands) > 5:
                        line += f" and {len(commands) - 5} more"
            else:
                if users:
                    line += f" for {_top(users)}"
                if sources:
                    line += f" from {_top(sources)}"
            lines.append(line + ".")

        failed = sum(_count(r) for r in by_kind.get(NormalizedEventKind.AUTH_FAILED, []))
        succeeded = sum(_count(r) for r in by_kind.get(NormalizedEventKind.AUTH_SUCCESS, []))
        lines.append("")
        if failed and succeeded:
            reason = ("failed logins were followed by at least one successful login, which needs analyst attention. "
                      "The data does not show whether that login was authorised, so compromise is not established.")
        elif failed:
            reason = ("only failed logins appear in the retrieved data, with no successful login recorded. "
                      "That alone does not support calling this suspicious or benign, so the result is inconclusive.")
        elif result.security_assessment == SecurityAssessment.SUSPICIOUS:
            reason = "at least one specialist flagged activity that needs analyst attention. It does not by itself prove compromise."
        else:
            reason = "the retrieved events do not match a pattern the specialists can classify, so no reliable conclusion is possible yet."
        lines.append(f"Assessment ({result.security_assessment.value}): {reason}")

    if result.evidence_gaps:
        lines.append("")
        lines.append("Open questions:")
        lines.extend(f"• {gap}" for gap in dict.fromkeys(result.evidence_gaps))
    if result.recommendations:
        lines.append("")
        lines.append(f"Suggested next step: {result.recommendations[0]}")

    lines.append("")
    if model_used:
        lines.append("Built directly from the evidence because the model's narrative was unavailable or failed validation.")
    else:
        lines.append("Offline mode: built directly from the evidence; no AI model was used.")
    return "\n".join(lines)
