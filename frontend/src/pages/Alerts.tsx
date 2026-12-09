import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { Icon } from "../components/icons";
import { CaseLink } from "../components/investigation";
import {
  Badge,
  Button,
  ConfirmDialog,
  Drawer,
  EmptyState,
  ErrorState,
  JsonBlock,
  KeyValue,
  LoadingRows,
  Mono,
  PageHeader,
  Pagination,
  Panel,
  RunStatusBadge,
  SectionLabel,
  Select,
  SeverityBadge,
  SourceTag,
  Table,
  Tabs,
  TextInput,
  rowButtonClass,
  tdClass,
} from "../components/ui";
import { ALERT_CATEGORIES, presentAlert, type AlertCategory } from "../lib/alertsPresentation";
import { api, ApiError, post, qs } from "../lib/api";
import { useApp } from "../lib/appContext";
import { formatDateTime } from "../lib/format";
import type { CaseRow, DashboardStats, LiveAlert, StoredAlert, StoredAlertDetail, Submission } from "../lib/types";
import { useApi } from "../lib/useApi";

const PAGE = 25;
type Source = "stored" | "live";
type Sev = "" | "critical" | "high" | "medium" | "low";

function useInvestigate() {
  const navigate = useNavigate();
  const { notify, reloadStats } = useApp();
  const [busy, setBusy] = useState(false);
  const run = async (path: string, payload?: unknown) => {
    setBusy(true);
    try {
      const { data } = await post<Submission>(path, payload);
      notify({ tone: "ok", title: data.created ? "Investigation queued" : "Existing investigation reopened", body: `${data.case_id} · the VIGIL Orchestrator will route it to specialists.` });
      reloadStats();
      navigate(`/incidents/${data.case_id}`);
    } catch (e) {
      const err = e as ApiError;
      notify({ tone: "fail", title: "Could not start the investigation", body: `${err.message} (${err.code})` });
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

function StoredAlertDrawer({
  alertId,
  cases,
  onClose,
  onSelect,
  onDeleted,
}: {
  alertId: string | null;
  cases: Map<string, CaseRow>;
  onClose: () => void;
  onSelect: (id: string) => void;
  onDeleted: () => void;
}) {
  const detail = useApi<StoredAlertDetail>(alertId ? `/alerts/stored/${encodeURIComponent(alertId)}` : null);
  const { busy, run } = useInvestigate();
  const { notify, reloadStats } = useApp();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  useEffect(() => {
    setConfirmDelete(false);
  }, [alertId]);
  const a = detail.data;
  const info = a ? presentAlert(a) : null;
  const existing = alertId ? cases.get(alertId) : undefined;

  const remove = async () => {
    if (!alertId) return;
    setDeleting(true);
    try {
      await api(`/alerts/stored/${encodeURIComponent(alertId)}`, { method: "DELETE" });
      notify({ tone: "ok", title: "Stored alert deleted", body: "The PostgreSQL record was permanently removed. The Wazuh source alert was not changed." });
      setConfirmDelete(false);
      onClose();
      onDeleted();
      reloadStats();
    } catch (error) {
      const err = error as ApiError;
      notify({ tone: "fail", title: "Alert was not deleted", body: `${err.message} (${err.code})` });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Drawer
      open={!!alertId}
      onClose={onClose}
      title={info?.title ?? "Alert"}
      subtitle={<Mono>{alertId}</Mono>}
      footer={
        <>
          <Button variant="danger" icon={<Icon.Trash size={15} />} disabled={!a || deleting} onClick={() => setConfirmDelete(true)}>Delete stored alert</Button>
          {existing && (
            <Link to={`/incidents/${existing.case_id}`} className="inline-flex min-h-10 items-center rounded-lg border border-line px-3.5 text-[13px] text-fg no-underline hover:bg-hover">
              Open {existing.case_id}
            </Link>
          )}
          <Button variant="primary" icon={<Icon.Bot size={16} />} loading={busy} disabled={!a} onClick={() => run(`/ai/investigations/from-alert/${encodeURIComponent(alertId!)}`)}>
            Investigate with AI
          </Button>
        </>
      }
    >
      {detail.error ? (
        <ErrorState error={detail.error} onRetry={detail.reload} />
      ) : !a || !info ? (
        <LoadingRows rows={6} />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <SeverityBadge level={a.level} />
            <Badge tone="info">{info.categoryLabel}</Badge>
            <SourceTag kind="live">Stored · PostgreSQL</SourceTag>
            {existing && (
              <span className="flex items-center gap-1.5 text-xs text-muted">
                Investigated: <CaseLink caseId={existing.case_id} /> <RunStatusBadge status={existing.status} />
              </span>
            )}
          </div>
          <p className="m-0 rounded-lg border border-line bg-bg/40 p-3 text-[13px] leading-relaxed text-fg">
            {info.summary}
          </p>
          <div className="flex flex-col gap-2">
            <SectionLabel>Event summary</SectionLabel>
            <KeyValue
              items={[
                ["Timestamp", <Mono>{formatDateTime(a.timestamp)}</Mono>],
                ["Endpoint", a.agent_name ? <span>{a.agent_name} <Mono className="text-muted">({a.agent_id ?? "Not available"})</Mono></span> : info.endpoint],
                ["Source IP", info.sourceIp !== "Not available" ? <Mono>{info.sourceIp}</Mono> : <span className="text-subtle">Not available</span>],
                ["Username", info.username !== "Not available" ? <Mono>{info.username}</Mono> : <span className="text-subtle">Not available</span>],
              ]}
            />
          </div>
          <details className="rounded-lg border border-line bg-bg/30 p-3">
            <summary className="cursor-pointer select-none text-xs font-semibold uppercase tracking-widest text-subtle">
              Technical Details (original Wazuh fields &amp; raw JSON)
            </summary>
            <div className="mt-3 flex flex-col gap-3">
              <KeyValue
                items={[
                  ["Rule ID", <Mono>{info.ruleId}</Mono>],
                  ["Level", a.level ?? "Not available"],
                  ["Original description", info.originalDescription],
                  ["Groups", info.groups.length ? <span className="flex flex-wrap gap-1">{info.groups.map((g) => <Badge key={g}>{g}</Badge>)}</span> : <span className="text-subtle">Not available</span>],
                ]}
              />
              {a.mitre && (a.mitre.id?.length ?? 0) > 0 && (
                <div className="flex flex-col gap-2">
                  <SectionLabel>MITRE ATT&amp;CK (from the Wazuh rule)</SectionLabel>
                  <KeyValue
                    items={[
                      ["Technique", (a.mitre.id ?? []).map((id, i) => `${id} ${a.mitre?.technique?.[i] ?? ""}`).join(", ")],
                      ["Tactic", (a.mitre.tactic ?? []).join(", ") || "Not available"],
                    ]}
                  />
                </div>
              )}
              <div className="flex flex-col gap-2">
                <SectionLabel>Raw event (untrusted, shown as text)</SectionLabel>
                <JsonBlock value={a.full_event} />
              </div>
            </div>
          </details>
          <div className="flex flex-col gap-2">
            <SectionLabel>Related alerts (same rule)</SectionLabel>
            {a.related.length ? (
              <ul className="m-0 flex list-none flex-col gap-1 p-0">
                {a.related.map((r) => (
                  <li key={r.alert_id}>
                    <button
                      type="button"
                      onClick={() => onSelect(r.alert_id)}
                      className="flex w-full cursor-pointer flex-wrap items-center gap-2 rounded-lg border-0 bg-transparent px-2 py-1.5 text-left text-[13px] text-fg transition-colors duration-150 hover:bg-hover/50"
                    >
                      <Mono className="text-muted">{formatDateTime(r.timestamp)}</Mono>
                      <span>{r.agent_name}</span>
                      <Mono className="ml-auto text-accent">{r.alert_id}</Mono>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="m-0 text-[13px] text-subtle">No other stored alerts for this rule.</p>
            )}
          </div>
        </>
      )}
      <ConfirmDialog open={confirmDelete} title="Delete this stored alert?" busy={deleting} onCancel={() => setConfirmDelete(false)} onConfirm={remove}>
        This permanently deletes <Mono>{alertId}</Mono> from PostgreSQL. It does not delete the original Wazuh event or an existing investigation.
      </ConfirmDialog>
    </Drawer>
  );
}

function LiveAlertDrawer({ alert, onClose }: { alert: LiveAlert | null; onClose: () => void }) {
  const { busy, run } = useInvestigate();
  const info = alert ? presentAlert(alert) : null;
  return (
    <Drawer
      open={!!alert}
      onClose={onClose}
      title={info?.title ?? "Live alert"}
      subtitle={<Mono>{alert?.id}</Mono>}
      footer={
        <Button variant="primary" icon={<Icon.Bot size={16} />} loading={busy} onClick={() => alert && run("/ai/investigations", { alert, origin: "live_alert" })}>
          Investigate with AI
        </Button>
      }
    >
      {alert && info && (
        <>
          <div className="flex flex-wrap gap-2">
            <SeverityBadge level={alert.rule?.level} />
            <Badge tone="info">{info.categoryLabel}</Badge>
            <SourceTag kind="live">Live · Wazuh Indexer</SourceTag>
          </div>
          <p className="m-0 rounded-lg border border-line bg-bg/40 p-3 text-[13px] leading-relaxed text-fg">
            {info.summary}
          </p>
          <KeyValue
            items={[
              ["Timestamp", <Mono>{formatDateTime(alert.timestamp)}</Mono>],
              ["Endpoint", info.endpoint],
              ["Source IP", info.sourceIp !== "Not available" ? <Mono>{info.sourceIp}</Mono> : <span className="text-subtle">Not available</span>],
              ["Username", info.username !== "Not available" ? <Mono>{info.username}</Mono> : <span className="text-subtle">Not available</span>],
            ]}
          />
          <details className="rounded-lg border border-line bg-bg/30 p-3">
            <summary className="cursor-pointer select-none text-xs font-semibold uppercase tracking-widest text-subtle">
              Technical Details (original Wazuh fields &amp; raw JSON)
            </summary>
            <div className="mt-3 flex flex-col gap-3">
              <KeyValue
                items={[
                  ["Rule ID", <Mono>{info.ruleId}</Mono>],
                  ["Level", alert.rule?.level ?? "Not available"],
                  ["Original description", info.originalDescription],
                  ["Groups", info.groups.length ? <span className="flex flex-wrap gap-1">{info.groups.map((g) => <Badge key={g}>{g}</Badge>)}</span> : <span className="text-subtle">Not available</span>],
                  ["Index", alert.index ? <Mono>{alert.index}</Mono> : "Not available"],
                ]}
              />
              <SectionLabel>Raw event (untrusted, shown as text)</SectionLabel>
              <JsonBlock value={alert} />
            </div>
          </details>
        </>
      )}
    </Drawer>
  );
}

export default function Alerts() {
  const [params, setParams] = useSearchParams();
  const { notify, reloadStats } = useApp();
  const validSev = (v: string | null): Sev => (v === "critical" || v === "high" || v === "medium" || v === "low" ? v : "");
  const [source, setSource] = useState<Source>("stored");
  const [category, setCategory] = useState<AlertCategory>("all");
  const [q, setQ] = useState(params.get("q") ?? "");
  const [severity, setSeverity] = useState<Sev>(validSev(params.get("severity")));
  const [agentId, setAgentId] = useState(params.get("agent_id") ?? "");
  const [ruleId, setRuleId] = useState(params.get("rule_id") ?? "");
  const [offset, setOffset] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [confirmAll, setConfirmAll] = useState(false);
  const [deletingAll, setDeletingAll] = useState(false);
  const [liveSel, setLiveSel] = useState<LiveAlert | null>(null);
  const selected = params.get("alert");

  // Keep URL query filters in sync when navigating from Overview, Endpoints, Sidebar, or Global Search,
  // without clobbering local filter edits when opening/closing an alert drawer (?alert=...).
  const urlFilterKey = `${params.get("q") ?? ""}\0${params.get("severity") ?? ""}\0${params.get("agent_id") ?? ""}\0${params.get("rule_id") ?? ""}`;
  const prevUrlFilterKey = useRef(urlFilterKey);
  useEffect(() => {
    if (prevUrlFilterKey.current === urlFilterKey) return;
    prevUrlFilterKey.current = urlFilterKey;
    setQ(params.get("q") ?? "");
    setSeverity(validSev(params.get("severity")));
    setAgentId(params.get("agent_id") ?? "");
    setRuleId(params.get("rule_id") ?? "");
  }, [params, urlFilterKey]);

  const [debouncedQ, setDebouncedQ] = useState(q);
  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQ(q), 300);
    return () => window.clearTimeout(t);
  }, [q]);
  useEffect(() => {
    setOffset(0);
  }, [debouncedQ, severity, agentId, ruleId]);

  const stored = useApi<StoredAlert[]>(
    source === "stored" ? `/alerts/stored${qs({ q: debouncedQ, severity, agent_id: agentId, rule_id: ruleId, limit: PAGE, offset })}` : null,
  );
  const live = useApi<LiveAlert[]>(source === "live" ? "/alerts?limit=100" : null);
  const stats = useApi<DashboardStats>("/dashboard/stats");
  const cases = useApi<CaseRow[]>("/ai/investigations?limit=200");

  const caseByAlert = useMemo(() => {
    const m = new Map<string, CaseRow>();
    for (const c of cases.data ?? []) if (c.alert_id && !m.has(c.alert_id)) m.set(c.alert_id, c);
    return m;
  }, [cases.data]);

  const openAlert = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set("alert", id);
    else next.delete("alert");
    setParams(next, { replace: true });
  };

  const sync = async () => {
    setSyncing(true);
    try {
      const r = await post<unknown>("/alerts/sync?limit=100");
      const m = r.meta as { retrieved?: number; inserted?: number; skipped?: number };
      notify({ tone: "ok", title: "Alerts synced from Wazuh", body: `${m.retrieved} retrieved · ${m.inserted} new · ${m.skipped} already stored` });
      stored.reload();
      reloadStats();
    } catch (e) {
      const err = e as ApiError;
      notify({ tone: "fail", title: "Sync failed", body: `${err.message} (${err.code})` });
    } finally {
      setSyncing(false);
    }
  };

  const total = Number(stored.meta.total ?? 0);
  useEffect(() => {
    if (stored.settled && stored.data?.length === 0 && offset > 0 && total > 0) {
      setOffset(Math.floor((total - 1) / PAGE) * PAGE);
    }
  }, [stored.settled, stored.data, offset, total]);
  const filtersActive = !!(debouncedQ || severity || agentId || ruleId || category !== "all");
  const endpointOptions = useMemo(() => {
    const fromStats = (stats.data?.alerts_by_agent ?? []).map((a) => ({
      value: a.agent_id ?? "",
      label: `${a.agent_name ?? a.agent_id} (${a.count})`,
    }));
    if (agentId && !fromStats.some((o) => o.value === agentId)) {
      fromStats.unshift({ value: agentId, label: `${agentId} (0)` });
    }
    return [{ value: "", label: "All endpoints" }, ...fromStats];
  }, [stats.data, agentId]);

  const storedPresented = useMemo(
    () => (stored.data ?? []).map((a) => ({ alert: a, info: presentAlert(a) })),
    [stored.data],
  );
  const storedFiltered = useMemo(
    () => (category === "all" ? storedPresented : storedPresented.filter((x) => x.info.category === category)),
    [storedPresented, category],
  );
  const storedCounts = useMemo(() => {
    const c = { all: storedPresented.length, authentication: 0, file_activity: 0, other: 0 };
    for (const item of storedPresented) c[item.info.category] += 1;
    return c;
  }, [storedPresented]);

  const livePresented = useMemo(
    () => (live.data ?? []).map((a) => ({ alert: a, info: presentAlert(a) })),
    [live.data],
  );
  const liveFiltered = useMemo(
    () => (category === "all" ? livePresented : livePresented.filter((x) => x.info.category === category)),
    [livePresented, category],
  );
  const liveCounts = useMemo(() => {
    const c = { all: livePresented.length, authentication: 0, file_activity: 0, other: 0 };
    for (const item of livePresented) c[item.info.category] += 1;
    return c;
  }, [livePresented]);

  const activeCounts = source === "stored" ? storedCounts : liveCounts;

  const deleteAll = async () => {
    setDeletingAll(true);
    try {
      const result = await api<{ deleted: number }>("/alerts/stored?confirm=true", { method: "DELETE" });
      notify({ tone: "ok", title: "Stored alerts deleted", body: `${result.data.deleted} PostgreSQL record${result.data.deleted === 1 ? "" : "s"} removed. Wazuh was not changed.` });
      setConfirmAll(false);
      openAlert(null);
      setOffset(0);
      stored.reload();
      reloadStats();
    } catch (error) {
      const err = error as ApiError;
      notify({ tone: "fail", title: "Alerts were not deleted", body: `${err.message} (${err.code})` });
    } finally {
      setDeletingAll(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Security Alerts"
        subtitle="Search Wazuh alerts synced into PostgreSQL, or inspect the live Indexer feed."
        actions={
          <>
            {source === "live" && (
              <Button onClick={live.reload} loading={live.loading && live.settled} icon={<Icon.Refresh size={15} />}>
                Refresh live
              </Button>
            )}
            {source === "stored" && (
              <Button variant="ghost" className="text-muted hover:bg-fail-bg/60 hover:text-fail" icon={<Icon.Trash size={15} />} disabled={total === 0 || deletingAll} onClick={() => setConfirmAll(true)}>
                Delete all
              </Button>
            )}
            <Button variant="primary" icon={<Icon.Sync size={15} />} loading={syncing} onClick={sync}>Sync from Wazuh</Button>
          </>
        }
      />

      <div className="flex flex-wrap items-end justify-between gap-3">
        <Tabs<Source>
          value={source}
          onChange={setSource}
          tabs={[
            { value: "stored", label: "Stored (PostgreSQL)" },
            { value: "live", label: "Live (Wazuh Indexer, 24 h)" },
          ]}
        />
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Alert category filter">
          {ALERT_CATEGORIES.map((c) => {
            const active = category === c.value;
            return (
              <button
                key={c.value}
                type="button"
                aria-pressed={active}
                onClick={() => setCategory(c.value)}
                className={`min-h-8 cursor-pointer rounded-md border px-2.5 text-xs transition-colors duration-150 ${
                  active ? "border-accent/50 bg-accent/15 font-semibold text-fg" : "border-line bg-surface text-muted hover:text-fg"
                }`}
              >
                {c.label} ({activeCounts[c.value]})
              </button>
            );
          })}
        </div>
      </div>

      {source === "stored" ? (
        <Panel>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[2fr_1fr_1fr_1fr_auto]">
            <TextInput label="Search" placeholder="Description, rule ID, endpoint, alert ID" value={q} onChange={(e) => setQ(e.target.value)} />
            <Select<Sev>
              label="Severity"
              value={severity}
              onChange={setSeverity}
              options={[
                { value: "", label: "All severities" },
                { value: "critical", label: "Critical (12+)" },
                { value: "high", label: "High (10–11)" },
                { value: "medium", label: "Medium (7–9)" },
                { value: "low", label: "Low (0–6)" },
              ]}
            />
            <Select
              label="Endpoint"
              value={agentId}
              onChange={setAgentId}
              options={endpointOptions}
            />
            <TextInput label="Rule ID" placeholder="e.g. 5402" value={ruleId} onChange={(e) => setRuleId(e.target.value.trim())} />
            <div className="flex items-end">
              <Button
                variant="ghost"
                disabled={!filtersActive && !q}
                onClick={() => {
                  setCategory("all");
                  setQ("");
                  setSeverity("");
                  setAgentId("");
                  setRuleId("");
                  setParams({}, { replace: true });
                }}
              >
                Clear
              </Button>
            </div>
          </div>

          {category !== "all" && storedPresented.length > 0 && (
            <p className="m-0 text-xs text-muted">
              Category filter narrows the {storedPresented.length} alert{storedPresented.length === 1 ? "" : "s"} loaded on this page. Search and severity filter the full stored dataset ({total} matching).
            </p>
          )}

          {stored.error ? (
            <ErrorState error={stored.error} onRetry={stored.reload} />
          ) : !stored.settled ? (
            <LoadingRows rows={8} />
          ) : storedFiltered.length ? (
            <>
              <Table head={["Timestamp", "Severity", "Event", "Endpoint", "Source IP / User", "AI investigation"]} minWidth="min-w-240">
                {storedFiltered.map(({ alert: a, info }) => {
                  const c = caseByAlert.get(a.alert_id);
                  const who = info.sourceIp !== "Not available" && info.username !== "Not available"
                    ? `${info.sourceIp} · ${info.username}`
                    : info.sourceIp !== "Not available"
                      ? info.sourceIp
                      : info.username;
                  return (
                    <tr
                      key={a.alert_id}
                      className={`${rowButtonClass} ${selected === a.alert_id ? "bg-hover/60" : ""}`}
                      onClick={() => openAlert(a.alert_id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          openAlert(a.alert_id);
                        }
                      }}
                      tabIndex={0}
                    >
                      <td className={`${tdClass} whitespace-nowrap`}>
                        <Mono className="text-muted">{formatDateTime(a.timestamp)}</Mono>
                      </td>
                      <td className={tdClass}>
                        <SeverityBadge level={a.level} />
                      </td>
                      <td className={`${tdClass} max-w-110`}>
                        <div className="flex flex-col gap-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-medium text-fg">{info.title}</span>
                            <Badge>{info.categoryLabel}</Badge>
                          </div>
                          <span className="line-clamp-2 text-xs text-muted">{info.summary}</span>
                        </div>
                      </td>
                      <td className={tdClass}>{info.endpoint}</td>
                      <td className={tdClass}>
                        {who !== "Not available" ? <Mono>{who}</Mono> : <span className="text-xs text-subtle">Not available</span>}
                      </td>
                      <td className={tdClass}>{c ? <RunStatusBadge status={c.status} /> : <span className="text-xs text-subtle">Not investigated</span>}</td>
                    </tr>
                  );
                })}
              </Table>
              <Pagination offset={offset} limit={PAGE} total={total} onChange={setOffset} />
            </>
          ) : filtersActive ? (
            <EmptyState
              title="No alerts match these filters"
              action={category !== "all" && storedPresented.length > 0 ? <Button size="sm" onClick={() => setCategory("all")}>Show all categories</Button> : undefined}
            />
          ) : (
            <EmptyState title="No stored alerts" action={<Button onClick={sync} loading={syncing} icon={<Icon.Sync size={15} />}>Sync from Wazuh</Button>}>
              Pull the latest alerts from the Wazuh Indexer into PostgreSQL to search and investigate them.
            </EmptyState>
          )}
        </Panel>
      ) : (
        <Panel description="Read straight from the Wazuh Indexer on each load (last 24 hours, newest 100). Category filter applies to these loaded events. Investigating a live alert reuses its case if it was submitted before.">
          {live.error ? (
            <ErrorState error={live.error} onRetry={live.reload} />
          ) : !live.settled ? (
            <LoadingRows rows={8} />
          ) : liveFiltered.length ? (
            <Table head={["Timestamp", "Severity", "Event", "Endpoint", "Source IP / User"]} minWidth="min-w-220">
              {liveFiltered.map(({ alert: a, info }) => {
                const who = info.sourceIp !== "Not available" && info.username !== "Not available"
                  ? `${info.sourceIp} · ${info.username}`
                  : info.sourceIp !== "Not available"
                    ? info.sourceIp
                    : info.username;
                return (
                  <tr
                    key={a.id}
                    className={rowButtonClass}
                    onClick={() => setLiveSel(a)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setLiveSel(a);
                      }
                    }}
                    tabIndex={0}
                  >
                    <td className={`${tdClass} whitespace-nowrap`}>
                      <Mono className="text-muted">{formatDateTime(a.timestamp)}</Mono>
                    </td>
                    <td className={tdClass}>
                      <SeverityBadge level={a.rule?.level} />
                    </td>
                    <td className={`${tdClass} max-w-110`}>
                      <div className="flex flex-col gap-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-medium text-fg">{info.title}</span>
                          <Badge>{info.categoryLabel}</Badge>
                        </div>
                        <span className="line-clamp-2 text-xs text-muted">{info.summary}</span>
                      </div>
                    </td>
                    <td className={tdClass}>{info.endpoint}</td>
                    <td className={tdClass}>
                      {who !== "Not available" ? <Mono>{who}</Mono> : <span className="text-xs text-subtle">Not available</span>}
                    </td>
                  </tr>
                );
              })}
            </Table>
          ) : category !== "all" && livePresented.length > 0 ? (
            <EmptyState title="No loaded live alerts in this category" action={<Button size="sm" onClick={() => setCategory("all")}>Show all categories</Button>} />
          ) : (
            <EmptyState title="No alerts in the last 24 hours">The Wazuh Indexer returned no alerts for this window.</EmptyState>
          )}
        </Panel>
      )}

      <StoredAlertDrawer alertId={selected} cases={caseByAlert} onClose={() => openAlert(null)} onSelect={openAlert} onDeleted={() => { stored.reload(); cases.reload(); }} />
      <LiveAlertDrawer alert={liveSel} onClose={() => setLiveSel(null)} />
      <ConfirmDialog open={confirmAll} title="Delete all stored alerts?" busy={deletingAll} confirmLabel={`Delete ${total} alert${total === 1 ? "" : "s"}`} onCancel={() => setConfirmAll(false)} onConfirm={deleteAll}>
        This permanently deletes every synced alert from PostgreSQL, including alerts outside the current filters. Wazuh events and existing investigations are not changed.
      </ConfirmDialog>
    </>
  );
}
