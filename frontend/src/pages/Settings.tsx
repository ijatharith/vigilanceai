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
  TextInput,
} from "../components/ui";
import { api, ApiError, post } from "../lib/api";
import { useApp } from "../lib/appContext";
import type { AgentInfo, IntegrationSettings, ModelInfo, ModelProvider, ServiceCheck } from "../lib/types";
import { useApi } from "../lib/useApi";

type Tab = "integrations" | "agents" | "security" | "about";
type ProviderPayload = { providers: ModelProvider[] };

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

function ModelAssignmentCard({
  agent,
  providers,
  cloudInferenceDisabled,
  catalogVersion,
  onCredentialChanged,
  onSaved,
}: {
  agent: AgentInfo;
  providers: ProviderPayload;
  cloudInferenceDisabled: boolean;
  catalogVersion: number;
  onCredentialChanged: () => void;
  onSaved: () => void;
}) {
  const { notify } = useApp();
  const cloudProviders = [...providers.providers].sort((a, b) => Number(!!b.preferred) - Number(!!a.preferred));
  const savedIsCloud = cloudProviders.some((item) => item.provider_id === agent.provider);
  const defaultProvider = savedIsCloud ? agent.provider : cloudProviders[0]?.provider_id || "nvidia";
  const [provider, setProvider] = useState(defaultProvider);
  const [model, setModel] = useState(savedIsCloud ? agent.model_id || "" : "");
  const [apiKey, setApiKey] = useState("");
  const [credentialReady, setCredentialReady] = useState(
    !!cloudProviders.find((item) => item.provider_id === defaultProvider)?.configured,
  );
  const [credentialBusy, setCredentialBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [probing, setProbing] = useState(false);
  const [forceRefresh, setForceRefresh] = useState(false);
  const catalog = useApi<{ provider_id: string; models: ModelInfo[]; stale: boolean }>(
    credentialReady ? `/ai/providers/${provider}/models${forceRefresh ? "?refresh=true" : ""}` : null,
  );
  const changed = provider !== agent.provider || model !== agent.model_id;
  const refreshModels = () => {
    if (forceRefresh) catalog.reload();
    else setForceRefresh(true);
  };

  useEffect(() => {
    setCredentialReady(!!providers.providers.find((item) => item.provider_id === provider)?.configured);
  }, [provider, providers]);

  useEffect(() => {
    if (catalogVersion > 0 && credentialReady) catalog.reload();
  }, [catalogVersion, credentialReady, catalog.reload]);

  useEffect(() => {
    const models = catalog.data?.models ?? [];
    if (!models.length) return;
    if (models.some((item) => item.model_id === model)) return;
    const preferredModel = providers.providers.find((item) => item.provider_id === provider)?.recommended_models?.[agent.agent_id];
    const picked = preferredModel && models.some((item) => item.model_id === preferredModel) ? preferredModel : models[0]?.model_id ?? "";
    setModel(picked);
  }, [catalog.data, model, provider, providers, agent.agent_id]);

  const chooseProvider = (value: string) => {
    const meta = cloudProviders.find((item) => item.provider_id === value);
    setProvider(value);
    setModel(meta?.recommended_models?.[agent.agent_id] ?? "");
    setApiKey("");
    setForceRefresh(false);
    setCredentialReady(!!meta?.configured);
  };

  const saveCredential = async () => {
    const trimmedKey = apiKey.trim();
    if (!trimmedKey) return;
    const wasConfigured = credentialReady;
    setCredentialBusy(true);
    try {
      const result = await api<{ provider_id: string; configured: boolean; models: ModelInfo[] }>(`/ai/providers/${provider}/credential`, {
        method: "PUT",
        body: JSON.stringify({ api_key: trimmedKey }),
      });
      setApiKey("");
      setCredentialReady(true);
      const preferredModel = cloudProviders.find((item) => item.provider_id === provider)?.recommended_models?.[agent.agent_id];
      const nextModel =
        model && result.data.models.some((item) => item.model_id === model)
          ? model
          : preferredModel && result.data.models.some((item) => item.model_id === preferredModel)
            ? preferredModel
            : (result.data.models[0]?.model_id ?? "");
      setModel(nextModel);
      notify({
        tone: "ok",
        title: wasConfigured ? "Provider key replaced" : "Provider connected",
        body: `${result.data.models.length} models loaded. The API key remains on the server.`,
      });
      onCredentialChanged();
    } catch (error) {
      const err = error as ApiError;
      notify({ tone: "fail", title: "Provider connection failed", body: `${err.message} (${err.code})` });
    } finally {
      setCredentialBusy(false);
    }
  };

  const removeCredential = async () => {
    setCredentialBusy(true);
    try {
      const res = await api<{ provider_id: string; configured: boolean }>(`/ai/providers/${provider}/credential`, { method: "DELETE" });
      setApiKey("");
      setCredentialReady(res.data.configured);
      notify({
        tone: "info",
        title: "UI credential removed",
        body: res.data.configured ? "Provider still falls back to an environment API key in .env." : "Provider key cleared.",
      });
      onCredentialChanged();
    } catch (error) {
      const err = error as ApiError;
      notify({ tone: "fail", title: "Could not remove key", body: `${err.message} (${err.code})` });
    } finally {
      setCredentialBusy(false);
    }
  };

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
      notify({ tone: result.data.capability === "supported" ? "ok" : "info", title: "Capability check finished", body: `Structured tool calling: ${result.data.capability.replaceAll("_", " ")}.` });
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
      {!savedIsCloud && (
        <Notice tone="info" title="Internal offline default active">
          This agent is currently using internal deterministic execution. Connect NVIDIA NIM (preferred) or DeepSeek below and save to assign a cloud model.
        </Notice>
      )}
      <Select
        label="1. Provider"
        value={provider}
        onChange={chooseProvider}
        options={cloudProviders.map((item) => ({
          value: item.provider_id,
          label: `${item.display_name}${item.preferred ? " (preferred)" : ""}${item.configured ? " · connected" : " (key missing)"}`,
        }))}
      />
      <div className="flex flex-wrap items-end gap-2">
        <TextInput label={credentialReady ? "2. API key (enter a new key to replace it)" : "2. API key"} type="password" autoComplete="new-password" value={apiKey} onChange={(event) => setApiKey(event.target.value)} placeholder={credentialReady ? "Configured on server" : "Paste provider API key"} className="min-w-60 flex-1" />
        <Button loading={credentialBusy} disabled={!apiKey.trim()} onClick={saveCredential}>{credentialReady ? "Replace key" : "Connect & load"}</Button>
        {credentialReady && (
          <Button variant="ghost" className="text-muted hover:bg-fail-bg/60 hover:text-fail" disabled={credentialBusy} onClick={removeCredential}>
            Remove UI key
          </Button>
        )}
      </div>
      {!credentialReady ? (
        <Notice title="Connect this provider">Enter its API key. After validation, every model returned by the provider will be listed here.</Notice>
      ) : catalog.error ? (
        <ErrorState error={catalog.error} onRetry={refreshModels} title="Model catalog unavailable" />
      ) : (
        <Select label="3. Model" value={model} onChange={setModel} options={(catalog.data?.models ?? []).map((item) => ({ value: item.model_id, label: item.display_name }))} />
      )}
      {catalog.data?.stale && <Notice tone="warn" title="Using cached catalog">The provider could not be reached, so the last successful model list is shown.</Notice>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="primary" loading={saving} disabled={!credentialReady || !model || saving || !changed} onClick={save}>4. Save assignment</Button>
        <Button
          size="sm"
          loading={probing}
          disabled={saving || probing || !model || changed || !savedIsCloud || cloudInferenceDisabled}
          title={cloudInferenceDisabled ? "Blocked while VIGIL_CLOUD_EGRESS_MODE=disabled" : undefined}
          onClick={probe}
        >
          Test saved model
        </Button>
        <Button size="sm" variant="ghost" disabled={catalog.loading || !credentialReady} onClick={refreshModels} icon={<Icon.Refresh size={14} />}>Refresh models</Button>
      </div>
      {changed && <span className="text-[11px] text-subtle">Save this assignment before testing it. New agent runs read the latest saved assignment.</span>}
      {!changed && cloudInferenceDisabled && savedIsCloud && (
        <span className="text-[11px] text-subtle">Capability checks are disabled while VIGIL_CLOUD_EGRESS_MODE=disabled; saved credentials and assignments remain stored on the server.</span>
      )}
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
  const [catalogVersion, setCatalogVersion] = useState(0);
  const { health, healthLoading, reloadHealth } = useApp();
  const cfg = useApi<IntegrationSettings>("/settings/integrations");
  const agents = useApi<{ agents: AgentInfo[] }>(tab === "agents" ? "/ai/agents" : null);
  const providers = useApi<ProviderPayload>(tab === "agents" ? "/ai/providers" : null);
  const c = cfg.data;
  const sv = health?.services;
  const cloudEgressMode = typeof sv?.vigil_agents.detail.cloud_egress_mode === "string" ? sv.vigil_agents.detail.cloud_egress_mode : undefined;
  const cloudInferenceDisabled = cloudEgressMode === "disabled";
  const refresh = () => { reloadHealth(); cfg.reload(); agents.reload(); providers.reload(); };

  return (
    <>
      <PageHeader title="Settings" subtitle="Connect services and choose the cloud model used by each AI specialist. Secrets remain on the server." actions={<Button onClick={refresh} loading={healthLoading || cfg.loading || agents.loading || providers.loading} icon={<Icon.Refresh size={15} />}>Recheck connections</Button>} />
      <Tabs<Tab> value={tab} onChange={setTab} tabs={[{ value: "integrations", label: "Integrations" }, { value: "agents", label: "AI models" }, { value: "security", label: "Security" }, { value: "about", label: "About" }]} />

      {tab === "integrations" && (cfg.error ? <ErrorState error={cfg.error} onRetry={cfg.reload} /> : !c ? <LoadingRows rows={6} /> : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <IntegrationCard title="Wazuh Manager" check={sv?.wazuh_manager} env="WAZUH_API_*"><KeyValue items={[["Address", <Mono>{c.wazuh_manager.url ?? "Not set"}</Mono>], ["Credentials", <Secret ok={c.wazuh_manager.username_configured && c.wazuh_manager.password_configured} />], ["Purpose", "Endpoint enrollment, status, configuration and active response"]]} /></IntegrationCard>
          <IntegrationCard title="Wazuh Indexer" check={sv?.wazuh_indexer} env="WAZUH_INDEXER_*"><KeyValue items={[["Address", <Mono>{c.wazuh_indexer.url ?? "Not set"}</Mono>], ["Credentials", <Secret ok={c.wazuh_indexer.username_configured && c.wazuh_indexer.password_configured} />], ["Purpose", "Alerts, vulnerability state and endpoint inventory"]]} /></IntegrationCard>
          <IntegrationCard title="AI agent service" check={sv?.vigil_agents} env="VIGIL_AGENTS_*"><KeyValue items={[["Address", <Mono>{c.vigil_agents.url ?? "Not set"}</Mono>], ["Internal token", <Secret ok={c.vigil_agents.token_configured} />], ["Evidence mode", String(sv?.vigil_agents.detail.connector_mode ?? "Unknown")], ["Cloud egress", cloudEgressMode ?? "Unknown"]]} /></IntegrationCard>
          <IntegrationCard title="PostgreSQL" check={sv?.database} env="DATABASE_URL"><KeyValue items={[["Connection", <Mono>{c.database.url ?? "Not set"}</Mono>], ["Stores", "Alerts, cases, model assignments, agent evidence, response approvals and audit history"]]} /></IntegrationCard>
          <IntegrationCard title="n8n response workflow" check={sv?.n8n} env="N8N_*"><KeyValue items={[["Configured", c.soar.n8n_configured ? "Yes" : "No"], ["Execution mode", c.soar.dry_run ? <Badge tone="warn">Dry run</Badge> : <Badge tone="ok">Live adapters enabled</Badge>], ["Safety", "Only approved, allowlisted requests are dispatched"]]} /><p className="m-0 text-[13px] text-muted">{c.soar.note}</p></IntegrationCard>
          <Panel title="Cloud model credentials" aside={<SourceTag kind="cached">Server-side only</SourceTag>}><p className="m-0 text-[13px] text-muted">Open the AI models tab, choose a provider, and enter its API key (or set keys in <Mono>.env</Mono>). Keys are write-only, stored in the protected agents configuration volume, and never returned to the browser.</p></Panel>
        </div>
      ))}

      {tab === "agents" && (
        <Panel title="Model assignments" description="Each agent can use a different provider and model. Changes apply to new runs; existing reports keep their original model record.">
          {cloudInferenceDisabled && (
            <Notice tone="warn" title="Cloud inference disabled by server privacy policy">
              API key configuration, model catalog loading, and saving assignments work normally. Capability checks (Test saved model) and cloud alert investigations are blocked while <Mono>VIGIL_CLOUD_EGRESS_MODE=disabled</Mono> so real telemetry is never sent externally.
            </Notice>
          )}
          {agents.error ? <ErrorState error={agents.error} onRetry={agents.reload} title="AI service unavailable" /> : providers.error ? <ErrorState error={providers.error} onRetry={providers.reload} title="Provider settings unavailable" /> : !agents.data || !providers.data ? <LoadingRows rows={4} /> : (
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              {agents.data.agents.map((agent) => (
                <ModelAssignmentCard
                  key={`${agent.agent_id}-${agent.provider}-${agent.model_id}`}
                  agent={agent}
                  providers={providers.data!}
                  cloudInferenceDisabled={cloudInferenceDisabled}
                  catalogVersion={catalogVersion}
                  onCredentialChanged={() => {
                    setCatalogVersion((v) => v + 1);
                    agents.reload();
                    providers.reload();
                  }}
                  onSaved={() => {
                    agents.reload();
                    providers.reload();
                  }}
                />
              ))}
            </div>
          )}
        </Panel>
      )}

      {tab === "security" && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <Panel title="Deployment boundary"><Notice tone="warn" title="Local operator deployment">The application API and administration services are bound to localhost by Docker. Put an identity-aware reverse proxy in front before allowing remote users.</Notice></Panel>
          <Panel title="Enforced safeguards"><KeyValue items={[["AI tools", "Read-only and scope bounded"], ["Response", "Human approval plus an action allowlist"], ["Default execution", "Dry run"], ["Audit", "Append-only application events"], ["Secrets", "Write-only server storage; never returned to the UI"]]} /></Panel>
        </div>
      )}

      {tab === "about" && <Panel title="About Vigilance"><KeyValue items={[["Version", <Mono>{c?.version ?? "0.2.0"}</Mono>], ["Purpose", "AI-assisted security monitoring and response on top of Wazuh"], ["Data path", "Wazuh to Vigilance to evidence-grounded agents to analyst review to approved n8n response"], ["Agent roles", "Orchestrator, Triage, Malware and Threat Hunter"], ["Safety", "AI never directly calls n8n or executes endpoint changes"]]} /></Panel>}
    </>
  );
}
