import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { ActivityChart, SeverityDistribution, SeverityLegend } from "../components/charts";
import { Icon } from "../components/icons";
import {
  AssessmentBadge,
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Kpi,
  LoadingRows,
  Mono,
  PageHeader,
  Panel,
  RunStatusBadge,
  SeverityBadge,
  Table,
  rowButtonClass,
  tdClass,
} from "../components/ui";
import { useApp } from "../lib/appContext";
import { formatDateTime } from "../lib/format";
import type { CaseRow, DashboardStats, StoredAlert, WazuhAgentsResponse } from "../lib/types";
import { useApi } from "../lib/useApi";

export default function Overview() {
  const navigate = useNavigate();
  const { reloadStats } = useApp();
  const stats = useApi<DashboardStats>("/dashboard/stats", { interval: 60_000 });
  const recent = useApi<StoredAlert[]>("/alerts/stored?limit=6");
  const cases = useApi<CaseRow[]>("/ai/investigations?limit=6", { interval: 15_000 });
  const agents = useApi<WazuhAgentsResponse>("/wazuh/agents?limit=500", { interval: 60_000 });
  const [table, setTable] = useState(false);

  const s = stats.data;
  const endpointItems = agents.data?.data.affected_items ?? [];
  const activeEndpoints = endpointItems.filter((a) => a.status === "active").length;

  const refresh = () => {
    stats.reload();
    recent.reload();
    cases.reload();
    agents.reload();
    reloadStats();
  };

  return (
    <>
      <PageHeader
        title="Overview"
        subtitle="Security posture across synced Wazuh alerts, VIGIL investigations and monitored endpoints."
        actions={
          <Button onClick={refresh} icon={<Icon.Refresh size={15} />} loading={(stats.loading || recent.loading || cases.loading || agents.loading) && stats.settled}>
            Refresh
          </Button>
        }
      />

      {stats.error && <ErrorState error={stats.error} onRetry={stats.reload} />}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Kpi label="Stored alerts" value={s?.total_alerts ?? "—"} loading={!stats.settled} sub="Synced into PostgreSQL" to="/alerts" />
        <Kpi label="Critical (L12+)" value={s?.critical_alerts ?? "—"} loading={!stats.settled} tone={s?.critical_alerts ? "critical" : undefined} sub="Wazuh level ≥ 12" to="/alerts?severity=critical" />
        <Kpi label="Running" value={s?.investigations.active ?? "—"} loading={!stats.settled} sub="Queued or active" to="/incidents" />
        <Kpi label="Completed" value={s?.investigations.completed ?? "—"} loading={!stats.settled} sub={s ? `${s.investigations.failed} failed` : undefined} to="/incidents" />
        <Kpi
          label="Endpoints"
          value={agents.error ? "N/A" : agents.data ? `${activeEndpoints}/${endpointItems.length}` : "—"}
          loading={!agents.settled}
          sub={agents.error ? "Wazuh Manager unavailable" : "Wazuh agents active"}
          to="/endpoints"
        />
        <Kpi label="Awaiting review" value={s?.investigations.awaiting_review ?? "—"} loading={!stats.settled} tone={s?.investigations.awaiting_review ? "warn" : undefined} sub="Needs analyst decision" to="/incidents" />
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <Panel
          className="xl:col-span-7"
          title="Alert activity"
          description={
            s?.activity.window_end
              ? `Stored alerts per hour for the 24 h ending ${formatDateTime(s.activity.window_end)} (the newest stored alert), not the current time.`
              : "Stored alerts per hour."
          }
          aside={
            <button type="button" onClick={() => setTable((t) => !t)} className="cursor-pointer border-0 bg-transparent text-xs text-accent hover:underline">
              {table ? "Show chart" : "Show table"}
            </button>
          }
        >
          {!stats.settled ? (
            <LoadingRows rows={4} />
          ) : s && s.activity.buckets.length ? (
            <>
              <SeverityLegend />
              <ActivityChart buckets={s.activity.buckets} showTable={table} />
            </>
          ) : (
            <EmptyState title="No stored alerts" action={<Link to="/alerts" className="text-[13px] text-accent">Sync alerts from Wazuh →</Link>}>
              Alerts appear here after they are synced from the Wazuh Indexer into PostgreSQL.
            </EmptyState>
          )}
        </Panel>

        <Panel className="xl:col-span-5" title="Severity distribution" description="All stored alerts, grouped by Wazuh rule level.">
          {!stats.settled ? (
            <LoadingRows rows={4} />
          ) : s ? (
            <>
              <SeverityDistribution counts={{ critical: s.critical_alerts, high: s.high_alerts, medium: s.medium_alerts, low: s.low_alerts }} />
              {s.top_rules.length > 0 && (
                <div className="mt-2 flex flex-col gap-2 border-t border-line pt-3">
                  <span className="text-xs font-medium text-muted">Most frequent rules</span>
                  {s.top_rules.map((r) => (
                    <Link key={`${r.rule_id}-${r.description}`} to={`/alerts?rule_id=${r.rule_id ?? ""}`} className="flex items-center justify-between gap-3 text-[13px] text-fg no-underline hover:text-accent">
                      <span className="truncate">
                        <Mono className="text-muted">{r.rule_id}</Mono> {r.description}
                      </span>
                      <span className="tabular-nums text-muted">{r.count}</span>
                    </Link>
                  ))}
                </div>
              )}
            </>
          ) : null}
        </Panel>
      </div>

      <div className="grid grid-cols-1 gap-5">
        <Panel title="Recent alerts" aside={<Link to="/alerts" className="text-accent">View all →</Link>}>
          {recent.error ? (
            <ErrorState error={recent.error} onRetry={recent.reload} />
          ) : !recent.settled ? (
            <LoadingRows />
          ) : recent.data?.length ? (
            <Table head={["Time", "Severity", "Rule", "Endpoint"]} minWidth="min-w-140">
              {recent.data.map((a) => (
                <tr
                  key={a.alert_id}
                  tabIndex={0}
                  className={rowButtonClass}
                  onClick={() => navigate(`/alerts?alert=${encodeURIComponent(a.alert_id)}`)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      navigate(`/alerts?alert=${encodeURIComponent(a.alert_id)}`);
                    }
                  }}
                >
                  <td className={`${tdClass} whitespace-nowrap text-muted`}>{formatDateTime(a.timestamp)}</td>
                  <td className={tdClass}>
                    <SeverityBadge level={a.level} />
                  </td>
                  <td className={tdClass}>
                    <span className="line-clamp-1">{a.rule_description}</span>
                  </td>
                  <td className={tdClass}>{a.agent_name ?? "—"}</td>
                </tr>
              ))}
            </Table>
          ) : (
            <EmptyState title="No stored alerts yet" />
          )}
        </Panel>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <Panel title="Investigations" aside={<Link to="/incidents" className="text-accent">All incidents →</Link>}>
          {cases.error ? (
            <ErrorState error={cases.error} onRetry={cases.reload} />
          ) : !cases.settled ? (
            <LoadingRows rows={3} />
          ) : cases.data?.length ? (
            <ul className="m-0 flex list-none flex-col gap-1 p-0">
              {cases.data.map((c) => (
                <li key={c.case_id}>
                  <Link to={`/incidents/${c.case_id}`} className="flex flex-wrap items-center gap-2.5 rounded-lg px-2 py-2 text-fg no-underline hover:bg-hover/50">
                    <Mono className="text-accent">{c.case_id}</Mono>
                    <span className="min-w-0 flex-1 truncate text-[13px]">{c.alert_summary ?? "Manual alert"}</span>
                    <RunStatusBadge status={c.status} />
                    <AssessmentBadge value={c.security_assessment} />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title="No investigations yet" action={<Link to="/ai-analyst" className="text-[13px] text-accent">Open AI Analyst →</Link>}>
              Start one from an alert's detail panel or from the AI Analyst workspace.
            </EmptyState>
          )}
          {cases.meta.agents_reachable === false && <Badge tone="warn">Agents service unreachable · statuses may be stale</Badge>}
        </Panel>

        <Panel title="Endpoint health" aside={<Link to="/endpoints" className="text-accent">All endpoints →</Link>}>
          {agents.error ? (
            <ErrorState error={agents.error} onRetry={agents.reload} />
          ) : !agents.settled ? (
            <LoadingRows rows={3} />
          ) : endpointItems.length ? (
            <ul className="m-0 flex list-none flex-col gap-1 p-0">
              {endpointItems.slice(0, 6).map((a) => {
                const count = s?.alerts_by_agent.find((x) => x.agent_id === a.id)?.count ?? 0;
                return (
                  <li key={a.id}>
                    <Link to={`/alerts?agent_id=${encodeURIComponent(a.id)}`} className="flex flex-wrap items-center gap-2.5 rounded-lg px-2 py-2 text-[13px] text-fg no-underline transition-colors duration-150 hover:bg-hover/50">
                      <span className={`size-2 rounded-full ${a.status === "active" ? "bg-ok" : a.status === "disconnected" ? "bg-fail" : "bg-subtle"}`} aria-hidden="true" />
                      <span className="font-medium">{a.name}</span>
                      <Mono className="text-muted">{a.id}</Mono>
                      <span className="text-xs text-muted">{a.status.replace("_", " ")}</span>
                      <span className="ml-auto tabular-nums text-xs text-muted">{count} stored alerts</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : (
            <EmptyState title="No Wazuh agents registered" />
          )}
        </Panel>
      </div>
    </>
  );
}
