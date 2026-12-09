import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Icon } from "../components/icons";
import { CaseLink } from "../components/investigation";
import { AssessmentBadge, Badge, Button, ConfirmDialog, EmptyState, ErrorState, LoadingRows, Mono, Notice, PageHeader, Panel, ReviewBadge, Select, SourceTag, TextInput } from "../components/ui";
import { api, ApiError, post } from "../lib/api";
import { useApp } from "../lib/appContext";
import { formatDateTime, formatRelative, humanize, responseStatusLabel, validateUndoReason } from "../lib/format";
import type { CaseRow, Recommendation, ResponseAction, ResponseRequest, SoarPolicy, WazuhAgentsResponse } from "../lib/types";
import { useApi } from "../lib/useApi";

type TargetKind = "note" | "ip" | "user" | "none";
const ACTIONS: { value: ResponseAction; label: string; target: TargetKind; targetLabel?: string; endpoint: boolean }[] = [
  { value: "document_finding", label: "Document finding", target: "note", targetLabel: "Case or note reference", endpoint: false },
  { value: "block_ip", label: "Block IP address", target: "ip", targetLabel: "IPv4 or IPv6 address to block", endpoint: true },
  { value: "isolate_endpoint", label: "Isolate endpoint", target: "none", endpoint: true },
  { value: "disable_user", label: "Disable user", target: "user", targetLabel: "Local account name", endpoint: true },
  { value: "collect_forensics", label: "Collect forensic data", target: "none", endpoint: true },
];
const UNDO: Partial<Record<ResponseAction, { action: ResponseAction; label: string }>> = {
  block_ip: { action: "unblock_ip", label: "Unblock IP" },
  isolate_endpoint: { action: "release_endpoint", label: "Release endpoint" },
  disable_user: { action: "enable_user", label: "Re-enable user" },
};

function statusTone(item: ResponseRequest) {
  if (item.status === "failed" || item.status === "rejected") return "fail" as const;
  if (item.status === "succeeded") return "ok" as const;
  if (item.status === "dry_run_completed") return "info" as const;
  return "neutral" as const;
}

function ModeBadge({ item }: { item: ResponseRequest }) {
  return item.execution_mode === "live" ? <Badge tone="fail" title="This request changes a real endpoint when approved.">LIVE</Badge> : <Badge title="Approval exercises the workflow but no endpoint changes.">DRY-RUN</Badge>;
}

