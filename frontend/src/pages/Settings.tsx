import { useEffect, useState, type ReactNode } from "react";
import { Icon } from "../components/icons";
import {
  Badge,
  Button,
  ErrorState,
  KeyValue,
  LoadingRows,
  Mono,
  Notice,
  PageHeader,
  Panel,
  Select,
  SERVICE_LABEL,
  ServiceDot,
  SourceTag,
  Tabs,
} from "../components/ui";
import { api, ApiError, post } from "../lib/api";
import { useApp } from "../lib/appContext";
import type { AgentInfo, IntegrationSettings, ModelInfo, ModelProvider, ServiceCheck } from "../lib/types";
import { useApi } from "../lib/useApi";

type Tab = "integrations" | "agents" | "security" | "about";
type ProviderPayload = { providers: ModelProvider[]; offline: ModelProvider & { models: ModelInfo[] } };

const Secret = ({ ok }: { ok: boolean }) => (ok ? <span className="font-mono tracking-widest text-muted">********</span> : <Badge tone="warn">Missing</Badge>);

function IntegrationCard({ title, check, children, env }: { title: string; check?: ServiceCheck; children: ReactNode; env: string }) {
  const status = check?.status ?? "unknown";
  return (
    <Panel title={title} aside={<span className="flex items-center gap-1.5"><ServiceDot status={status} /> {SERVICE_LABEL[status]}{check?.latency_ms !== null && check?.status === "connected" ? ` · ${check.latency_ms} ms` : ""}</span>}>
      {children}
      {check && check.status !== "connected" && <p className="m-0 text-xs text-fail">{check.message}</p>}
      <span className="text-[11px] text-subtle">Server configuration: <Mono>{env}</Mono></span>
    </Panel>
  );
}

