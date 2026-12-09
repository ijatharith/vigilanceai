# Vigilance AI

Vigilance is a local-first, AI-assisted security operations platform built around Wazuh. It collects and preserves Wazuh alerts, runs evidence-grounded specialist investigations, gives analysts a clear case workflow, and sends only explicitly approved response requests to n8n.

## What runs

One Docker Compose project starts:

- `frontend`: React analyst dashboard at `http://localhost:8080`
- `backend`: FastAPI policy and integration API at `http://localhost:8000/docs`
- `postgres`: one PostgreSQL server for Vigilance, the isolated `agents` schema, and n8n's own database
- `agents-api`: authenticated investigation API
- `agents-worker`: durable LangGraph investigation worker
- `n8n`: approval-gated response workflow at `http://localhost:5678`
- `wazuh.manager`: endpoint enrollment, analysis, rules and manager API
- `wazuh.indexer`: alert, vulnerability and inventory storage
- `wazuh.dashboard`: native Wazuh interface at `https://localhost:8443`

The Wazuh manager API is available to the host at `https://localhost:55200`. Port
`55200` avoids a Windows reserved-port range on this workstation; services inside
Docker continue to use Wazuh's standard port `55000`.

Wazuh is correctly split into manager, indexer and dashboard containers. They are separate products with different storage and runtime responsibilities, so combining them would make upgrades and failure recovery harder.

## Start

Requirements: Docker Desktop with at least 8 GB RAM and 50 GB free disk. Wazuh also requires `vm.max_map_count=262144` in the Docker/WSL2 Linux kernel.

1. Copy `.env.example` to `.env`.
2. Replace every `CHANGE_ME` value with a long random secret.
3. Keep `N8N_DRY_RUN=true` until real response adapters and organizational approval are ready.
4. Start the platform:

```powershell
docker compose up --build -d
docker compose ps
```

The first start downloads large Wazuh images and generates the internal TLS certificates. It can take several minutes. The Compose health checks show when the services are ready.

`wazuh-certs` is an initialization job rather than a server. After it generates
or validates the shared certificates, `docker compose ps -a` should show it as
`Exited (0)`; that is the expected successful state.

Do not expose this development deployment to a network without an identity-aware reverse proxy, trusted certificates, rotated Wazuh demo credentials, and a reviewed retention policy.

## Investigation architecture

All four agents use the same lifecycle: typed request, scoped context, bounded tool registry, provider adapter, evidence validation, PostgreSQL persistence and typed result.

| Agent | Responsibility | Main tools |
| --- | --- | --- |
| Orchestrator | Select only the specialists needed and synthesize their results | Delegate Triage, Malware or Hunter; read case evidence and specialist results |
| Triage | Validate the alert and surrounding identity/session sequence | Wazuh endpoint context, authentication events, sessions and nearby events |
| Malware | Safely investigate files and indicators | Static metadata, Wazuh indicator search, endpoint vulnerabilities, selective VirusTotal hash lookup |
| Hunter | Test a bounded cross-host hypothesis | Authentication trends, indicator correlation, event timeline and endpoint inventory |

The worker uses LangGraph for explicit prepare and investigate stages. Specialist reasoning stays in small typed agent classes. Agents are read-only, cannot call n8n, and cannot execute endpoint changes.

### Cloud models

Configure provider API keys only in `.env`. From **Settings > AI models**, an administrator can choose a different provider and model for Orchestrator, Triage, Malware and Hunter, and test structured tool-calling support. The browser receives only `configured: true/false`, never a key.

Supported OpenAI-compatible providers are NVIDIA NIM, DeepSeek, OpenAI and OpenRouter. Offline deterministic mode remains available for a no-cloud demonstration.

### VirusTotal policy

Vigilance never uploads a file to VirusTotal. A hash lookup is permitted only when:

- the case contains a valid MD5, SHA-1 or SHA-256 value;
- Wazuh or local evidence contains a malware-specific detection, or a high-severity file alert; and
- the result is not already present in the seven-day PostgreSQL cache.

This reduces false-positive enrichment and protects limited API quotas. VirusTotal results are supporting reputation evidence, not proof that a file is malicious.

## Analyst case lifecycle

The AI job status and the human case status are deliberately separate.

`New -> Triage -> Investigating -> Awaiting review -> Resolved -> Closed`

Resolving or closing a case does not delete or edit the source Wazuh alert. Wazuh retains that event according to its index retention policy; Vigilance retains the analyst's disposition, resolution summary and audit history in PostgreSQL.

## n8n response workflow

The backend owns policy, allowlists, idempotency, approval and audit. n8n is only the executor.

1. An analyst creates a response request from an existing case.
2. A human approves or rejects it in the website.
3. The backend sends an approved, allowlisted request to n8n with an internal bearer token.
4. n8n validates the request and calls the authenticated backend completion endpoint.
5. The website shows the decision and execution result.

The included workflow supports `document_finding`, `isolate_endpoint`, `block_ip`, `disable_user` and `collect_forensics`, but deliberately blocks live adapters while dry-run mode is enabled. This is a complete safe workflow path, not permission to mutate endpoints without environment-specific controls.

## Repository layout

```text
backend/                 FastAPI policy and integration service
frontend/                React analyst dashboard
agents/vigil-agents/     Multi-agent investigation service and worker
infra/n8n/               Imported response workflow
infra/postgres/          Database initialization
infra/wazuh/             Wazuh TLS, Active Response and testbed configuration
compose.yaml             Complete local all-in-one deployment
compose.remote.yaml      Active remote-lab deployment (used by VM101 and infra/soar-deploy.sh)
docker-compose.yml       Legacy single-host Compose file (kept for reference only; do not use for VM101)
context.md/              Historical project notes; code and this README are authoritative
```

## Verification

```powershell
docker compose --env-file .env.example config
python -m pytest agents/vigil-agents/tests
npm --prefix frontend run build
```

The Wazuh configuration follows the official single-node Docker layout for version 4.14.10. Review the [Wazuh Docker requirements](https://documentation.wazuh.com/current/deployment-options/docker/wazuh-container.html) before deployment.