export default function Soar() {
  const [params] = useSearchParams();
  const { notify } = useApp();
  const recs = useApi<Recommendation[]>("/ai/recommendations?limit=30");
  const cases = useApi<CaseRow[]>("/ai/investigations?limit=50");
  const requests = useApi<ResponseRequest[]>("/soar/requests?limit=100", { interval: 15_000 });
  const policy = useApi<SoarPolicy>("/soar/policy");
  const agents = useApi<WazuhAgentsResponse>("/wazuh/agents?limit=500");
  const [caseId, setCaseId] = useState(params.get("case_id") ?? "");
  const [action, setAction] = useState<ResponseAction>("document_finding");
  const [agentId, setAgentId] = useState("");
  const [target, setTarget] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ResponseRequest | null>(null);
  const [undoTarget, setUndoTarget] = useState<ResponseRequest | null>(null);
  const [undoReason, setUndoReason] = useState("");

  useEffect(() => {
    const pre = params.get("case_id");
    if (pre) setCaseId(pre);
  }, [params]);

  const live = policy.data?.live ?? false;
  const spec = ACTIONS.find((item) => item.value === action) ?? ACTIONS[0];
  const agentList = agents.data?.data.affected_items ?? [];
  const refreshAll = () => { requests.reload(); recs.reload(); cases.reload(); policy.reload(); agents.reload(); };
  const pending = (requests.data ?? []).filter((item) => item.status === "pending_approval");
  const history = (requests.data ?? []).filter((item) => item.status !== "pending_approval");
  const grouped = useMemo(() => {
    const result = new Map<string, Recommendation[]>();
    for (const item of recs.data ?? []) result.set(item.case_id, [...(result.get(item.case_id) ?? []), item]);
    return [...result.entries()];
  }, [recs.data]);

  const agentLabel = (id: string | null) => {
    if (!id) return null;
    const agent = agentList.find((item) => item.id === id);
    return agent ? `${id} · ${agent.name}` : id;
  };
  const canUndo = (item: ResponseRequest) =>
    !!UNDO[item.action_type] && !item.undone_by && item.execution_mode === (live ? "live" : "dry_run") &&
    item.status === (item.execution_mode === "live" ? "succeeded" : "dry_run_completed");

  const undoValidation = validateUndoReason(undoReason);
  const formReady =
    /^case-[0-9a-f]{12}$/.test(caseId) && reason.trim().length >= 10 &&
    (!spec.endpoint || !!agentId) && (spec.target === "none" || !!target.trim());

  const create = async () => {
    setBusy("create");
    try {
      await post("/soar/requests", {
        case_id: caseId,
        action_type: action,
        agent_id: spec.endpoint ? agentId : undefined,
        target: spec.target === "none" ? undefined : target,
        reason,
      });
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
        title: decision === "reject" ? "Request rejected" : result.data.status === "dry_run_completed" ? "Approved and dry-run completed" : accepted ? "Approved and sent to n8n" : "Approved, but not dispatched",
        body: decision === "reject" ? "No action was executed." : accepted ? (result.data.execution_mode === "live" ? "n8n asked Wazuh to queue the command for the agent. Check endpoint active-responses.log or Wazuh alerts to verify execution." : "Dry run: n8n validates the request and records what it would have done.") : String(result.data.result.error ?? "n8n did not accept the request. You can retry it from execution history."),
      });
      requests.reload();
    } catch (error) {
      const err = error as ApiError;
      notify({ tone: "fail", title: "Decision failed", body: `${err.message} (${err.code})` });
      requests.reload();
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

  const requestUndo = async () => {
    if (!undoTarget) return;
    const undo = UNDO[undoTarget.action_type];
    if (!undo) return;
    setBusy(`${undoTarget.request_id}:undo`);
    try {
      await post("/soar/requests", { action_type: undo.action, parent_request_id: undoTarget.request_id, reason: undoReason });
      notify({ tone: "ok", title: "Undo requested", body: "The undo is waiting for approval like any other action. Nothing has run yet." });
      setUndoTarget(null);
      setUndoReason("");
      requests.reload();
    } catch (error) {
      const err = error as ApiError;
      notify({ tone: "fail", title: "Undo was not requested", body: `${err.message} (${err.code})` });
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

  const describe = (item: ResponseRequest) => (
    <>
      <span className="font-medium">{humanize(item.action_type)}</span>
      {item.agent_id && <span className="text-muted">on {agentLabel(item.agent_id)}</span>}
      {item.target && item.target !== item.agent_id && <span className="font-mono text-muted">{item.target}</span>}
    </>
  );

  return (
    <>
      <PageHeader
        title="Response automation"
        subtitle="Turn a reviewed recommendation into an approval request, then track exactly what n8n did."
        tags={<SourceTag kind="live">Approval-gated n8n workflow</SourceTag>}
        actions={
          <Button onClick={refreshAll} loading={(requests.loading || recs.loading) && requests.settled} icon={<Icon.Refresh size={15} />}>
            Refresh
          </Button>
        }
      />
      {live ? (
        <Notice tone="warn" title="Live response is ON">Approved actions run on real endpoints through Wazuh Active Response, but only on allowlisted agents ({policy.data?.allowed_agents.join(", ") || "none"}). Every change has an approved undo. AI agents cannot call this workflow.</Notice>
      ) : (
        <Notice tone="info" title="Dry-run mode">Approval proves the workflow, policy checks and audit path, and n8n records the exact Wazuh call it would make. No endpoint is changed. AI agents cannot call this workflow.</Notice>
      )}

      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(320px,1fr)]">
        <div className="flex flex-col gap-5">
          <Panel title="Pending approvals" description="Review the case, endpoint, target, reason and effect before deciding." aside={<Badge tone={pending.length ? "warn" : "ok"}>{pending.length} waiting</Badge>}>
            {requests.error ? <ErrorState error={requests.error} onRetry={requests.reload} /> : !requests.settled ? <LoadingRows rows={4} /> : pending.length ? (
              <ul className="m-0 flex list-none flex-col gap-3 p-0">{pending.map((item) => (
                <li key={item.request_id} className="flex flex-col gap-3 rounded-lg border border-line p-4">
                  <div className="flex flex-wrap items-center gap-2"><CaseLink caseId={item.case_id} /><Badge tone="warn">{humanize(item.action_type)}</Badge><ModeBadge item={item} />{item.parent_request_id && <Badge tone="primary" title={`Reverses ${item.parent_request_id}`}>Undo</Badge>}<span className="ml-auto text-xs text-subtle">{formatRelative(item.created_at)}</span></div>
                  <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[13px]">
                    {item.agent_id && <><span className="text-muted">Endpoint</span><span className="font-mono">{agentLabel(item.agent_id)}</span></>}
                    {item.target !== item.agent_id && <><span className="text-muted">Target</span><span className="font-mono">{item.target}</span></>}
                    {item.parent_request_id && <><span className="text-muted">Reverses</span><span className="font-mono">{item.parent_request_id}</span></>}
                    <span className="text-muted">Reason</span><span>{item.reason}</span>
                  </div>
                  <div className="flex flex-wrap gap-2"><Button size="sm" variant="primary" loading={busy === `${item.request_id}:approve`} disabled={!!busy} onClick={() => decide(item.request_id, "approve")} icon={<Icon.Check size={14} />}>{item.execution_mode === "live" ? "Approve and run" : "Approve (dry run)"}</Button><Button size="sm" variant="danger" loading={busy === `${item.request_id}:reject`} disabled={!!busy} onClick={() => decide(item.request_id, "reject")}>Reject</Button><Button size="sm" variant="ghost" disabled={!!busy} onClick={() => setDeleteTarget(item)} icon={<Icon.Trash size={14} />}>Delete</Button><Link to={`/incidents/${item.case_id}`} className="self-center text-xs text-accent no-underline hover:underline">Open case first</Link></div>
                </li>
              ))}</ul>
            ) : <EmptyState title="No requests need a decision" icon={<Icon.Check size={22} />}>Create a request from a reviewed recommendation when action is needed.</EmptyState>}
          </Panel>

          <Panel title="Execution history" description="Every decision and callback is stored in PostgreSQL and the audit log. Accepted by Wazuh only confirms Wazuh accepted the command for delivery — not that endpoint execution succeeded.">
            {requests.error ? <ErrorState error={requests.error} onRetry={requests.reload} /> : !requests.settled ? <LoadingRows rows={4} /> : history.length ? <ul className="m-0 flex list-none flex-col gap-2 p-0">{history.map((item) => (
              <li key={item.request_id} className="flex flex-wrap items-center gap-2 rounded-lg border border-line p-3 text-[13px]">
                <Badge tone={statusTone(item)}>{responseStatusLabel(item)}</Badge><ModeBadge item={item} />{describe(item)}<CaseLink caseId={item.case_id} />
                {item.undone_by && <Badge tone="primary" title={`Undo requested as ${item.undone_by}`}>Undo requested</Badge>}
                <span className="ml-auto text-xs text-subtle">{formatDateTime(item.completed_at ?? item.decided_at ?? item.created_at)}</span>
                {item.status === "approved" && <Button size="sm" loading={busy === `${item.request_id}:retry`} disabled={!!busy} onClick={() => retry(item.request_id)} icon={<Icon.Sync size={14} />}>Retry dispatch</Button>}
                {canUndo(item) && <Button size="sm" disabled={!!busy} onClick={() => { setUndoTarget(item); setUndoReason(`Reverse ${item.request_id}: `); }}>{UNDO[item.action_type]?.label}</Button>}
                <Button size="sm" variant="ghost" disabled={!!busy || item.status === "dispatched"} onClick={() => setDeleteTarget(item)} icon={<Icon.Trash size={14} />}>Delete</Button>
                {Object.keys(item.result).length > 0 && <details className="basis-full text-xs text-muted"><summary className="cursor-pointer">Execution details</summary><pre className="overflow-auto whitespace-pre-wrap">{JSON.stringify(item.result, null, 2)}</pre></details>}
              </li>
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

        <div className="flex flex-col gap-5">
          <Panel title="Create approval request" description="Use the exact endpoint and target from the reviewed case evidence.">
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
            <Select label="Action" value={action} onChange={(value) => { setAction(value); setTarget(""); }} options={ACTIONS.map((item) => ({ value: item.value, label: item.label }))} />
            {spec.endpoint && (
              <>
                <Select
                  label={live ? "Endpoint (live: allowlisted agents only)" : "Endpoint"}
                  value={agentId}
                  onChange={setAgentId}
                  options={[{ value: "", label: agents.settled ? (agents.error ? "Wazuh agents unavailable" : "Choose a Wazuh agent") : "Loading agents…" }, ...agentList.map((agent) => ({
                    value: agent.id,
                    label: `${agent.id} · ${agent.name} (${agent.status})${live && !policy.data?.allowed_agents.includes(agent.id) ? " – not allowlisted" : ""}`,
                  }))]}
                />
                {agents.error && <p className="m-0 text-xs text-fail">{agents.error.message} ({agents.error.code})</p>}
              </>
            )}
            {spec.target !== "none" && <TextInput label={spec.targetLabel ?? "Target"} value={target} onChange={(event) => setTarget(event.target.value)} />}
            <label className="flex flex-col gap-1 text-xs text-muted">Reason and expected outcome<textarea value={reason} onChange={(event) => setReason(event.target.value)} rows={5} maxLength={1000} className="rounded-lg border border-line bg-bg px-3 py-2 text-[13px] text-fg" placeholder="Explain the evidence and why this action is appropriate." /></label>
            <Button variant="primary" loading={busy === "create"} disabled={!!busy || !formReady} onClick={create}>Request approval</Button>
            {!formReady && !busy && (
              <p className="m-0 text-xs text-subtle">
                {!/^case-[0-9a-f]{12}$/.test(caseId) ? "Select or enter a valid case ID." : spec.endpoint && !agentId ? "Choose the endpoint for this action." : spec.target !== "none" && !target.trim() ? "Enter a target for this action." : "Enter at least 10 characters explaining the reason."}
              </p>
            )}
            <p className="m-0 text-xs text-subtle">Creating a request does not execute it. Another explicit approval step is always required.</p>
          </Panel>

          <Panel title="Response policy" description="Enforced by the backend, re-checked by n8n and by the script on the endpoint.">
            {policy.error ? <ErrorState error={policy.error} onRetry={policy.reload} /> : !policy.data ? <LoadingRows rows={3} /> : (
              <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 text-[13px]">
                <dt className="text-muted">Mode</dt><dd className="m-0">{live ? <Badge tone="fail">LIVE</Badge> : <Badge>DRY-RUN</Badge>}</dd>
                <dt className="text-muted">Live endpoints</dt><dd className="m-0 font-mono">{policy.data.allowed_agents.map((id) => agentLabel(id)).join(", ") || "none"}</dd>
                <dt className="text-muted">Never blocked</dt><dd className="m-0 font-mono">{policy.data.protected_ips.join(", ")}, loopback, link-local, multicast</dd>
                <dt className="text-muted">Never disabled</dt><dd className="m-0 font-mono">{policy.data.protected_users.join(", ")}</dd>
                <dt className="text-muted">Never live</dt><dd className="m-0 font-mono">agent 000 (Wazuh manager)</dd>
              </dl>
            )}
          </Panel>
        </div>
      </div>

      <ConfirmDialog
        open={!!undoTarget}
        title={`${UNDO[undoTarget?.action_type ?? "document_finding"]?.label ?? "Undo"}?`}
        confirmLabel="Request undo"
        busy={busy === `${undoTarget?.request_id}:undo`}
        confirmDisabled={!undoValidation.valid}
        onCancel={() => setUndoTarget(null)}
        onConfirm={() => { if (undoValidation.valid) requestUndo(); }}
      >
        <p className="m-0 mb-2">This creates an approval request that reverses <Mono>{undoTarget?.request_id}</Mono> on {agentLabel(undoTarget?.agent_id ?? null)}. Approval sends the reversal to Wazuh; verify endpoint restoration in active-responses.log.</p>
        <label className="flex flex-col gap-1 text-xs text-muted">
          Reason (at least 10 characters)
          <textarea
            value={undoReason}
            onChange={(event) => setUndoReason(event.target.value)}
            rows={3}
            maxLength={1000}
            aria-invalid={!undoValidation.valid}
            className="rounded-lg border border-line bg-bg px-3 py-2 text-[13px] text-fg"
          />
        </label>
        {undoValidation.message && (
          <p role="alert" className="m-0 mt-1.5 text-xs text-warn">
            {undoValidation.message}
          </p>
        )}
      </ConfirmDialog>
      <ConfirmDialog open={!!deleteTarget} title="Delete this response request?" busy={busy === `${deleteTarget?.request_id}:delete`} onCancel={() => setDeleteTarget(null)} onConfirm={remove}>
        This permanently deletes <Mono>{deleteTarget?.request_id}</Mono> from PostgreSQL. Audit events remain append-only. Requests awaiting an n8n callback cannot be deleted.
      </ConfirmDialog>
    </>
  );
}
