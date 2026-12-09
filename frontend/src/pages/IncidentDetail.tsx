import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Icon } from "../components/icons";
import { CollapsibleMarkdown } from "../components/markdown";
import {
  BulletList,
  FindingsList,
  InvestigationProgress,
  SafetyBadges,
  SpecialistResult,
  useInvestigation,
} from "../components/investigation";
import {
  AssessmentBadge,
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  KeyValue,
  LoadingRows,
  Mono,
  Panel,
  ReviewBadge,
  RunStatusBadge,
  SectionLabel,
  Select,
  SeverityBadge,
  Table,
  Tabs,
  tdClass,
} from "../components/ui";
import { api, ApiError, post } from "../lib/api";
import { useApp } from "../lib/appContext";
import { downloadJson, formatDateTime, humanize } from "../lib/format";
import { buildReportSummary } from "../lib/reportPresentation";
import type { CaseReport, CaseRow, LifecycleStatus, ReviewDecision } from "../lib/types";

const LIFECYCLE_NEXT: Record<LifecycleStatus, LifecycleStatus[]> = {
  new: ["triage", "investigating"],
  triage: ["investigating", "awaiting_review", "resolved"],
  investigating: ["awaiting_review", "resolved"],
  awaiting_review: ["investigating", "resolved"],
  resolved: ["closed", "investigating"],
  closed: ["investigating"],
};

function LifecyclePanel({ caseRow, onDone }: { caseRow: CaseRow; onDone: () => void }) {
  const { notify, reloadStats } = useApp();
  const current = caseRow.lifecycle_status || "new";
  const options = [current, ...LIFECYCLE_NEXT[current]];
  const [status, setStatus] = useState<LifecycleStatus>(current);
  const [assignedTo, setAssignedTo] = useState(caseRow.assigned_to ?? "");
  type Disposition = NonNullable<CaseRow["disposition"]>;
  const [disposition, setDisposition] = useState<Disposition>(caseRow.disposition ?? "inconclusive");
  const [summary, setSummary] = useState(caseRow.resolution_summary ?? "");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setStatus(caseRow.lifecycle_status || "new");
    setAssignedTo(caseRow.assigned_to ?? "");
    setDisposition(caseRow.disposition ?? "inconclusive");
    setSummary(caseRow.resolution_summary ?? "");
  }, [caseRow.case_id, caseRow.lifecycle_status, caseRow.assigned_to, caseRow.disposition, caseRow.resolution_summary]);

  const save = async () => {
    setBusy(true);
    try {
      await api(`/ai/investigations/${caseRow.case_id}/lifecycle`, { method: "PUT", body: JSON.stringify({ status, assigned_to: assignedTo, disposition: status === "resolved" ? disposition : undefined, resolution_summary: status === "resolved" ? summary : undefined }) });
      notify({ tone: "ok", title: "Case updated", body: `Case is now ${humanize(status)}. The original Wazuh alert remains available under its retention policy.` });
      reloadStats();
      onDone();
    } catch (error) {
      const err = error as ApiError;
      notify({ tone: "fail", title: "Case was not updated", body: `${err.message} (${err.code})` });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel title="Case handling" aside={<Badge tone={current === "resolved" || current === "closed" ? "ok" : current === "awaiting_review" ? "warn" : "info"}>{humanize(current)}</Badge>}>
      <p className="m-0 text-[13px] text-muted">This workflow status belongs to Vigilance. Resolving a case does not delete or edit the source Wazuh alert.</p>
      <Select label="Move case to" value={status} onChange={setStatus} options={options.map((value) => ({ value, label: humanize(value) }))} />
      <label className="flex flex-col gap-1 text-xs text-muted">Assigned analyst<input value={assignedTo} onChange={(event) => setAssignedTo(event.target.value)} maxLength={100} className="min-h-10 rounded-lg border border-line bg-bg px-3 text-[13px] text-fg" placeholder="Name or team" /></label>
      {status === "resolved" && <>
        <Select label="Disposition" value={disposition} onChange={setDisposition} options={(["true_positive", "false_positive", "benign_expected", "duplicate", "inconclusive"] as Disposition[]).map((value) => ({ value, label: humanize(value) }))} />
        <label className="flex flex-col gap-1 text-xs text-muted">Resolution summary<textarea value={summary} onChange={(event) => setSummary(event.target.value)} maxLength={2000} rows={4} className="rounded-lg border border-line bg-bg px-3 py-2 text-[13px] text-fg" placeholder="What happened, what was checked, and why the case can be resolved" /></label>
      </>}
      <Button
        size="sm"
        variant="primary"
        loading={busy}
        disabled={
          busy ||
          (status === current &&
            assignedTo.trim() === (caseRow.assigned_to ?? "") &&
            (status !== "resolved" ||
              (disposition === (caseRow.disposition ?? "inconclusive") &&
                summary.trim() === (caseRow.resolution_summary ?? "")))) ||
          (status === "resolved" && summary.trim().length === 0)
        }
        onClick={save}
      >
        Save case status
      </Button>
      {caseRow.resolution_summary && <p className="m-0 rounded-lg border border-line bg-bg/40 p-3 text-[13px]"><span className="font-medium">Resolution:</span> {caseRow.resolution_summary}</p>}
    </Panel>
  );
}