function ModelAssignmentCard({ agent, providers, onSaved }: { agent: AgentInfo; providers: ProviderPayload; onSaved: () => void }) {
  const { notify } = useApp();
  const allProviders = [providers.offline, ...providers.providers];
  const [provider, setProvider] = useState(agent.provider || "offline");
  const [model, setModel] = useState(agent.model_id || "");
  const [saving, setSaving] = useState(false);
  const [probing, setProbing] = useState(false);
  const catalog = useApi<{ provider_id: string; models: ModelInfo[]; stale: boolean }>(`/ai/providers/${provider}/models`);
  const selectedProvider = allProviders.find((item) => item.provider_id === provider);
  const changed = provider !== agent.provider || model !== agent.model_id;

  useEffect(() => {
    setProvider(agent.provider || "offline");
    setModel(agent.model_id || "");
  }, [agent.provider, agent.model_id]);

  useEffect(() => {
    const models = catalog.data?.models ?? [];
    if (!models.some((item) => item.model_id === model)) setModel(models[0]?.model_id ?? "");
  }, [catalog.data, model]);

  const save = async () => {
    setSaving(true);
    try {
      await api(`/ai/agents/${agent.agent_id}/model`, { method: "PUT", body: JSON.stringify({ provider, model_id: model }) });
      notify({ tone: "ok", title: `${agent.display_name} model updated`, body: `${provider} · ${model}` });
      onSaved();
    } catch (error) {
      const err = error as ApiError;
      notify({ tone: "fail", title: "Model was not changed", body: `${err.message} (${err.code})` });
    } finally {
      setSaving(false);
    }
  };

  const probe = async () => {
    setProbing(true);
    try {
      const result = await post<{ capability: string }>(`/ai/agents/${agent.agent_id}/model/probe`);
      notify({ tone: result.data.capability === "supported" || result.data.capability === "not_applicable" ? "ok" : "info", title: "Capability check finished", body: `Structured tool calling: ${result.data.capability.replaceAll("_", " ")}.` });
    } catch (error) {
      const err = error as ApiError;
      notify({ tone: "fail", title: "Capability check failed", body: `${err.message} (${err.code})` });
    } finally {
      setProbing(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-line p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="m-0 text-[14px] font-semibold">{agent.display_name}</h3>
          <p className="m-0 mt-1 text-xs text-muted">{agent.purpose}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge tone={changed ? "warn" : "ok"}>{changed ? "Unsaved selection" : "Saved"}</Badge>
          {agent.agent_id === "orchestrator" && <Badge tone="primary">Coordinates specialists</Badge>}
        </div>
      </div>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <Select label="Provider" value={provider} onChange={(value) => { setProvider(value); setModel(""); }} options={allProviders.map((item) => ({ value: item.provider_id, label: `${item.display_name}${item.configured ? "" : " (key missing)"}` }))} />
        <Select label="Model" value={model} onChange={setModel} options={(catalog.data?.models ?? []).map((item) => ({ value: item.model_id, label: item.display_name }))} />
      </div>
      {catalog.error && <ErrorState error={catalog.error} onRetry={catalog.reload} title="Model catalog unavailable" />}
      {catalog.data?.stale && <Notice tone="warn" title="Using cached catalog">The provider could not be reached, so the last successful model list is shown.</Notice>}
      {selectedProvider && !selectedProvider.configured && provider !== "offline" && <Notice tone="warn" title="Provider key missing">Configure this provider's server-side API key before assigning its models.</Notice>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="primary" loading={saving} disabled={!model || saving || !changed || selectedProvider?.configured === false} onClick={save}>Save assignment</Button>
        <Button size="sm" loading={probing} disabled={saving || probing || !model || changed} onClick={probe}>Test saved model</Button>
        <Button size="sm" variant="ghost" disabled={catalog.loading} onClick={catalog.reload} icon={<Icon.Refresh size={14} />}>Refresh models</Button>
      </div>
      {changed && <span className="text-[11px] text-subtle">Save this assignment before testing it. New agent runs read the latest saved assignment.</span>}
      <details className="text-xs text-muted">
        <summary className="cursor-pointer">Tools and skills</summary>
        <div className="mt-2 flex flex-wrap gap-1">{agent.tools.map((tool) => <Badge key={tool}>{tool}</Badge>)}</div>
        <p className="mb-0">Skills: {agent.skills.join(", ") || "None"}</p>
      </details>
    </div>
  );
}

export default function Settings() {
  const [tab, setTab] = useState<Tab>("integrations");
  const { health, reloadHealth } = useApp();
  const cfg = useApi<IntegrationSettings>("/settings/integrations");
  const agents = useApi<{ agents: AgentInfo[] }>(tab === "agents" ? "/ai/agents" : null);
  const providers = useApi<ProviderPayload>(tab === "agents" ? "/ai/providers" : null);
  const c = cfg.data;
  const sv = health?.services;

  return (
    <>
      <PageHeader title="Settings" subtitle="Connect services and choose the cloud model used by each AI specialist. Secrets remain on the server." actions={<Button onClick={() => { reloadHealth(); cfg.reload(); }} icon={<Icon.Refresh size={15} />}>Recheck connections</Button>} />
      <Tabs<Tab> value={tab} onChange={setTab} tabs={[{ value: "integrations", label: "Integrations" }, { value: "agents", label: "AI models" }, { value: "security", label: "Security" }, { value: "about", label: "About" }]} />

      {tab === "integrations" && (cfg.error ? <ErrorState error={cfg.error} onRetry={cfg.reload} /> : !c ? <LoadingRows rows={6} /> : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <IntegrationCard title="Wazuh Manager" check={sv?.wazuh_manager} env="WAZUH_API_*"><KeyValue items={[["Address", <Mono>{c.wazuh_manager.url ?? "Not set"}</Mono>], ["Credentials", <Secret ok={c.wazuh_manager.username_configured && c.wazuh_manager.password_configured} />], ["Purpose", "Endpoint enrollment, status, configuration and active response"]]} /></IntegrationCard>
          <IntegrationCard title="Wazuh Indexer" check={sv?.wazuh_indexer} env="WAZUH_INDEXER_*"><KeyValue items={[["Address", <Mono>{c.wazuh_indexer.url ?? "Not set"}</Mono>], ["Credentials", <Secret ok={c.wazuh_indexer.username_configured && c.wazuh_indexer.password_configured} />], ["Purpose", "Alerts, vulnerability state and endpoint inventory"]]} /></IntegrationCard>
          <IntegrationCard title="AI agent service" check={sv?.vigil_agents} env="VIGIL_AGENTS_*"><KeyValue items={[["Address", <Mono>{c.vigil_agents.url ?? "Not set"}</Mono>], ["Internal token", <Secret ok={c.vigil_agents.token_configured} />], ["Evidence mode", String(sv?.vigil_agents.detail.connector_mode ?? "Unknown")]]} /></IntegrationCard>
          <IntegrationCard title="PostgreSQL" check={sv?.database} env="DATABASE_URL"><KeyValue items={[["Connection", <Mono>{c.database.url ?? "Not set"}</Mono>], ["Stores", "Alerts, cases, model assignments, agent evidence, response approvals and audit history"]]} /></IntegrationCard>
          <IntegrationCard title="n8n response workflow" check={sv?.n8n} env="N8N_*"><KeyValue items={[["Configured", c.soar.n8n_configured ? "Yes" : "No"], ["Execution mode", c.soar.dry_run ? <Badge tone="warn">Dry run</Badge> : <Badge tone="ok">Live adapters enabled</Badge>], ["Safety", "Only approved, allowlisted requests are dispatched"]]} /><p className="m-0 text-[13px] text-muted">{c.soar.note}</p></IntegrationCard>
          <Panel title="Cloud model credentials" aside={<SourceTag kind="cached">Environment only</SourceTag>}><p className="m-0 text-[13px] text-muted">Set only the provider keys you use in the root <Mono>.env</Mono>. The website can select models but cannot read, replace, or reveal API keys.</p></Panel>
        </div>
      ))}

      {tab === "agents" && (
        <Panel title="Model assignments" description="Each agent can use a different provider and model. Changes apply to new runs; existing reports keep their original model record.">
          {agents.error ? <ErrorState error={agents.error} onRetry={agents.reload} title="AI service unavailable" /> : providers.error ? <ErrorState error={providers.error} onRetry={providers.reload} title="Provider settings unavailable" /> : !agents.data || !providers.data ? <LoadingRows rows={4} /> : (
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">{agents.data.agents.map((agent) => <ModelAssignmentCard key={`${agent.agent_id}-${agent.provider}-${agent.model_id}`} agent={agent} providers={providers.data!} onSaved={agents.reload} />)}</div>
          )}
        </Panel>
      )}

      {tab === "security" && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <Panel title="Deployment boundary"><Notice tone="warn" title="Local operator deployment">The application API and administration services are bound to localhost by Docker. Put an identity-aware reverse proxy in front before allowing remote users.</Notice></Panel>
          <Panel title="Enforced safeguards"><KeyValue items={[["AI tools", "Read-only and scope bounded"], ["Response", "Human approval plus an action allowlist"], ["Default execution", "Dry run"], ["Audit", "Append-only application events"], ["Secrets", "Server environment only"]]} /></Panel>
        </div>
      )}

      {tab === "about" && <Panel title="About Vigilance"><KeyValue items={[["Version", <Mono>{c?.version ?? "0.2.0"}</Mono>], ["Purpose", "AI-assisted security monitoring and response on top of Wazuh"], ["Data path", "Wazuh to Vigilance to evidence-grounded agents to analyst review to approved n8n response"], ["Agent roles", "Orchestrator, Triage, Malware and Threat Hunter"], ["Safety", "AI never directly calls n8n or executes endpoint changes"]]} /></Panel>}
    </>
  );
}
