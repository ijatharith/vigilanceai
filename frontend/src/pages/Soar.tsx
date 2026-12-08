import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Icon } from "../components/icons";
import { CaseLink } from "../components/investigation";
import { AssessmentBadge, Badge, Button, ConfirmDialog, EmptyState, ErrorState, LoadingRows, Mono, Notice, PageHeader, Panel, ReviewBadge, Select, SourceTag, TextInput } from "../components/ui";
import { api, ApiError, post } from "../lib/api";
import { useApp } from "../lib/appContext";
import { formatDateTime, formatRelative, humanize } from "../lib/format";
import type { CaseRow, Recommendation, ResponseRequest } from "../lib/types";
import { useApi } from "../lib/useApi";

type Action = ResponseRequest["action_type"];
const ACTIONS: { value: Action; label: string; target: string }[] = [
  { value: "document_finding", label: "Document finding", target: "Case or note reference" },
  { value: "isolate_endpoint", label: "Isolate endpoint", target: "Wazuh agent ID" },
  { value: "block_ip", label: "Block IP address", target: "IPv4 or IPv6 address" },
  { value: "disable_user", label: "Disable user", target: "User name" },
  { value: "collect_forensics", label: "Collect forensic data", target: "Wazuh agent ID" },
];

export default function Soar() {
  const [params] = useSearchParams();
  const { notify } = useApp();
  const recs = useApi<Recommendation[]>("/ai/recommendations?limit=30");
  const cases = useApi<CaseRow[]>("/ai/investigations?limit=50");
  const requests = useApi<ResponseRequest[]>("/soar/requests?limit=100", { interval: 15_000 });
  const [caseId, setCaseId] = useState(params.get("case_id") ?? "");
  const [action, setAction] = useState<Action>("document_finding");
  const [target, setTarget] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ResponseRequest | null>(null);

  useEffect(() => {
    const pre = params.get("case_id");
    if (pre) setCaseId(pre);
  }, [params]);

  const dryRunDefault = requests.meta.dry_run_default !== false;
  const caseValid = /^case-[0-9a-f]{12}$/.test(caseId);
  const canCreate = !busy && caseValid && target.trim().length > 0 && reason.trim().length >= 10;
  const refreshAll = () => { requests.reload(); recs.reload(); cases.reload(); };

  const pending = (requests.data ?? []).filter((item) => item.status === "pending_approval");
  const history = (requests.data ?? []).filter((item) => item.status !== "pending_approval");
  const grouped = useMemo(() => {
    const result = new Map<string, Recommendation[]>();
    for (const item of recs.data ?? []) result.set(item.case_id, [...(result.get(item.case_id) ?? []), item]);
    return [...result.entries()];
  }, [recs.data]);

  const create = async () => {
    setBusy("create");
    try {
      await post("/soar/requests", { case_id: caseId, action_type: action, target, reason });
      notify({ tone: "ok", title: "Approval requested", body: "The action is waiting for a human decision. Nothing has run." });
      setTarget("");
      setReason("");
      requests.reload();
    } catch (error) {
      const err = error as ApiError;
      notify({ tone: "fail", title: "Request was not created", body: `${err.message} (${err.code})` });
    } finally {
      setBusy(null);
    }
  };

  const decide = async (requestId: string, decision: "approve" | "reject") => {
    setBusy(`${requestId}:${decision}`);
    try {
      const result = await post<ResponseRequest>(`/soar/requests/${requestId}/decision`, { decision, note: "Decision recorded in the Vigilance website." });
      const accepted = ["dispatched", "dry_run_completed", "succeeded"].includes(result.data.status);
      notify({
        tone: decision === "reject" ? "info" : accepted ? "ok" : "fail",
        title: decision === "reject" ? "Request rejected" : result.data.status === "dry_run_completed" ? "Approved and dry-run completed" : accepted ? "Approved and dispatched" : "Approved, but not dispatched",
        body: decision === "reject" ? "No action was executed." : accepted ? "n8n processed the allowlisted request. Check execution history for the result." : String(result.data.result.error ?? "n8n did not accept the request. You can retry it from execution history."),
      });
      requests.reload();
    } catch (error) {
      const err = error as ApiError;
      notify({ tone: "fail", title: "Decision failed", body: `${err.message} (${err.code})` });
    } finally {
      setBusy(null);
    }
  };

  const retry = async (requestId: string) => {
    setBusy(`${requestId}:retry`);
    try {
      const result = await post<ResponseRequest>(`/soar/requests/${requestId}/dispatch`);
      const accepted = ["dispatched", "dry_run_completed", "succeeded"].includes(result.data.status);
      notify({ tone: accepted ? "ok" : "fail", title: accepted ? "Request dispatched" : "Dispatch failed", body: accepted ? "n8n processed the request." : String(result.data.result.error ?? "n8n did not accept the request.") });
      requests.reload();
    } catch (error) {
      const err = error as ApiError;
      notify({ tone: "fail", title: "Retry failed", body: `${err.message} (${err.code})` });
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!deleteTarget) return;
    setBusy(`${deleteTarget.request_id}:delete`);
    try {
      await api(`/soar/requests/${deleteTarget.request_id}`, { method: "DELETE" });
      notify({ tone: "ok", title: "Response request deleted", body: `${deleteTarget.request_id} was removed from PostgreSQL. Its audit events remain.` });
      setDeleteTarget(null);
      requests.reload();
    } catch (error) {
      const err = error as ApiError;
      notify({ tone: "fail", title: "Request was not deleted", body: `${err.message} (${err.code})` });
      setDeleteTarget(null);
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <PageHeader
        title="Response automation"
        subtitle="Turn a reviewed recommendation into an approval request, then track exactly what n8n did."
        tags={<SourceTag kind={dryRunDefault ? "demo" : "live"}>{dryRunDefault ? "Dry-run mode" : "Live adapters enabled"}</SourceTag>}
        actions={
          <Button onClick={refreshAll} loading={(requests.loading || recs.loading) && requests.settled} icon={<Icon.Refresh size={15} />}>
            Refresh
          </Button>
        }
      />
      {dryRunDefault && (
        <Notice tone="warn" title="Dry-run safety is enabled">
          Approval exercises the full n8n workflow and audit trail, while endpoint-changing adapters remain blocked under <Mono>N8N_DRY_RUN=true</Mono>. AI agents cannot call this workflow directly.
        </Notice>
      )}

      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(320px,1fr)]">
        <div className="flex flex-col gap-5">
          <Panel title="Pending approvals" description="Review the case, target, reason and effect before deciding." aside={<Badge tone={pending.length ? "warn" : "ok"}>{pending.length} waiting</Badge>}>
            {requests.error ? <ErrorState error={requests.error} onRetry={requests.reload} /> : !requests.settled ? <LoadingRows rows={4} /> : pending.length ? (
              <ul className="m-0 flex list-none flex-col gap-3 p-0">{pending.map((item) => (
                <li key={item.request_id} className="flex flex-col gap-3 rounded-lg border border-line p-4">
                  <div className="flex flex-wrap items-center gap-2"><CaseLink caseId={item.case_id} /><Badge tone="warn">{humanize(item.action_type)}</Badge>{item.dry_run && <Badge>Dry run</Badge>}<span className="ml-auto text-xs text-subtle">{formatRelative(item.created_at)}</span></div>
                  <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[13px]"><span className="text-muted">Target</span><span className="font-mono">{item.target}</span><span className="text-muted">Reason</span><span>{item.reason}</span></div>
                  <div className="flex flex-wrap gap-2"><Button size="sm" variant="primary" loading={busy === `${item.request_id}:approve`} disabled={!!busy} onClick={() => decide(item.request_id, "approve")} icon={<Icon.Check size={14} />}>Approve</Button><Button size="sm" variant="danger" loading={busy === `${item.request_id}:reject`} disabled={!!busy} onClick={() => decide(item.request_id, "reject")}>Reject</Button><Button size="sm" variant="ghost" disabled={!!busy} onClick={() => setDeleteTarget(item)} icon={<Icon.Trash size={14} />}>Delete</Button><Link to={`/incidents/${item.case_id}`} className="self-center text-xs text-accent no-underline hover:underline">Open case first</Link></div>
                </li>
              ))}</ul>
            ) : <EmptyState title="No requests need a decision" icon={<Icon.Check size={22} />}>Create a request from a reviewed recommendation when action is needed.</EmptyState>}
          </Panel>

          <Panel title="Execution history" description="Every decision and callback is stored in PostgreSQL and the audit log.">
            {!requests.settled ? <LoadingRows rows={4} /> : history.length ? <ul className="m-0 flex list-none flex-col gap-2 p-0">{history.map((item) => (
              <li key={item.request_id} className="flex flex-wrap items-center gap-2 rounded-lg border border-line p-3 text-[13px]"><Badge tone={item.status === "failed" || item.status === "rejected" ? "fail" : item.status === "dry_run_completed" || item.status === "succeeded" ? "ok" : "info"}>{humanize(item.status)}</Badge><span className="font-medium">{humanize(item.action_type)}</span><span className="font-mono text-muted">{item.target}</span><CaseLink caseId={item.case_id} /><span className="ml-auto text-xs text-subtle">{formatDateTime(item.completed_at ?? item.decided_at ?? item.created_at)}</span>{item.status === "approved" && <Button size="sm" loading={busy === `${item.request_id}:retry`} disabled={!!busy} onClick={() => retry(item.request_id)} icon={<Icon.Sync size={14} />}>Retry dispatch</Button>}<Button size="sm" variant="ghost" disabled={!!busy || item.status === "dispatched"} onClick={() => setDeleteTarget(item)} icon={<Icon.Trash size={14} />}>Delete</Button>{Object.keys(item.result).length > 0 && <details className="basis-full text-xs text-muted"><summary className="cursor-pointer">Execution details</summary><pre className="overflow-auto whitespace-pre-wrap">{JSON.stringify(item.result, null, 2)}</pre></details>}</li>
            ))}</ul> : <EmptyState title="No decisions yet">Approved, rejected and completed requests appear here.</EmptyState>}
          </Panel>

          <Panel title="Investigation recommendations" description="These are AI suggestions, not response requests. Click “Use in form” to pre-fill a request.">
            {recs.error ? <ErrorState error={recs.error} onRetry={recs.reload} /> : !recs.settled ? <LoadingRows rows={4} /> : grouped.length ? <ul className="m-0 flex list-none flex-col gap-3 p-0">{grouped.map(([id, items]) => (
              <li key={id} className="rounded-lg border border-line p-3.5">
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <CaseLink caseId={id} />
                  <AssessmentBadge value={items[0].security_assessment} />
                  <ReviewBadge value={items[0].review_decision} />
                  <Button
                    size="sm"
                    variant="ghost"
                    className="ml-auto text-accent"
                    onClick={() => {
                      setCaseId(id);
                      setReason(items[0].recommendation);
                      notify({ tone: "info", title: "Form pre-filled", body: `Loaded ${id}. Choose an action and target to submit.` });
                    }}
                  >
                    Use in form
                  </Button>
                </div>
                <ul className="m-0 flex flex-col gap-1 pl-5 text-[13px] text-muted">{items.map((item) => <li key={item.id}>{item.recommendation}</li>)}</ul>
              </li>
            ))}</ul> : <EmptyState title="No recommendations yet">They appear after an AI investigation completes.</EmptyState>}
          </Panel>
        </div>

        <Panel title="Create approval request" description="Select an investigated case and enter the exact target from the evidence.">
          {(cases.data?.length ?? 0) > 0 && (
            <Select
              label="Select case"
              value={cases.data?.some((c) => c.case_id === caseId) ? caseId : ""}
              onChange={(v) => v && setCaseId(v)}
              options={[
                { value: "", label: "Choose a case…" },
                ...(cases.data ?? []).map((c) => ({
                  value: c.case_id,
                  label: `${c.case_id} · ${(c.alert_summary ?? "Manual alert").slice(0, 44)}`,
                })),
              ]}
            />
          )}
          <TextInput label="Case ID" value={caseId} onChange={(event) => setCaseId(event.target.value.trim())} placeholder="case-0123456789ab" />
          <Select label="Action" value={action} onChange={setAction} options={ACTIONS.map((item) => ({ value: item.value, label: item.label }))} />
          <TextInput label={ACTIONS.find((item) => item.value === action)?.target ?? "Target"} value={target} onChange={(event) => setTarget(event.target.value)} placeholder={action === "block_ip" ? "e.g. 203.0.113.7" : action === "isolate_endpoint" || action === "collect_forensics" ? "e.g. 003" : "Enter target"} />
          <label className="flex flex-col gap-1.5 text-xs font-medium text-muted">
            Reason and expected outcome (min 10 chars)
            <textarea value={reason} onChange={(event) => setReason(event.target.value)} rows={4} maxLength={1000} className="rounded-lg border border-line bg-bg px-3 py-2 text-[13px] font-normal text-fg placeholder:text-subtle hover:border-subtle focus:border-accent" placeholder="Explain the evidence and why this action is appropriate." />
          </label>
          <Button variant="primary" loading={busy === "create"} disabled={!canCreate} onClick={create}>Request approval</Button>
          {!canCreate && !busy && (
            <p className="m-0 text-xs text-subtle">
              {!caseValid ? "Select or enter a valid case ID." : !target.trim() ? "Enter a target for this action." : "Enter at least 10 characters explaining the reason."}
            </p>
          )}
          <p className="m-0 text-xs text-subtle">Creating a request does not execute it. A separate explicit approval step is always required.</p>
        </Panel>
      </div>
      <ConfirmDialog open={!!deleteTarget} title="Delete this response request?" busy={busy === `${deleteTarget?.request_id}:delete`} onCancel={() => setDeleteTarget(null)} onConfirm={remove}>
        This permanently deletes <Mono>{deleteTarget?.request_id}</Mono> from PostgreSQL. Audit events remain append-only. Requests awaiting an n8n callback cannot be deleted.
      </ConfirmDialog>
    </>
  );
}