function ReviewPanel({ caseRow, onDone }: { caseRow: CaseRow; onDone: () => void }) {
  const { notify, reloadStats } = useApp();
  const [note, setNote] = useState(caseRow.review_note ?? "");
  const [busy, setBusy] = useState<ReviewDecision | null>(null);

  useEffect(() => {
    setNote(caseRow.review_note ?? "");
  }, [caseRow.case_id, caseRow.review_note]);

  const submit = async (decision: ReviewDecision) => {
    setBusy(decision);
    try {
      await post(`/ai/investigations/${caseRow.case_id}/review`, { decision, note });
      notify({ tone: "ok", title: "Review recorded", body: `${humanize(decision)} · written to the audit log. No action was executed.` });
      reloadStats();
      onDone();
    } catch (e) {
      const err = e as ApiError;
      notify({ tone: "fail", title: "Review not saved", body: `${err.message} (${err.code})` });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Panel title="Analyst review" aside={<ReviewBadge value={caseRow.review_decision} />}>
      <p className="m-0 text-[13px] text-muted">Record your decision on the AI findings. This is logged for audit and does not trigger any response.</p>
      {caseRow.reviewed_at && <span className="text-xs text-subtle">Last reviewed {formatDateTime(caseRow.reviewed_at)}</span>}
      <label className="flex flex-col gap-1 text-xs text-muted">
        Note (optional)
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={1000}
          rows={3}
          className="rounded-lg border border-line bg-bg px-3 py-2 text-[13px] text-fg placeholder:text-subtle"
          placeholder="Why you agree or disagree with the findings"
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="primary" loading={busy === "findings_accepted"} disabled={!!busy} onClick={() => submit("findings_accepted")} icon={<Icon.Check size={14} />}>
          Accept findings
        </Button>
        <Button size="sm" loading={busy === "findings_rejected"} disabled={!!busy} onClick={() => submit("findings_rejected")}>
          Reject findings
        </Button>
        <Button size="sm" variant="danger" loading={busy === "escalated"} disabled={!!busy} onClick={() => submit("escalated")}>
          Escalate
        </Button>
      </div>
    </Panel>
  );
}

function Evidence({ report }: { report: CaseReport }) {
  const refs = report.specialist_results.flatMap((r) => r.evidence_refs.map((e) => ({ ...e, agent: r.agent_id })));
  return (
    <Panel title="Evidence & timeline" description="Event references returned by the agents' read-only tools. Order is only shown when the source event carried a timestamp.">
      {report.timeline.length > 0 ? (
        <ol className="m-0 flex list-none flex-col border-l border-line p-0 pl-4">
          {report.timeline.map((t, i) => (
            <li key={i} className="relative pb-3.5 last:pb-0">
              <span className="absolute -left-[21px] top-1.5 size-2.5 rounded-full border-2 border-surface bg-accent" aria-hidden="true" />
              <div className="flex flex-wrap items-center gap-2 text-[13px]">
                <Mono className="text-muted">{t.observed_at ? formatDateTime(t.observed_at) : "No timestamp"}</Mono>
                <Badge>{t.source_type}</Badge>
                <Mono>{t.native_event_id}</Mono>
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <EmptyState title="No timeline events">The tools returned no timestamped events. This is an evidence gap, not proof that nothing happened.</EmptyState>
      )}
      {refs.length > 0 && (
        <div className="flex flex-col gap-2 pt-2">
          <SectionLabel>Evidence references</SectionLabel>
          <Table head={["Evidence ID", "Native event", "Source", "Agent"]} minWidth="min-w-120">
            {refs.map((e) => (
              <tr key={`${e.agent}-${e.evidence_id}`} id={e.evidence_id}>
                <td className={tdClass}>
                  <Mono className="text-accent">{e.evidence_id}</Mono>
                </td>
                <td className={tdClass}>
                  <Mono>{e.native_event_id}</Mono>
                </td>
                <td className={tdClass}>{e.source_type}</td>
                <td className={tdClass}>{humanize(e.agent)}</td>
              </tr>
            ))}
          </Table>
        </div>
      )}
    </Panel>
  );
}

export default function IncidentDetail() {
  const { caseId = "" } = useParams();
  const navigate = useNavigate();
  const { notify, reloadStats } = useApp();
  const valid = /^case-[0-9a-f]{12}$/.test(caseId);
  const { status, report, caseRow, finished, reportMissing, refresh, refreshing } = useInvestigation(valid ? caseId : null);
  const [specTab, setSpecTab] = useState<string>("");
  const [evidenceOpen, setEvidenceOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const r = report.data;
  const s = status.data;

  useEffect(() => {
    setSpecTab("");
    setConfirmDelete(false);
    if (!window.location.hash) setEvidenceOpen(false);
  }, [caseId]);

  useEffect(() => {
    const syncHash = () => {
      const id = window.location.hash.replace(/^#/, "");
      if (!id) return;
      setEvidenceOpen(true);
      window.setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "center" }), 60);
    };
    syncHash();
    window.addEventListener("hashchange", syncHash);
    return () => window.removeEventListener("hashchange", syncHash);
  }, [r?.case_id]);

  if (!valid)
    return (
      <EmptyState title="Invalid case ID" action={<Link to="/incidents" className="text-accent">Back to incidents</Link>}>
        Case IDs look like <Mono>case-0123456789ab</Mono>.
      </EmptyState>
    );

  const specialists = r?.specialist_results ?? [];
  const activeSpec = specialists.some((sp) => sp.agent_id === specTab) ? specTab : specialists[0]?.agent_id || "";
  const summaryView = r ? buildReportSummary(r, caseRow) : null;
  const models = Array.from(new Set((s?.agent_runs ?? []).map((a) => `${a.model_provider} · ${a.model_id}`)));

  const remove = async () => {
    setDeleting(true);
    try {
      await api(`/ai/investigations/${caseId}`, { method: "DELETE" });
      notify({ tone: "ok", title: "Incident deleted", body: "The case, report, evidence, agent runs and linked response requests were removed from PostgreSQL." });
      reloadStats();
      navigate("/incidents", { replace: true });
    } catch (error) {
      const err = error as ApiError;
      notify({ tone: "fail", title: "Incident was not deleted", body: `${err.message} (${err.code})` });
      setDeleting(false);
      setConfirmDelete(false);
    }
  };

  return (
    <>
      <section className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-2">
          <Link to="/incidents" className="text-xs text-muted no-underline hover:text-fg">
            ← Incidents
          </Link>
          <h1 className="m-0 flex flex-wrap items-center gap-3 text-[26px] font-bold">
            <Mono className="text-[24px] font-semibold">{caseId}</Mono>
            <RunStatusBadge status={r?.status ?? s?.job?.status ?? s?.status} />
            {r && <AssessmentBadge value={r.security_assessment} />}
          </h1>
          <p className="m-0 text-muted">{caseRow?.alert_summary ?? "Investigation case"}</p>
          <div className="flex flex-wrap gap-2">
            <SafetyBadges report={r} />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={refresh} loading={refreshing && status.settled} icon={<Icon.Refresh size={15} />}>
            Refresh
          </Button>
          <Button disabled={!r} onClick={() => r && downloadJson(`${caseId}-report.json`, r)} icon={<Icon.Download size={15} />}>
            Export JSON
          </Button>
          <Button variant="ghost" className="text-muted hover:bg-fail-bg/60 hover:text-fail" onClick={() => setConfirmDelete(true)} icon={<Icon.Trash size={15} />} disabled={deleting}>
            Delete
          </Button>
        </div>
      </section>

      <ConfirmDialog open={confirmDelete} title="Delete this incident?" busy={deleting} onCancel={() => setConfirmDelete(false)} onConfirm={remove}>
        This permanently deletes <Mono>{caseId}</Mono>, its report, evidence, agent runs and linked response requests. Queued or running investigations must finish before deletion. The source Wazuh alert is not changed.
      </ConfirmDialog>

      {status.error && <ErrorState error={status.error} onRetry={status.reload} title={status.error.code === "CASE_NOT_FOUND" ? "Case not found" : "AI service unavailable"} />}

      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(280px,1.1fr)_minmax(0,2fr)_minmax(300px,1.3fr)]">
        {/* Left: case summary */}
        <div className="flex min-w-0 flex-col gap-5">
          <Panel title="Case summary">
            {!status.settled ? (
              <LoadingRows rows={5} />
            ) : (
              <KeyValue
                items={[
                  ["Alert", caseRow?.alert_id ? <Link to={`/alerts?alert=${encodeURIComponent(caseRow.alert_id)}`} className="text-accent no-underline hover:underline"><Mono>{caseRow.alert_id}</Mono></Link> : "—"],
                  ["Alert severity", caseRow?.alert_level !== null && caseRow?.alert_level !== undefined ? <SeverityBadge level={caseRow.alert_level} /> : "—"],
                  ["Origin", humanize(caseRow?.origin)],
                  ["Opened", formatDateTime(s?.created_at ?? caseRow?.created_at)],
                  ["Last update", formatDateTime(s?.updated_at)],
                  ["Job", s?.job ? <span><Mono>{s.job.job_id}</Mono> · {humanize(s.job.status)} · attempt {s.job.attempts}</span> : "—"],
                  ["Model(s)", models.length ? models.map((m) => <Mono key={m} className="block">{m}</Mono>) : "—"],
                ]}
              />
            )}
          </Panel>
          <Panel title="Agent activity" aside={finished ? <span>Finished</span> : <span>Polling every 3 s</span>}>
            <InvestigationProgress status={s} reportReady={!!s?.report_ready} />
          </Panel>
          {caseRow && <LifecyclePanel caseRow={caseRow} onDone={status.reload} />}
          {caseRow && r && (caseRow.status === "completed" || caseRow.status === "partial" || r.status === "completed" || r.status === "partial") && (
            <ReviewPanel caseRow={caseRow} onDone={status.reload} />
          )}
        </div>

        {/* Centre: summary, evidence and timeline */}
        <div className="flex min-w-0 flex-col gap-5">
          {status.error && !r ? (
            <Panel title="Report">
              <EmptyState title="Report unavailable">Could not load investigation status from the AI service.</EmptyState>
            </Panel>
          ) : reportMissing ? (
            <ErrorState error={new ApiError("REPORT_UNAVAILABLE", "The investigation ended without a report.", 409)} title="Investigation failed" />
          ) : report.error ? (
            <ErrorState error={report.error} onRetry={report.reload} />
          ) : !r || !summaryView ? (
            <Panel title="Report">
              <EmptyState title="Investigation in progress" icon={<span className="block size-5 animate-spin rounded-full border-2 border-info border-t-transparent" />}>
                The report appears here when the Orchestrator has validated the specialists' results.
              </EmptyState>
            </Panel>
          ) : (
            <>
              <Panel title="What happened?" aside={<Badge tone="info">AI summary · untrusted text</Badge>}>
                <CollapsibleMarkdown text={summaryView.whatHappened} />
              </Panel>

              <Panel title="Why does it matter?" aside={<AssessmentBadge value={r.security_assessment} />}>
                <p className="m-0 text-[13.5px] leading-relaxed text-fg">{summaryView.whyItMatters}</p>
              </Panel>

              <Panel title="Uncertainty & limitations" aside={<Badge tone="warn">Verify before acting</Badge>}>
                <BulletList items={summaryView.uncertaintyAndLimitations} empty="No additional limitations reported." marker="!" />
              </Panel>

              <details
                open={evidenceOpen}
                onToggle={(e) => setEvidenceOpen(e.currentTarget.open)}
                className="rounded-xl border border-line bg-surface p-4"
              >
                <summary className="cursor-pointer select-none text-sm font-semibold text-fg">
                  Technical Details: Evidence &amp; Timeline ({r.timeline.length} timeline events)
                </summary>
                <div className="mt-4">
                  <Evidence report={r} />
                </div>
              </details>

              {specialists.length > 0 && (
                <details className="rounded-xl border border-line bg-surface p-4">
                  <summary className="cursor-pointer select-none text-sm font-semibold text-fg">
                    Technical Details: Specialist Results ({specialists.length})
                  </summary>
                  <div className="mt-4 flex flex-col gap-4">
                    <p className="m-0 text-xs text-muted">Each specialist ran its own bounded, read-only tool loop.</p>
                    <Tabs value={activeSpec} onChange={setSpecTab} tabs={specialists.map((sp) => ({ value: sp.agent_id, label: humanize(sp.agent_id) }))} />
                    {specialists.filter((sp) => sp.agent_id === activeSpec).map((sp) => (
                      <SpecialistResult key={sp.run_id} result={sp} />
                    ))}
                  </div>
                </details>
              )}
            </>
          )}
        </div>

        {/* Right: Evidence found & Recommended next steps */}
        <div className="flex min-w-0 flex-col gap-5">
          <Panel title={<span className="flex items-center gap-2"><Icon.Sparkle size={15} className="text-accent" /> Evidence &amp; next steps</span>} aside={<Badge tone="info">Not verified fact</Badge>}>
            {status.error && !r ? (
              <EmptyState title="Evidence unavailable">Evidence and next steps appear once the case loads.</EmptyState>
            ) : !r || !summaryView ? (
              <LoadingRows rows={4} />
            ) : (
              <div className="flex flex-col gap-5">
                <div
                  className="flex flex-col gap-2"
                  onClick={(e) => {
                    const anchor = (e.target as HTMLElement).closest("a[href^='#']");
                    const id = anchor?.getAttribute("href")?.slice(1);
                    if (id) {
                      setEvidenceOpen(true);
                      window.setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "center" }), 60);
                    }
                  }}
                >
                  <SectionLabel>Evidence found (observed facts)</SectionLabel>
                  <FindingsList facts={summaryView.evidenceFound.facts} />
                </div>
                <div className="flex flex-col gap-2">
                  <SectionLabel>Hypotheses (unverified interpretations)</SectionLabel>
                  <BulletList items={summaryView.evidenceFound.hypotheses.map((h) => `[${humanize(h.agentId)}] ${h.statement} (${humanize(h.status)})`)} empty="No hypotheses reported." />
                </div>
                <div className="flex flex-col gap-2 rounded-lg border border-line bg-bg/40 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <SectionLabel>Recommended next steps</SectionLabel>
                    <Badge tone="warn">Proposed · not approved or executed</Badge>
                  </div>
                  <BulletList items={summaryView.recommendedNextSteps} empty="No next steps proposed." marker="→" />
                  <Link to={`/soar?case_id=${encodeURIComponent(caseId)}`} className="pt-1 text-[13px] font-medium text-accent no-underline hover:underline">
                    Create SOAR approval request →
                  </Link>
                </div>
                <p className="m-0 text-[11.5px] text-subtle">Reference checks do not guarantee free-text accuracy. Review cited evidence and raw logs before any response decision.</p>
              </div>
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}
