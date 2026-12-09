# VIGILANCE AI — Master System Intelligence & Technical Handoff

> **Packaging Note (Section 25 Consolidation):** Per explicit user instruction (`"kasi .md file, aku nak pass blik ke chatgpt, satu je file .md"`), the 13-document package originally described in Section 25 has been consolidated into this **single, self-contained UTF-8 Markdown master document**. Every subsystem, inventory count, API catalog, ERD, Mermaid diagram, security finding, test catalog, academic traceability matrix, and open-question register is included in full below so another AI assistant or engineer can understand, maintain, and evaluate Vigilance AI without repository access.

---

## Audit Metadata & Evidence Standard

| Field | Value / Observation |
|---|---|
| **Audit Timestamp** | `2026-12-09 18:02 +08:00` |
| **Audit Scope & Mode** | Strictly read-only inspection of repository sources, Git object trees, and read-only authorized VM101 API/container metadata; zero application code, config, Git state, or database rows modified. |
| **Local Workspace (`main`)** | `1570d199ad2db7de62aa40ffc0442a7cae52b95b` (`2026-12-07 20:04:09 +0800`, 218 tracked files). Working tree clean except pre-existing untracked `ANTIGRAVITY_PROJECT_HANDOFF.md` and gitignored `.env`. |
| **Cached Remote-Tracking (`origin/main`)** | `a5aa90b9d9303a14ae50e1bc0011ef2822ac3418` (`2026-12-08 09:40:39 +0800`, 246 tracked files, 8 commits ahead of local `main`). Not re-fetched during this audit; reflects cached remote ref already present locally. |
| **Deployed VM101 (`/home/docker/vigilance`)** | `32beb11e3e052242c0212158a7baaf630375b276` (`VERIFIED IN RUNTIME` via authorized read-only Tailscale SSH on `2026-12-09`; 1 commit behind `origin/main` `a5aa90b`; pre-existing untracked `compose.remote.yaml.pre-frontend-origin-20261127`). |
| **Primary Audited Source Revision** | `origin/main` (`a5aa90b9d9303a14ae50e1bc0011ef2822ac3418`), inspected via read-only `git show` / `git diff` alongside local `1570d19`. |

### Evidence Labels Used Throughout
- `VERIFIED IN SOURCE`: Directly read in repository source files at `a5aa90b` / `1570d19`.
- `VERIFIED IN RUNTIME`: Directly observed on live VM101 containers/APIs on `2026-12-09`.
- `VERIFIED BY AUDIT TEST`: Executed directly in an isolated, non-mutating check during this audit (none executed for unit suites in this read-only documentation pass; build/runtime checks explicitly scoped).
- `VERIFIED BY EXISTING TEST RECORD`: Recorded in prior session/commit logs (`42a500f`, `f00650d`, `1570d19`), not re-executed during this audit.
- `DOCUMENTED BUT NOT VERIFIED`: Present in docs/writeups/specs without runtime or test execution verification in this audit.
- `PARTIALLY IMPLEMENTED`, `PLANNED`, `DEPRECATED`, `INFERRED`, `UNKNOWN`: Used explicitly wherever completeness, attribution, or uninspected components have boundaries.

---

## 1. Source of Truth & Three-Way Revision Reconciliation

There are **three** distinct code snapshots across environments (`VERIFIED IN SOURCE` + `VERIFIED IN RUNTIME`):

1. **Local Laptop Workspace (`<repo-root>`, `main` @ `1570d19`):** Contains the core Vigilance UI polish (13 frontend modules), backend bugfixes (`alert_service.py` `.returning(Alert.alert_id)` for psycopg3, `vigil_agents.py` 120s probe timeout), and multi-agent narrative surfacing (`42a500f`), **before** Izzat's `soar-live-response` merge.
2. **Cached Upstream (`origin/main` @ `a5aa90b`, 8 commits ahead):** Merges branch `soar-live-response` (`5ec546e`) and `docker-deployment` (`18bfc6b` via `74dfaef`), adds SOAR live response via n8n + Wazuh Active Response, adds `soar_policy.py`, `infra/soar-deploy.sh`, Linux/Windows Active Response scripts, `soar-testbed` container profile, unit/policy tests, and runbooks.
   - **Important Merge Observation (`74dfaef`):** Merging old `docker-deployment` (`18bfc6b`) reintroduced a legacy `docker-compose.yml` at the repo root alongside `compose.yaml` and `compose.remote.yaml`, and rewrote `README.md` / `backend/requirements.txt` (converting `requirements.txt` from UTF-16 to UTF-8 and pinning exact versions). All `42a500f`, `f00650d`, and `1570d19` UI/backend/agent fixes were confirmed preserved (`VERIFIED IN SOURCE`).
3. **Live Server VM101 (`/home/docker/vigilance` @ `32beb11`, `VERIFIED IN RUNTIME` `2026-12-09`):** Running all 8 containers (`backend`, `frontend`, `n8n`, `agents-api`, `agents-worker`, `postgres`, `wazuh-tunnel`, `soar-testbed`). Only 1 commit (`a5aa90b`, which redirects `python3` health-check `stderr` in `infra/soar-deploy.sh` to `/dev/null`) sits ahead of VM101 and does not affect running containers.

**Recent Key Commits (`1570d19..a5aa90b`):**
- `18bfc6b`: Legacy `docker-compose.yml` definition (later merged via `74dfaef`).
- `74dfaef`, `fdc3a5f`: Branch synchronization merges preserving `42a500f`/`f00650d`/`1570d19`.
- `5ec546e` (merged via `a2bcf71`): Full SOAR live-response implementation (backend policy, n8n async `202` + Wazuh API flow, Linux/Windows AR scripts, `soar-testbed`, undo workflows, `Soar.tsx` updates).
- `8acd34b`, `32beb11`, `a5aa90b`: `infra/soar-deploy.sh` deployment automation, Python `< 3.12` f-string fix, stderr cleanup.

---

## 2. Repository Inventory & Coverage Ledger

### 2.1 Reconciled File Counts (`origin/main` @ `a5aa90b`)

| Category / Subsystem | Tracked Files (`a5aa90b`) | Tracked at Local `HEAD` (`1570d19`) | Review Depth & Exclusions |
|---|---:|---:|---|
| Root config, compose & handoffs | 8 | 7 | All 8 inspected (`docker-compose.yml` added in `74dfaef`). |
| `backend/` (FastAPI API, ORM, services, tests) | 27 | 21 | All active source files inspected (`api/*`, `services/*`, `integrations/*`, `database/*`, `core/config.py`, `main.py`, `requirements.txt`); `backend/tests/*` counted and summarized. |
| `frontend/` (React 19 + TS + Tailwind v4 UI) | 34 | 34 | `package.json`, `App.tsx`, `nginx.conf`, `lib/api.ts`, `lib/appContext.tsx`, `lib/types.ts`, `lib/format.ts`, and `pages/*` inspected; `package-lock.json` summarized only; `node_modules/` & `dist/` excluded. |
| `agents/vigil-agents/` (LangGraph, 4 agents, worker, tests, fixtures) | 122 | 122 | Core runtime, database, validation, workflow, worker, all 4 agents/tools/configs, LLM providers/adapter/credentials, Wazuh/VT/file connectors inspected; `fixtures/` and `tests/` inventoried (52 pytest verified by prior record). |
| `infra/` (n8n, Wazuh AR scripts, testbed, Postgres, deploy scripts) | 25 | 7 | `build_workflow.py`, `vigilance-response.json`, `soar-deploy.sh`, `setup-soar-credentials.sh`, `vigilance_ar.py`, `vigilance_ar.ps1`, `testbed/*`, `postgres/init.sql`, `policy.test.mjs` inspected. |
| `docs/`, `context.md/`, `writeup/` | 28 | 25 | Key context/spec/runbook files inspected (`VIGILANCE_PROJECT_CONTEXT.md`, `SOAR_LIVE_RESPONSE.md`); remaining numbered writeup chapters inventoried as supporting docs. |
| `tmp/` (`tmp/pdfs/academic-calendar-3/*`) | 2 | 2 | Non-code university calendar artifacts excluded from code review. |
| **Total Tracked** | **246** | **218** | **Zero missing directories; 100% of tracked files accounted for.** |
| Relevant Untracked / Ignored (Local Workspace) | +2 (`ANTIGRAVITY_PROJECT_HANDOFF.md`, `.env`) + this audit `.md` | +2 + audit `.md` | `.env` **strictly never dumped**; `.venv/`, `.git/` excluded. |

### 2.2 Key Active First-Party Module Ledger

| Path | Subsystem | Role & Key Symbols | Status | Security Relevance | Evidence |
|---|---|---|---|---|---|
| `backend/app/main.py` | Backend | `lifespan()`, FastAPI app, CORS, global error handlers | Active | Medium (CORS, open API) | `VERIFIED IN SOURCE` |
| `backend/app/core/config.py` | Backend | `Settings`, `_csv()`, `SOAR_*`, `WAZUH_*`, `N8N_*` env loading | Active | High (env boundary config) | `VERIFIED IN SOURCE` |
| `backend/app/api/routes.py` | Backend | `/wazuh/status`, `/wazuh/agents`, `/alerts`, `/alerts/sync`, `/alerts/stored*` | Active | Medium (unauthenticated read/delete) | `VERIFIED IN SOURCE` |
| `backend/app/api/investigations.py` | Backend | `/ai/investigations*`, `ALLOWED_TRANSITIONS`, lifecycle & review endpoints | Active | Medium (proxies & caches case state) | `VERIFIED IN SOURCE` |
| `backend/app/api/ai_settings.py` | Backend | `/ai/providers*`, `/ai/agents/{id}/model*`, credential proxy | Active | High (write-only API key forwarding) | `VERIFIED IN SOURCE` |
| `backend/app/api/soar.py` | Backend | `/soar/policy`, `/soar/requests*`, `/decision`, `/dispatch`, `/callback` | Active | **Critical** (approval gate & n8n dispatch) | `VERIFIED IN SOURCE` |
| `backend/app/services/soar_policy.py` | Backend | `check_ip()`, `check_user()`, `check_agent()`, `SCRIPT_FOR`, `UNDO_OF` | Active | **Critical** (Layer-1 deterministic guardrail) | `VERIFIED IN SOURCE` |
| `backend/app/services/alert_service.py` | Backend | `save_alerts()` (`ON CONFLICT DO NOTHING RETURNING alert_id`) | Active | Low (deduplication) | `VERIFIED IN SOURCE` |
| `backend/app/database/models.py` & `init_db.py` | Backend DB | `Alert`, `InvestigationCase`, `AuditEvent`, `ResponseRequest`, additive `ALTER TABLE` | Active | High (audit integrity & SOAR state) | `VERIFIED IN SOURCE` |
| `backend/app/integrations/vigil_agents.py` | Backend Client | `VigilAgentsClient` (loopback/Docker HTTP enforcement, 120s probe timeout) | Active | High (SSR/SSRF host guard + bearer auth) | `VERIFIED IN SOURCE` |
| `backend/app/integrations/wazuh.py` & `indexer.py` | Backend Client | `WazuhConnector` (`:55000` JWT), `WazuhIndexer` (`:9200` OpenSearch) | Active | High (`VERIFY_SSL=false` by default) | `VERIFIED IN SOURCE` |
| `agents/vigil-agents/vigil/workflows/investigation.py` | AI Graph | `build_investigation_workflow()` (`START->prepare->investigate->END`) | Active | Low (control wrapper) | `VERIFIED IN SOURCE` |
| `agents/vigil-agents/vigil/workers/investigation_worker.py` | AI Worker | `process_one()`, `run_worker()`, `_heartbeat()` | Active | Medium (lease/concurrency safety) | `VERIFIED IN SOURCE` |
| `agents/vigil-agents/vigil/core/runtime.py` | AI Runtime | `AgentRuntime.execute()` (max 6 rounds, 4 calls/round, 32k chars, dedupe) | Active | High (tool bounding & offline fallback) | `VERIFIED IN SOURCE` |
| `agents/vigil-agents/vigil/core/validation.py` | AI Grounding | `EvidenceValidator.validate()` (ref/claim/forbidden phrase checks) | Active | High (hallucination & remediation barrier) | `VERIFIED IN SOURCE` |
| `agents/vigil-agents/vigil/core/database.py` | Agents DB | `VigilStore` (`agents.*` schema tables, lease SQL, VT cache) | Active | High (multi-worker job leases) | `VERIFIED IN SOURCE` |
| `agents/vigil-agents/vigil/agents/{orchestrator,triage,malware,hunter}/*` | AI Agents | 4 specialized agents, prompt builders, bounded read-only tool registries | Active | High (prompt injection vs read-only scope) | `VERIFIED IN SOURCE` |
| `agents/vigil-agents/vigil/llm/{adapter,credentials,model_catalog,provider_registry}.py` | AI LLM | 4 cloud providers, NVIDIA SSE streaming, `0o600` JSON credential store | Active | **Critical** (key secrecy & external data) | `VERIFIED IN SOURCE` |
| `agents/vigil-agents/vigil/integrations/{wazuh,threat_intel,file_analysis}/*` | Connectors | `WazuhConnector`, `normalizer.py`, `VirusTotalHashConnector`, `static.py` | Active | High (5 MB cap, hash-only VT lookup) | `VERIFIED IN SOURCE` |
| `frontend/src/App.tsx`, `lib/*`, `pages/*` | Frontend | 9 React routes, `/api/v1` proxy client, `Soar.tsx`, `IncidentDetail.tsx` | Active | Medium (no login UI; CSRF-safe via Vite/Nginx same-origin) | `VERIFIED IN SOURCE` |
| `infra/n8n/build_workflow.py` & `vigilance-response.json` | SOAR Workflow | 11-node n8n async `202` workflow + JS Layer-2 policy validator | Active | **Critical** (Wazuh AR trigger) | `VERIFIED IN SOURCE` |
| `infra/wazuh/active-response/{linux/vigilance_ar.py,windows/vigilance_ar.ps1}` | Endpoint AR | Layer-3 policy check + `iptables`/`netsh`/`usermod`/`net user`/forensics | Active | **Critical** (host mutation scripts) | `VERIFIED IN SOURCE` |
| `infra/wazuh/soar/setup-soar-credentials.sh` & `infra/soar-deploy.sh` | Ops/RBAC | Scoped Wazuh `vigilance-soar` RBAC user creation + `.env` backup/mode switcher | Active | **Critical** (least privilege & mode safety) | `VERIFIED IN SOURCE` |
| `docker-compose.yml` (at root alongside `compose*.yaml`) | Legacy Infra | Legacy single-host compose referencing `vigil_user` / `wazuh-docker` | Legacy / Noise | Low (confusing leftover from merge `74dfaef`) | `VERIFIED IN SOURCE` |

---

## 3. System Overview & Contribution (Three Levels)

### Level 1 — Beginner Explanation
Imagine a university campus security team using **Wazuh** (a security camera + alarm system installed on laptops/servers). When Wazuh spots suspicious activity—like someone guessing SSH passwords or dropping a suspicious file—it raises hundreds of technical alerts. **Vigilance AI** sits on top of Wazuh as a smart control room:
1. It fetches and stores Wazuh alerts cleanly on a web dashboard.
2. When an analyst picks an alert, a team of **4 read-only AI investigators** gathers clues (login logs, file hashes, VirusTotal reputation, host timelines) and writes an evidence-backed report.
3. **The AI can only read and recommend—it can never touch a computer.** If containment is needed (like blocking an attacker IP or locking a compromised test account), a **human analyst** must click **Approve**, triggering an **n8n automation workflow** that checks strict safety rules three times before telling Wazuh to execute a reversible action on the endpoint.

### Level 2 — Undergraduate Computer Science Explanation
Vigilance AI is a containerized, human-in-the-loop SIEM/SOAR integration platform built with a decoupled 4-tier architecture: **React 19 + TypeScript** frontend behind Nginx, **FastAPI + SQLAlchemy 2 + PostgreSQL 17** backend, an asynchronous **LangGraph / multi-agent Python service (`vigil-agents`)** with its own API and database worker, and an **n8n SOAR orchestrator** bridged to **Wazuh 4.14.10** Manager (`:55000`) and OpenSearch Indexer (`:9200`). Its primary engineering contribution is **bounded, verifiable AI-assisted triage coupled with fail-closed, three-layer policy-enforced SOAR**: separating untrusted LLM tool calling (strictly read-only, deterministic evidence citation checks via `EvidenceValidator`, zero remediation privileges) from state-mutating Wazuh Active Response actions (explicit human approval, `dry_run` vs 4-switch `live` gate, least-privilege Wazuh RBAC user `vigilance-soar`, idempotency, and approval-gated reversal/`undo`).

### Level 3 — Advanced Technical Architecture Explanation
Vigilance separates control planes by privilege and failure domain:
- **Telemetry Plane (VM100 — Wazuh):** Agent events flow into `wazuh-manager` (`ossec-analysisd`) and `wazuh-indexer`. `backend` queries Indexer `/wazuh-alerts-*/_search` for dashboard sync/ingestion (`ON CONFLICT DO NOTHING RETURNING alert_id`) while `vigil-agents` queries both Indexer and Manager API via `WazuhConnector` + `normalizer.py` into schema-normalized `EvidenceRecord` objects.
- **Reasoning Plane (`agents-api` + `agents-worker` on VM101):** Asynchronous lease-based Postgres job queue (`agents.jobs` with 120s lease, heartbeat coroutine, `max_attempts=3`, `payload_hash` idempotency) feeds a LangGraph `StateGraph` (`prepare -> investigate`). `OrchestratorAgent` runs an iterative tool loop (`AgentRuntime`, max 6 rounds, 4 calls/round, 32k context window) invoking bounded specialists (`TriageAgent`, `MalwareAgent`, `HunterAgent`), optionally backed by OpenAI-compatible cloud inference (`OpenAICompatibleAdapter` with NVIDIA NIM SSE streaming `idle=120s`, `total=600s`) or deterministic offline fallback. `EvidenceValidator` verifies citation integrity and forbids ungrounded assertions before `agents.reports` persistence.
- **Execution Plane (Backend -> n8n -> Wazuh Active Response):** `backend/app/api/soar.py` enforces stateful approval (`pending_approval -> approved -> dispatched -> succeeded|dry_run_completed|failed`), re-checking `soar_policy.py` and `execution_mode` at creation **and** decision time. n8n responds asynchronously (`HTTP 202 onReceived`), independently validates bearer tokens and Layer-2 JavaScript rules, authenticates to Wazuh as RBAC-scoped `vigilance-soar`, executes `PUT /active-response?agents_list=<id>` with a `!vigilance-*` command payload, and posts completion state back to `/api/v1/soar/callback`. Endpoint scripts (`vigilance_ar.py` / `vigilance_ar.ps1`) enforce Layer-3 hardcoded safety protections and log structured JSON outcomes to `active-responses.log`.

### 3.1 Authored Project Work vs. Third-Party Platforms

| Component | Project-Authored Code (`VERIFIED IN SOURCE`) | Third-Party Tool / Platform Responsibility |
|---|---|---|
| **SIEM & Endpoint Telemetry** | Normalization (`normalizer.py`), ingestion/dedup (`alert_service.py`), Wazuh API/Indexer HTTP clients | **Wazuh 4.14.10** Manager, Agents, FIM/Syscheck, SCA, Vulnerability Detector, OpenSearch Indexer |
| **Multi-Agent Reasoning** | 4 agent specs, bounded tools, `AgentRuntime`, `EvidenceValidator`, `VigilStore` lease queue, credential store | **LangGraph** state graph wrapper + external Cloud LLM APIs (NVIDIA NIM, DeepSeek, OpenAI, OpenRouter) |
| **Threat Intel Enrichment** | `VirusTotalHashConnector` (hash-only v3 client, `should_enrich_hash`, 168h cache) | **VirusTotal v3 API** file hash reputation data |
| **SOAR & Containment** | `soar.py`, `soar_policy.py`, `build_workflow.py` JS policy/nodes, `vigilance_ar.py`/`.ps1`, `soar-deploy.sh`, `setup-soar-credentials.sh` | **n8n 2.46.7** workflow execution runtime + **Wazuh Active Response** transport (`execd`/`remoted`) |
| **Web Dashboard** | 9 React pages, `ui.tsx` design system, charts, state/lifecycle/SOAR/AI settings UI | React 19, React Router 7, Tailwind CSS v4, Nginx reverse proxy |

---

## 4. Architecture, Deployment Topology & Technology Stack

### 4.1 System Context & Trust Boundaries

```mermaid
flowchart LR
    Analyst["SOC Analyst Browser (Unauthenticated in Lab)"] -->|HTTPS/HTTP Port 8080| Nginx["Frontend Nginx (:8080) + React SPA"]
    Nginx -->|"Same-Origin Proxy /api/ (read_timeout 125s)"| Backend["FastAPI Backend (:8000)"]
    Backend -->|"SQLAlchemy / psycopg3"| PG[("PostgreSQL 17.6: public + agents + n8n")]
    Backend -->|"Loopback HTTP + Bearer VIGIL_AGENTS_TOKEN"| AgentsAPI["vigil-agents API (:8100)"]
    AgentsWorker["vigil-agents Worker"] -->|"Atomic Lease Polling"| PG
    AgentsWorker -->|"HTTPS Chat/SSE (Cloud API Keys)"| LLM["External Cloud LLM Providers (NVIDIA / DeepSeek / OpenAI / OpenRouter)"]
    AgentsWorker -->|"HTTPS Hash-Only v3"| VT["VirusTotal API"]
    Backend -->|"Webhook + Bearer N8N_WEBHOOK_TOKEN"| N8N["n8n SOAR (:5678, HTTP 202 Async)"]
    N8N -->|"Callback + Bearer N8N_CALLBACK_TOKEN"| Backend
    N8N -->|"HTTPS + Basic Auth (RBAC user vigilance-soar)"| WazuhMgr["VM100 Wazuh Manager (:55000)"]
    Backend -->|"HTTPS / Tunnel (wazuh-wui JWT & Basic Auth)"| WazuhMgr
    Backend -->|"Over SSH Tunnel (:9200)"| WazuhIdx["VM100 Wazuh Indexer (:9200)"]
    AgentsWorker -->|"Over SSH Tunnel (:9200 + :55000)"| WazuhMgr
    WazuhMgr -->|"Wazuh Active Response (execd/remoted)"| Testbed["Agent 002: soar-testbed (Allowlisted)"]
    WazuhMgr -.->|"Telemetry Only (NEVER SOAR-allowlisted)"| Bunny["Agent 001: Real Endpoint (Protected)"]
```

### 4.2 Logical Component Architecture (Multi-Layer SOAR & AI Separation)

```mermaid
flowchart TD
    subgraph UI["Frontend (React 19 + Vite + Tailwind v4)"]
        P1["Alerts & Endpoints Pages"]
        P2["AI Analyst / Incidents / Detail"]
        P3["SOAR Approval & Policy UI"]
        P4["Settings (LLM Keys & Models) / Audit"]
    end

    subgraph BE["FastAPI Backend (backend/app)"]
        R_Wazuh["routes.py: Wazuh & Stored Alerts"]
        R_Inv["investigations.py: Case Lifecycle & Review"]
        R_AI["ai_settings.py: Providers & Model Probe"]
        R_SOAR["soar.py + soar_policy.py (Layer 1 Gate)"]
    end

    subgraph AG["vigil-agents (LangGraph + Worker)"]
        W_Graph["LangGraph: prepare -> investigate"]
        Orch["OrchestratorAgent (max 3 calls)"]
        Spec["Triage / Malware / Hunter (max 5 calls each)"]
        Val["EvidenceValidator + Runtime (max 6 rounds)"]
    end

    subgraph SOAR_Exec["Execution Plane (AI-Isolated)"]
        N8N_Node["n8n: Validate & Plan (Layer 2 JS Gate)"]
        AR_Script["vigilance_ar.py / .ps1 (Layer 3 Endpoint Gate)"]
    end

    P1 --> R_Wazuh
    P2 --> R_Inv
    P3 --> R_SOAR
    P4 --> R_AI
    R_Inv --> W_Graph
    W_Graph --> Orch --> Spec --> Val
    R_SOAR -->|"Human Approval Required"| N8N_Node -->|"Live 4-Switch Active"| AR_Script
```

### 4.3 Deployment & Network Topology (`compose.remote.yaml` — `VERIFIED IN SOURCE` & `VERIFIED IN RUNTIME`)

```mermaid
flowchart LR
    subgraph Laptop["Analyst Laptop (Tailscale Client)"]
        Browser["Browser -> http://<VM101_TS_IP>:8080"]
    end

    subgraph VM101["VM101: Vigilance Docker Host (<VM101_LAN_IP> / <VM101_TS_IP>)"]
        FE["frontend (0.0.0.0:8080)"]
        BE2["backend (:8000 internal)"]
        AG_API["agents-api (:8100 internal)"]
        AG_WRK["agents-worker"]
        PG2["postgres:17.6 (127.0.0.1:5432)"]
        N8N2["n8n:2.46.7 (0.0.0.0:5678)"]
        TUN["wazuh-tunnel (ssh -L 127.0.0.1:9200 & proxy)"]
        TB["soar-testbed (Agent 002, profile soar-testbed, NET_ADMIN)"]
        VOL1[("agents-cache + 0o600 creds JSON")]
        VOL2[("postgres-data + n8n-data + soar-testbed-ossec")]
    end

    subgraph VM100["VM100: Wazuh 4.14.10 Host (<VM100_LAN_IP> / <VM100_TS_IP>)"]
        WM["wazuh-manager (:55000 API / :1514 Agent / :1515 Authd)"]
        WI["wazuh-indexer (127.0.0.1:9200, bound loopback)"]
    end

    Browser --> FE --> BE2
    BE2 --> PG2
    BE2 --> AG_API
    BE2 --> TUN --> WI
    BE2 --> WM
    AG_API --> VOL1
    AG_WRK --> VOL1
    AG_WRK --> PG2
    BE2 --> N8N2 --> WM
    TB -->|":1514 / :1515"| WM
```

> **Network Namespace Coupling (`VERIFIED IN SOURCE` & `VERIFIED IN RUNTIME`):** In `compose.remote.yaml` (L70-L74), `wazuh-tunnel` connects to the `vigilance` bridge network with Docker DNS aliases `[backend, agents-api]`, while `backend`, `agents-api`, and `agents-worker` all attach via `network_mode: "service:wazuh-tunnel"`. As a result: (a) all three services share loopback `127.0.0.1` (`:9200` SSH-forwarded Indexer, `:8100` `agents-api`, `:8000` `backend`), and (b) Nginx (`frontend`) and `n8n` resolve `http://backend:8000` cleanly across the `vigilance` bridge network. Live `/api/v1/health` returned `200 OK` on `2026-12-09`.

### 4.4 Verified Technology Stack & Dependency Versions

| Layer | Package / Image | Declared Version (`VERIFIED IN SOURCE`) | Actual Runtime / Notes |
|---|---|---|---|
| **Frontend** | `react`, `react-dom`, `react-router` | `^19.3.1`, `^19.3.1`, `^7.18.5` (`frontend/package.json`) | Built static bundle served by Nginx (`1570d19` -> `a5aa90b`). |
| **Frontend Build/CSS** | `vite`, `typescript`, `tailwindcss` | `^8.3.7`, `^7.0.2`, `^4.3.5` | `tsc -b && vite build` passed in prior record (`1570d19`). |
| **Backend Web/ASGI** | `fastapi`, `uvicorn`, `httpx`, `pydantic` | `0.148.0`, `0.54.0`, `0.28.1`, `2.14.1` (`backend/requirements.txt`) | Live & healthy on VM101 (`0.2.0` app version). |
| **Backend DB/ORM** | `SQLAlchemy`, `psycopg`, `psycopg-binary`, `alembic` | `2.1.5`, `3.3.6`, `3.3.6`, `1.20.0` | **Limitation:** `alembic` is declared in `requirements.txt` but no `alembic/` migrations exist; `init_db.py` runs `create_all` + additive `ALTER TABLE`. `opentelemetry-api==1.45.1` is also declared but unused. |
| **AI Agents Core** | `langgraph`, `fastapi`, `psycopg[binary]`, `pydantic`, `sqlalchemy` | `>=1.0,<2`, `>=0.115,<1`, `>=3.2,<4`, `>=2.9,<3`, `>=2.0,<3` (`pyproject.toml`, Python `>=3.11`) | Live on VM101 (`agents-api` + `agents-worker`). |
| **Database** | `postgres` image | `postgres:17.6-alpine3.22` (`compose.remote.yaml`) / `postgres:17` (`compose.yaml`) | Healthy (up 12 days on VM101 as of `2026-12-09`). |
| **SOAR Workflow** | `n8nio/n8n` image | `n8nio/n8n:2.46.7` (`compose.remote.yaml`) | Healthy on VM101, PostgreSQL-backed (`n8n` DB). |
| **SIEM & Testbed** | Wazuh Manager/Indexer/Agent | `4.14.10` (`VERIFIED IN RUNTIME` on VM100 & `soar-testbed` `ubuntu:24.04` Dockerfile) | Agents `000` (Manager), `001` (`Bunny`, Win 11), `002` (`vigilance-ar-testbed`, Ubuntu 24.04) active. |

---

## 5. Frontend — Complete Walkthrough (`VERIFIED IN SOURCE`)

- **Entry & Routing (`frontend/src/main.tsx`, `frontend/src/App.tsx`):** Single-page React 19 application wrapped in `<AppProvider>` (`frontend/src/lib/appContext.tsx`), which globally polls `/api/v1/health` every `30s`, `/api/v1/dashboard/stats` every `60s`, and manages dismissible toast notifications (`6s` timeout).
- **API Client (`frontend/src/lib/api.ts`):** All browser calls go exclusively to relative `/api/v1/*` (proxied by Vite dev server or Nginx `location /api/` with `proxy_read_timeout 125s`). Maps `{ success: false, error: { code, message } }` or FastAPI `422` `detail` into typed `ApiError`.
- **Auth State:** Zero login/session UI. Every request acts implicitly as unauthenticated `local-analyst` in backend audit logs.

| Route | Component | API Calls & Polling | Key Interactive Actions & Real vs Simulated Behavior |
|---|---|---|---|
| `/dashboard` | `Overview.tsx` | `GET /dashboard/stats` (`60s`), `GET /ai/investigations?limit=6` (`15s`), `GET /wazuh/agents?limit=500` (`60s`) | Real DB + live Wazuh KPIs, severity breakdown chart, recent cases, endpoint summary, "Sync alerts" / quick navigation. |
| `/alerts` | `Alerts.tsx` | `GET /alerts/stored`, `GET /wazuh/alerts`, `POST /alerts/sync`, `POST /ai/investigations/from-alert/{id}`, `DELETE /alerts/stored*` | Sync real Wazuh Indexer alerts into Postgres (`alerts` table), inspect full JSON event, delete single/all alerts (with confirmation modal), launch AI investigation (`202`), load built-in demo sample (`sampleAlerts.ts`, clearly badged demo if triggered). |
| `/incidents` | `Incidents.tsx` | `GET /ai/investigations?limit=200` (`10s`), `DELETE /ai/investigations/{id}` | Filters (`All`, `Running` — accurately excludes `awaiting_review`/`resolved`/`closed` after `42a500f`, `Awaiting Review`, `Resolved/Closed`), delete case. |
| `/incidents/:caseId` | `IncidentDetail.tsx` | `GET /ai/investigations/{id}`, `GET /ai/investigations/{id}/report`, `PUT .../lifecycle`, `POST .../review`, `DELETE .../investigations/{id}` | Full case workbench: executive summary (now displays model narrative when safe), observed facts with cited `evidence_id` links, hypotheses, recommendations ("Create SOAR request" deep-links to `/soar?case_id=...`), human lifecycle workflow, analyst review disposition, JSON export (`downloadJson`). |
| `/ai-analyst` | `AiAnalyst.tsx` | `GET /ai/investigations?limit=15` (`10s`), `GET /ai/health` (`30s`), `POST /ai/investigations` | Submit manual/custom alert JSON or natural prompt for multi-agent analysis (`202 Accepted`), poll live job queue progress. |
| `/soar` | `Soar.tsx` | `GET /soar/requests?limit=100` (`15s`), `GET /soar/policy`, `GET /ai/investigations?limit=50`, `GET /ai/recommendations?limit=30`, `GET /wazuh/agents?limit=500`, `POST /soar/requests`, `POST .../decision`, `POST .../dispatch`, `DELETE .../requests/{id}` | Create approval request (case selector dropdown + agent selector + dynamic target field per action), approve/reject pending requests, retry failed dispatch, request approval-gated **Undo** (`unblock_ip`, `release_endpoint`, `enable_user`), view live Policy summary panel. |
| `/endpoints` | `Endpoints.tsx` | `GET /wazuh/agents?limit=500` (`60s`) | Live Wazuh agent inventory table (ID, name, OS, IP, status, group). Read-only. |
| `/audit-logs` | `AuditLogs.tsx` | `GET /audit-logs` (`30s`, filterable by `action`, `result`, paginated) | Inspect append-only Postgres `audit_events`. Fixed unused import at `1570d19`. |
| `/settings` | `Settings.tsx` | `GET /settings/integrations`, `GET /ai/providers`, `GET /ai/providers/{p}/models?refresh=...`, `PUT/DELETE /ai/providers/{p}/credential`, `GET /ai/agents`, `PUT /ai/agents/{id}/model`, `POST /ai/agents/{id}/model/probe` | Configure write-only cloud LLM API keys (never read back to browser), refresh/search model catalog, assign model per agent, run 120s live model probe, inspect read-only Wazuh/n8n/DB integration status. |

**Frontend UX / Contract Issues Found (`VERIFIED IN SOURCE`):**
1. `frontend/src/pages/Soar.tsx#L399` (`onConfirm`): Clicking **Request undo** in the Undo dialog when `undoReason.trim().length < 10` silently does nothing (no error message or disabled confirm button inside `ConfirmDialog`).
2. `frontend/src/data/sampleAlerts.ts`: Client-side static fixture file remains in repo for offline alert testing; real alerts come from `/alerts/stored` & `/wazuh/alerts`.

---

## 6. Backend — Complete Walkthrough & API Catalog (`VERIFIED IN SOURCE`)

- **Startup & Middleware (`backend/app/main.py#L19-L65`):** FastAPI app `Vigilance API` (`0.2.0`) runs `initialize_database()` in `lifespan`, tolerating unreachable DB at boot (subsequent DB routes return `503 DATABASE_UNAVAILABLE` via `@app.exception_handler(SQLAlchemyError)`). CORS allows `FRONTEND_ORIGIN` with methods `GET, POST, PUT, DELETE`.
- **Trust Assumption:** Backend exposes **zero user authentication** on `/api/v1/*` (except `/api/v1/soar/callback` bearer token `N8N_CALLBACK_TOKEN`). Every analyst action is attributed literally to `"local-analyst"` (`"local-analyst (unauthenticated)"` in `audit.py`).

### 6.1 External Backend API Catalog (`/api/v1/*`)

| Method & Path | Handler (`backend/app/api/...`) | Auth | Purpose & Side Effects | External Deps | Errors / Idempotency |
|---|---|---|---|---|---|
| `GET /` | `main.py` | None | App banner JSON | None | `200` |
| `GET /api/v1/health` | `system.py#L86` | None | Probes DB, Wazuh Manager, Indexer, `vigil-agents`, `n8n` | All upstreams | Returns `degraded` if any fails |
| `GET /api/v1/settings/integrations` | `system.py#L114` | None | Redacted integration flags (`n8n_configured`, `dry_run`, `live_allowed_agents`) | None | Never leaks secrets |
| `GET /api/v1/audit-logs` | `system.py#L158` | None | Paginated query of `audit_events` | Postgres | Filterable `action`, `result` |
| `GET /api/v1/dashboard/stats` | `dashboard.py#L63` | None | Live Wazuh agent counts, stored alert counts, case counts, 24h timeline | Postgres + Wazuh | Degrades cleanly on offline Wazuh |
| `GET /api/v1/wazuh/status` | `routes.py#L27` | None | Wazuh Manager daemon status | Wazuh `:55000` | `502/504` via `upstream_error` |
| `GET /api/v1/wazuh/agents` | `routes.py#L36` | None | List enrolled Wazuh agents (`limit<=500`) | Wazuh `:55000` | Read-only |
| `GET /api/v1/alerts`, `/wazuh/alerts` | `routes.py#L45-L47` | None | Fetch latest alerts live from Wazuh Indexer (`limit<=100`) | Wazuh `:9200` | Read-only |
| `POST /api/v1/alerts/sync` | `routes.py#L56` | None | Pull Wazuh Indexer alerts & dedup-insert into `alerts` (`save_alerts`) | Postgres + `:9200` | `INSERT ... ON CONFLICT DO NOTHING RETURNING` + audit |
| `GET /api/v1/alerts/stored` & `/{id}` | `routes.py#L104,141` | None | Read synced alerts from Postgres | Postgres | `404` if missing |
| `DELETE /api/v1/alerts/stored/{id}` & `?confirm=true` | `routes.py#L168,182` | None | Delete stored alert(s) + audit | Postgres | Bulk delete requires `confirm=true` |
| `GET /api/v1/ai/health` | `investigations.py#L153` | None | Proxy `vigil-agents` `/health` + `/ready` | `vigil-agents` | Read-only |
| `GET /api/v1/ai/agents` | `investigations.py#L161` | None | List 4 AI agents & current model assignments | `vigil-agents` | Read-only |
| `GET /api/v1/ai/investigations` | `investigations.py#L169` | None | List `investigation_cases` & sync status/lifecycle (`awaiting_review` when `report_ready`) | Postgres + `vigil-agents` | Auto-updates cached status |
| `POST /api/v1/ai/investigations` | `investigations.py#L200` | None | Submit raw/manual alert -> create `investigation_cases` + enqueue job (`202`) | Postgres + `vigil-agents` | Supports `idempotency_key` |
| `POST /api/v1/ai/investigations/from-alert/{id}` | `investigations.py#L216` | None | Submit stored alert by `alert_id` (`202`) | Postgres + `vigil-agents` | Supports `idempotency_key` |
| `GET /api/v1/ai/investigations/{case_id}` & `/report` | `investigations.py#L236,247` | None | Fetch upstream job status / grounded `CaseReport`, sync case row | Postgres + `vigil-agents` | `404` if no case/report |
| `DELETE /api/v1/ai/investigations/{case_id}` | `investigations.py#L257` | None | Delete upstream & backend case (`409` if job running upstream) + audit | Postgres + `vigil-agents` | Guarded |
| `POST /api/v1/ai/investigations/{case_id}/review` | `investigations.py#L286` | None | Save analyst `findings_accepted \| findings_rejected \| escalated` + note | Postgres | Append audit |
| `PUT /api/v1/ai/investigations/{case_id}/lifecycle` | `investigations.py#L307` | None | Enforces `ALLOWED_TRANSITIONS`, disposition, timestamps | Postgres | `409` on invalid transition |
| `GET /api/v1/ai/recommendations` | `investigations.py#L347` | None | Aggregates AI `recommended_actions` across completed cases for SOAR UI | Postgres + `vigil-agents` | Read-only |
| `GET /api/v1/ai/providers` & `/{p}/models` | `ai_settings.py#L40,48` | None | List providers (`configured` bool only) & cached/refreshed model catalog | `vigil-agents` | `?refresh=true` forces live fetch |
| `PUT/DELETE /api/v1/ai/providers/{p}/credential` | `ai_settings.py#L59,74` | None | Write-only API key update/removal + audit (no key echoed) | `vigil-agents` | Key stored `0o600` in container vol |
| `PUT /api/v1/ai/agents/{id}/model` | `ai_settings.py#L88` | None | Assign `(provider, model_id)` to agent + audit | `vigil-agents` | Validated string |
| `POST /api/v1/ai/agents/{id}/model/probe` | `ai_settings.py#L103` | None | Live inference connectivity check (`120s` HTTP timeout) + audit | `vigil-agents` | Surfacing upstream error detail |
| `GET /api/v1/soar/policy` | `soar.py#L166` | None | Exposes live bool, allowlists, protected CIDRs/users, `undo_of` map | None | Read-only |
| `GET /api/v1/soar/requests` | `soar.py#L181` | None | List `response_requests` with computed `undone_by` link | Postgres | Read-only |
| `POST /api/v1/soar/requests` | `soar.py#L194` | None | Validate policy & undo eligibility, store `pending_approval` (`201`) | Postgres | SHA-256 idempotency key |
| `POST /api/v1/soar/requests/{id}/decision` | `soar.py#L244` | None | Re-check `_mode()` + `_check_target()`, approve/reject, await `_dispatch()` to n8n | Postgres + n8n | `409` if decided or `POLICY_CHANGED` |
| `POST /api/v1/soar/requests/{id}/dispatch` | `soar.py#L274` | None | Retry dispatch for `approved` (not yet `dispatched`) row | Postgres + n8n | **Note:** does not re-run `_check_target` in backend (n8n checks) |
| `DELETE /api/v1/soar/requests/{id}` | `soar.py#L285` | None | Delete row (`409` if `status == "dispatched"`) + audit | Postgres | Protects pending callback |
| `POST /api/v1/soar/callback` | `soar.py#L299` | Bearer `N8N_CALLBACK_TOKEN` | Record `dry_run_completed\|succeeded\|failed` from n8n (`409` if not `dispatched`, duplicate idempotent `200`) | Postgres | `secrets.compare_digest` |

### 6.2 Internal `vigil-agents` Service API (`/api/v1/*` on `:8100`, Bearer `VIGIL_API_TOKEN`)
- `GET /health`, `GET /ready` (`health.py` — unauthenticated probes; `/ready` reports `connector_mode`).
- `POST /api/v1/investigations` (`investigations.py#L15`): Creates/reuses case in `agents.cases`, enqueues job in `agents.jobs` (`202`, `X-Idempotency-Key` conflict returns `409`).
- `GET /api/v1/investigations/{case_id}`, `/report`, `DELETE .../investigations/{case_id}` (`investigations.py#L44-L84`): Status/report retrieval and guarded delete (`409` if queued/running).
- `GET /api/v1/agents`, `GET /api/v1/providers`, `GET /providers/{id}/models`, `PUT/DELETE /providers/{id}/credential`, `PUT /agents/{id}/model`, `POST /agents/{id}/model/probe` (`agents.py#L28-L132`): Protected by `require_bearer` (`vigil/api/auth.py` — fails closed `503` if `VIGIL_API_TOKEN` unset).

---

## 7. Wazuh / SIEM Integration

- **Dual Protocol Connection (`VERIFIED IN SOURCE` & `VERIFIED IN RUNTIME`):**
  1. **Wazuh Indexer (`:9200`, OpenSearch):** Accessed over the `wazuh-tunnel` SSH tunnel at `https://127.0.0.1:9200` using Basic Auth (`WAZUH_INDEXER_USERNAME`/`PASSWORD`). Both `backend/app/integrations/indexer.py` and `agents/vigil-agents/vigil/integrations/wazuh/indexer.py` query `POST /wazuh-alerts-*/_search` (sorted by `@timestamp desc`).
  2. **Wazuh Manager API (`:55000`, HTTPS REST):** Accessed via `https://<VM100_LAN_IP>:55000` with short-lived JWT tokens from `/security/user/authenticate`. Used by `backend` (`wazuh-wui` user for `/manager/status`, `/agents`), `vigil-agents` (`WazuhManagerClient` for agent context/inventory/SCA/vulnerabilities/syscheck/ports/processes), and `n8n` (dedicated least-privilege user `vigilance-soar` for `/agents` check + `PUT /active-response`).
- **Alert Ingestion & Normalization:** `POST /api/v1/alerts/sync` pulls alerts and calls `save_alerts()` (`backend/app/services/alert_service.py`), deduplicating on unique `alert_id` via PostgreSQL `INSERT ... ON CONFLICT DO NOTHING RETURNING alert_id` (returning exact inserted count rather than psycopg3's `-1` `rowcount`). Inside `vigil-agents`, `vigil/integrations/wazuh/normalizer.py` maps raw `_source` hits into typed `EvidenceRecord` items (`evidence_id` deterministic hash, `normalized_event_kind`, `source_ip`, `destination_ip`, `username`, `file_hash`, `command_line`, `raw_fields`).
- **TLS & Ingestion Gaps (`VERIFIED IN SOURCE`):**
  - `WAZUH_VERIFY_SSL` and `WAZUH_INDEXER_VERIFY_SSL` default to `false` (self-signed lab certificates); n8n HTTP nodes also set `allowUnauthorizedCerts: true`.
  - Alert ingestion into Vigilance DB is **pull/sync-on-demand**, not real-time streaming/syslog push.
  - Native Wazuh 4.14.10 capabilities such as Vulnerability Detector (CVEs), Syscollector (packages/ports/processes), FIM/Syscheck (`40,343` items observed earlier on endpoint `001`), and SCA are queried selectively by AI tools during investigations rather than displayed as standalone Vigilance UI tabs.

---

## 8. AI Multi-Agent System — Deep Dive (`VERIFIED IN SOURCE`)

There are **4 specialized agents** coordinated dynamically by one orchestrator (`Mock` or `Wazuh` connector mode; no static fine-tuned local model weights — inference happens either via external OpenAI-compatible cloud APIs or deterministic offline fallback):

| Agent (`agent_id`) | Class & Source | Config Limits & Exact Allowed Tools | Primary Responsibility & Output Behavior |
|---|---|---|---|
| `orchestrator` | `OrchestratorAgent` (`vigil/agents/orchestrator/agent.py`) | `max_tool_calls=3`; `delegate_triage`, `delegate_malware`, `delegate_hunter`, `get_case_evidence`, `get_specialist_results` | Selects needed specialists sequentially, aggregates timelines/evidence/facts/recommendations, sets `CaseReport.executive_summary` (surfaces LLM `narrative` if safe and passes `EvidenceValidator`). `SUSPICIOUS` if any specialist flags suspicious; else `INCONCLUSIVE`. |
| `triage` | `TriageAgent` (`vigil/agents/triage/agent.py`) | `max_tool_calls=5`; `get_endpoint_context`, `search_authentication_events`, `search_session_events`, `search_events` | Analyzes auth/session/process/endpoint context. Marks `SUSPICIOUS` on corroborating evidence; fixed `42a500f` bug so login-authorization uncertainty is only added when a successful login exists. |
| `malware` | `MalwareAgent` (`vigil/agents/malware/agent.py`) | `max_tool_calls=5`; `analyze_static_file`, `search_by_indicator`, `search_events`, `search_endpoint_vulnerabilities`, `lookup_hash_reputation` | Inspects file metadata (`file_hash` + nested `_source` VT gate fixed at `42a500f`), searches endpoint CVEs/events, queries VirusTotal hash reputation. Read-only (`security_assessment=UNKNOWN` conservatively unless VT/indicators escalated). |
| `hunter` | `HunterAgent` (`vigil/agents/hunter/agent.py`) | `max_tool_calls=5`; `hunt_authentication_trends`, `hunt_cross_host_indicator`, `get_event_timeline`, `search_endpoint_inventory` | Cross-host IOC search, authentication trends, and timeline correlation (`security_assessment=INCONCLUSIVE`; notes correlation limits). |

### 8.1 Investigation Orchestration Sequence

```mermaid
sequenceDiagram
    participant UI as "Frontend UI"
    participant BE as "Backend /api/v1/ai"
    participant API as "vigil-agents API"
    participant DB as "Postgres (agents.*)"
    participant WRK as "investigation_worker"
    participant LG as "LangGraph StateGraph"
    participant RT as "AgentRuntime + Specialists"
    participant LLM as "Cloud LLM API / Offline Fallback"

    UI->>BE: "POST /investigations (or /from-alert/{id})"
    BE->>API: "POST /api/v1/investigations (Bearer token)"
    API->>DB: "Create case + enqueue job (queued)"
    API-->>BE: "202 Accepted (case_id, job_id)"
    BE-->>UI: "202 Accepted"
    WRK->>DB: "claim_job() atomic lease (120s) + heartbeat task"
    WRK->>LG: "ainvoke(prepare -> investigate)"
    LG->>RT: "OrchestratorAgent.run()"
    RT->>LLM: "Tool-calling loop (<=6 rounds, <=32k chars)"
    RT->>RT: "delegate_triage / delegate_malware / delegate_hunter (read-only tools -> Wazuh/VT)"
    RT->>DB: "save_result(), save_evidence(), delegations, memories"
    RT->>RT: "EvidenceValidator.validate(report)"
    RT->>DB: "save_report() + update job completed"
    UI->>BE: "Poll GET /ai/investigations (every 10-15s)"
    BE->>API: "Fetch status + report_ready"
    BE->>DB: "Transition human lifecycle -> awaiting_review"
```

### 8.2 Shared Runtime & Exact Bounds (`vigil/core/runtime.py`, `vigil/core/settings.py`)
- **Defaults:** `max_rounds=6`, `max_calls_per_round=4`, `max_context_chars=32_000`, `max_events=100`, `max_file_bytes=5 MiB`.
- **Duplicate Suppression:** Identical `(tool_name, arguments)` calls within a run are intercepted (`status="duplicate"`) and not re-executed.
- **Fallback:** If no provider API key is configured for the assigned agent's provider, `AgentRuntime._execute_offline()` runs a deterministic `_offline_plan()` exercising core read-only tools and explicitly records `"Deterministic offline read-only investigation completed"`. Notice: if an API key *is* configured but live inference errors mid-run, errors surface explicitly rather than silently fabricating offline success.

### 8.3 Providers, Credentials & Streaming (`vigil/llm/*`)
- **4 Supported OpenAI-Compatible Providers (`provider_registry.py`):** `nvidia` (`https://integrate.api.nvidia.com/v1`), `deepseek` (`https://api.deepseek.com`), `openai` (`https://api.openai.com/v1`), `openrouter` (`https://openrouter.ai/api/v1`).
- **NVIDIA NIM Adapter (`adapter.py`):** Enables SSE streaming (`stream=True`), thinking tokens (`enable_thinking=True` by default), `temperature=1.0`, `top_p=0.95`, `max_tokens=16384`, `idle_timeout=120s`, `total_timeout=600s`. Non-NVIDIA HTTP requests use `45s` timeout (`8s` connect).
- **Credential Storage (`credentials.py`):** Write-only `CredentialStore` stored inside `VIGIL_CONFIG_DIR` (`/data/config` shared Docker volume between `agents-api` and `agents-worker`) with atomic `0o600` temp-file replacement, falling back to env vars (`NVIDIA_API_KEY`, etc.). File is re-read per call so API updates immediately apply to worker runs. Keys are **never** returned to frontend or backend.

### 8.4 Evidence Grounding & AI Security Boundaries (`vigil/core/validation.py`)
- **`EvidenceValidator.validate()` verifies:**
  1. Every `fact.evidence_ids` entry exists in retrieved `EvidenceRecord` rows for the case.
  2. Every structured `EvidenceClaim` (`field_path`, `operator` in `eq|contains|gte|lte`, `expected_value`) matches the actual stored `EvidenceRecord` dictionary value.
  3. Neither `observed_facts` nor free-text `narrative` contains hardcoded prohibited claims (`"confirmed brute force succeeded"`, `"proven unauthorized access"`, `"whoami proves reconnaissance"`, `"response was executed"`).
  4. `result.response_executed` is `False` (AI cannot assert or perform remediation).
- **Critical Limitation (`VERIFIED IN SOURCE`):** `EvidenceValidator` validates **structural citations, numeric/field predicates, and exact banned phrases**—it **cannot** semantically fact-check unconstrained free-text reasoning in an LLM's `narrative` paragraph beyond those checks. Analysts must verify cited `evidence_id` records before acting.
- **Prompt Injection Defense:** Wazuh logs are untrusted data. Even if log payloads contain prompt-injection strings, each agent only possesses read-only query tools scoped by `allowlist`, enforced in Python `ToolRegistry`, with **zero** import path or credential access to `backend/app/api/soar.py` or `n8n`.

---

## 9. Malware, Threat Intelligence & Threat Hunting (`VERIFIED IN SOURCE`)

- **Malware & Static Analysis (`vigil/integrations/file_analysis/static.py`, `vigil/agents/malware/`):**
  - Strictly static metadata inspection (`file_size`, `sha256`, printable ASCII/MIME heuristics) constrained to `settings.analysis_dir` (`VIGIL_ANALYSIS_DIR`, path-traversal checked) and `max_file_bytes=5 MiB`. **No dynamic execution / sandbox detonation exists.**
- **Threat Intelligence (`vigil/integrations/threat_intel/connector.py`):**
  - `VirusTotalHashConnector` performs **hash-only** lookups (`GET /api/v3/files/{hash}` for MD5/SHA-1/SHA-256). **Never uploads files.** `15s` timeout; handles `404` (`not_found`), `401/403`, `429` rate limit, `5xx`.
  - Results cached in PostgreSQL `agents.threat_intel_cache` (`ttl_hours=168`, i.e., 7 days).
  - `should_enrich_hash()` gate prevents unnecessary API quota burn unless hash telemetry actually accompanies the alert/evidence (`file_hash` or nested `_source` fields fixed at `42a500f`).
- **Threat Hunting (`vigil/agents/hunter/tools.py`):**
  - User/orchestrator-triggered bounded hunts: authentication brute-force/spray trends (`hunt_authentication_trends`), cross-host IOC sweeps (`hunt_cross_host_indicator`), host event timelines (`get_event_timeline`), and endpoint inventory (`search_endpoint_inventory`).
  - **Limitation:** Correlation highlights patterns across endpoints up to `max_events=100`; it does **not** prove lateral movement or run continuous background hunting schedules.


---

## 10. Case Management & SOAR — Deep Dive (`VERIFIED IN SOURCE` & `VERIFIED IN RUNTIME`)

### 10.1 Dual-State Case Lifecycle (`backend/app/api/investigations.py`)
Vigilance intentionally separates **human SOC workflow state** (`InvestigationCase.lifecycle_status`) from **upstream AI execution state** (`status` cached from `agents.cases`):

```mermaid
stateDiagram-v2
    [*] --> new : "Case created (job queued)"
    new --> triage : "Manual analyst update"
    new --> investigating : "Manual / job active"
    triage --> investigating
    triage --> awaiting_review : "report_ready & completed/partial"
    triage --> resolved : "Disposition set"
    investigating --> awaiting_review : "report_ready & completed/partial"
    investigating --> resolved : "Disposition set"
    awaiting_review --> investigating : "Re-investigate"
    awaiting_review --> resolved : "Disposition set (resolved_at)"
    resolved --> closed : "Close case (closed_at)"
    resolved --> investigating : "Reopen"
    closed --> investigating : "Reopen"
```

- **Human Review (`POST /investigations/{case_id}/review`):** Orthogonal fields `review_decision` (`findings_accepted | findings_rejected | escalated`), `review_note`, `reviewed_at`.
- **Race Fix (`42a500f`):** `agents.cases.status` updates only when Orchestrator/job completes, and backend only auto-promotes human state to `awaiting_review` when `report_ready` is explicitly `True`.

### 10.2 Response Actions & Reversal Inventory (`backend/app/services/soar_policy.py`)

| Action (`action_type`) | Parameter Schema | Endpoint Script & `op` | Undo / Reversal | Current Verification Status |
|---|---|---|---|---|
| `document_finding` | `target` (note ref, non-empty) | None (recorded by n8n) | None | `VERIFIED IN SOURCE` |
| `block_ip` | `agent_id`, `target` (IPv4/IPv6; rejects protected/reserved) | `vigilance-block-ip` (`apply`) | `unblock_ip` (`undo`) | `VERIFIED IN SOURCE`, `VERIFIED IN RUNTIME` (Testbed `002`) |
| `unblock_ip` | `parent_request_id` -> inherits `case_id, agent_id, target` | `vigilance-block-ip` (`undo`) | N/A | `VERIFIED IN SOURCE`, `VERIFIED IN RUNTIME` (Testbed `002`) |
| `isolate_endpoint` | `agent_id` (`target` normalized to `agent_id`) | `vigilance-isolate` (`apply`) | `release_endpoint` (`undo`) | `VERIFIED IN SOURCE`, `VERIFIED IN RUNTIME` (Testbed `002`) |
| `release_endpoint` | `parent_request_id` | `vigilance-isolate` (`undo`) | N/A | `VERIFIED IN SOURCE`, `VERIFIED IN RUNTIME` (Testbed `002`) |
| `disable_user` | `agent_id`, `target` (`^[A-Za-z0-9._-]{1,64}$`, rejects protected) | `vigilance-user` (`apply`) | `enable_user` (`undo`) | `VERIFIED IN SOURCE`, `VERIFIED IN RUNTIME` (Testbed `002`) |
| `enable_user` | `parent_request_id` | `vigilance-user` (`undo`) | N/A | `VERIFIED IN SOURCE`, `VERIFIED IN RUNTIME` (Testbed `002`) |
| `collect_forensics` | `agent_id` | `vigilance-forensics` (`apply`) | None (read-only bundle) | `VERIFIED IN SOURCE`, `VERIFIED IN RUNTIME` (Testbed `002`) |

### 10.3 Fail-Closed Live Gate & Three-Layer Policy Enforcement

Live execution requires **all four** environment switches simultaneously (`VERIFIED IN SOURCE`):
1. `N8N_DRY_RUN=false` (backend)
2. `SOAR_LIVE_ENABLED=true` (n8n)
3. `<action_type>` listed in `SOAR_LIVE_ACTIONS` (n8n)
4. `<agent_id>` listed in `SOAR_ALLOWED_AGENTS` (both backend and n8n)

Hardcoded / non-UI-mutable protections enforced across **all 3 layers**:
- **Layer 1 (`backend/app/services/soar_policy.py` + `soar.py`):** Checked at request creation **and** re-checked at approval (`decide_request` returns `409 POLICY_CHANGED` if mode or allowlist changed since creation). Blocks loopback, link-local, multicast, unspecified, `192.168.0.0/24` (lab LAN), `100.64.0.0/10` (Tailscale CGNAT), IPv4-mapped IPv6 equivalents (`::ffff:...`), protected admin/service usernames (`root, izzat, majdi, administrator, wazuh, ossec, docker`), and manager agent `000`.
- **Layer 2 (`infra/n8n/build_workflow.py` -> `vigilance-response.json`):** `Validate and plan` JavaScript node verifies `Bearer N8N_WEBHOOK_TOKEN` (silently drops unauthorized callers), re-checks action allowlist, IPv4 CIDR/reserved ranges, `SOAR_ALLOWED_AGENTS`, protected accounts, `SOAR_MANAGER_IPS` non-empty before isolation, and agent `000` exclusion.
- **Layer 3 (`infra/wazuh/active-response/linux/vigilance_ar.py` & `windows/vigilance_ar.ps1`):** Re-validates `resp-[0-9a-f]{12}` regex, `op in {apply, undo}`, hardcoded protected CIDRs and protected usernames before running any OS command (`Refused` exits code `3` and logs structured JSON to `active-responses.log`).

### 10.4 n8n Workflow & Endpoint Active Response Architecture

```mermaid
sequenceDiagram
    participant Analyst as "Analyst (UI /soar)"
    participant BE as "Backend soar.py + soar_policy.py"
    participant PG as "Postgres (response_requests)"
    participant N8N as "n8n vigilance-response (HTTP 202)"
    participant WM as "VM100 Wazuh Manager (:55000)"
    participant AR as "Agent Endpoint (vigilance_ar.py/.ps1)"

    Analyst->>BE: "POST /soar/requests (create)"
    BE->>BE: "Layer-1 Policy Check"
    BE->>PG: "Insert pending_approval (+ SHA-256 idempotency)"
    Analyst->>BE: "POST /soar/requests/{id}/decision (approve)"
    BE->>BE: "Re-check execution_mode & Layer-1 Policy"
    BE->>PG: "Set approved -> dispatched"
    BE->>N8N: "POST webhook (Bearer N8N_WEBHOOK_TOKEN)"
    N8N-->>BE: "HTTP 202 onReceived (prevents sync overwrite race)"
    N8N->>N8N: "Validate and plan (Layer-2 JS Policy)"
    alt "dry_run OR document_finding"
        N8N->>N8N: "Build Simulated/Recorded payload"
    else "live endpoint action"
        N8N->>WM: "POST /security/user/authenticate (vigilance-soar)"
        N8N->>WM: "GET /agents?agents_list={id} (verify active + OS)"
        N8N->>WM: "PUT /active-response (!vigilance-*[.cmd])"
        WM->>AR: "execd runs script (Layer-3 Policy Check -> OS change -> active-responses.log)"
    end
    N8N->>BE: "POST /api/v1/soar/callback (Bearer N8N_CALLBACK_TOKEN)"
    BE->>PG: "Update dry_run_completed | succeeded | failed + AuditEvent"
    opt "Rollback (block_ip / isolate_endpoint / disable_user)"
        Analyst->>BE: "POST /soar/requests (action=undo, parent_request_id)"
        Note over Analyst,AR: "Follows identical approval -> dispatch -> callback -> Layer 1-3 pipeline"
    end
```

- **n8n Nodes (`vigilance-response.json`, 11 nodes):** `Approved response webhook` (`onReceived` 202) -> `Validate and plan` -> `Live endpoint action?` (IF `mode == 'live' && endpoint == true`):
  - False branch -> `Simulated or recorded result` -> `Record completion in Vigilance`.
  - True branch -> `Wazuh authenticate` (Basic Auth credential `vigilance-soar-wazuh`) -> `Get agent` (verifies `status === 'active'`, detects Windows `.cmd` suffix) -> `Build Active Response call` -> `Run Active Response` -> `Summarise Wazuh result` -> `Record completion in Vigilance`.
  - Error branch (`continueErrorOutput` on all active nodes) -> `Failure result` (redacts any `Bearer <token>` strings) -> `Record completion in Vigilance`.
- **Wazuh RBAC (`infra/wazuh/soar/setup-soar-credentials.sh`):** Creates dedicated user `vigilance-soar` with two policies scoped **only** to `agent:id:<allowlisted_id>`: `active-response:command` and `agent:read`. Password is piped via `stdin` to `n8n import:credentials`, never stored in `.env` or Git.
- **Linux Script (`vigilance_ar.py`):**
  - `block_ip`: Creates/hooks `iptables`/`ip6tables` chain `VIGILANCE`, inserts `-s`/`-d` `DROP`.
  - `isolate`: Creates chain `VIGILANCE_ISOLATE`, allows `lo` + `allow_ips` (`SOAR_MANAGER_IPS`), drops all other `INPUT`/`OUTPUT`; `undo` removes hooks & deletes chain. **Known Audit Bug (`SEC-03`):** `isolate()` does not check return codes from `run([tool, ...])`.
  - `user`: `usermod -L` + `chage -E 0` (`undo`: `usermod -U` + `chage -E -1`).
  - `forensics`: Captures `ps auxww`, `ss -tunap`, `last -n 50`, `getent passwd`, auth log tail into `/var/ossec/active-response/vigilance-forensics/<request_id>/`.
- **Windows Script (`vigilance_ar.ps1`):** `netsh advfirewall` (`Vigilance-Block-<ip>`, `Vigilance-Isolate-Allow-<ip>`, plus `Vigilance-Isolate-Allow-Tailscale` for `tailscaled.exe`), `net user <name> /active:no|/active:yes`, PowerShell forensic collection, `-WhatIf` + `-InputJson` test harness.
- **Runtime Verification (`VERIFIED IN RUNTIME` on VM101 `soar-testbed` agent `002`, `2026-12-09`):** Live execution of all 4 actions + 3 reversals (`block_ip`/`unblock_ip` on `203.0.113.7`, `isolate_endpoint`/`release_endpoint`, `disable_user`/`enable_user` on `soartest`, `collect_forensics`) confirmed `7/7` `succeeded` in API and `result: "ok"` in container `active-responses.log`, with iptables chains clean post-undo. Real laptop endpoint (`001`) remained completely un-allowlisted and untouched.

---

## 11. Database Architecture & Reliability

PostgreSQL `17.6` hosts two databases (`infra/postgres/init.sql` creates `n8n`; `vigilance` is `POSTGRES_DB` default):

### 11.1 Data Dictionary (`VERIFIED IN SOURCE`)

**Database `vigilance`, schema `public` (`backend/app/database/models.py`):**

| Table | PK & Unique/Indexes | Important Columns & Types | Purpose |
|---|---|---|---|
| `alerts` | PK `id`; Unique+Idx `alert_id` | `timestamp`, `rule_id`, `rule_description`, `severity` (Int), `agent_id`, `agent_name`, `full_event` (JSON), `created_at` (TZ) | Deduplicated Wazuh Indexer alerts synced to Vigilance. |
| `investigation_cases` | PK `id`; Unique+Idx `case_id`; Idx `alert_id`, `lifecycle_status` | `origin`, `status`, `security_assessment`, `lifecycle_status` (def `'new'`), `assigned_to`, `disposition`, `resolution_summary`, `resolved_at`, `closed_at`, `review_decision`, `review_note`, `reviewed_at`, `created_at`, `updated_at` | Dashboard case list, human SOC workflow state, and analyst review overlay. |
| `audit_events` | PK `id`; Idx `created_at`, `action` | `actor`, `action`, `resource`, `result`, `context` (JSON) | Append-only audit trail (never updated/deleted by API). |
| `response_requests` | PK `id`; Unique+Idx `request_id`; Unique `idempotency_key`; Idx `case_id`, `parent_request_id`, `status` | `action_type`, `target`, `agent_id`, `reason`, `dry_run` (Bool), `execution_mode` (`'dry_run'\|'live'`), `requested_by`, `decided_by`, `decision_note`, `decided_at`, `dispatched_at`, `completed_at`, `execution_id`, `result` (JSON), `created_at`, `updated_at` | SOAR approval, dispatch, n8n callback, and undo linkage. |

**Database `vigilance`, schema `agents` (`agents/vigil-agents/vigil/core/database.py` — SQLite in tests):**

| Table | Keys / Constraints | Purpose |
|---|---|---|
| `cases` | PK `case_id`; Idx `alert_id` | Authoritative AI case record (`status`, `alert_json`). |
| `agent_runs` | PK `run_id`; FK `case_id -> cases.case_id`; Idx `(case_id, agent_id)` | Per-agent execution records (`provider`, `model_id`, `result_json`). |
| `evidence` | PK `evidence_id`; FK `case_id -> cases.case_id` | Normalized `EvidenceRecord` JSON payloads. |
| `tool_calls` | PK `call_id`; FK `run_id -> agent_runs.run_id` | Bounded tool invocation audit & status (`duplicate`, etc.). |
| `memories` | PK `id`; Idx `(case_id, agent_id)` | Case-scoped agent working memory JSON. |
| `model_assignments` | PK `agent_id` | Persists chosen `(provider, model_id)` per agent across restarts. |
| `model_capabilities` | Composite PK `(provider, model_id)` | Stores probe capability metadata & timestamps. |
| `delegations` | PK `id` | Records orchestrator -> specialist delegation events. |
| `reports` | PK+FK `case_id -> cases.case_id` | Grounded `CaseReport` JSON blob. |
| `jobs` | PK `job_id`; FK `case_id -> cases.case_id`; Unique `idempotency_key`; Idx `(status, created_at)` | Worker job queue with `attempts`, `payload_hash`, `lease_owner`, `lease_expires_at`, `heartbeat_at`. |
| `threat_intel_cache` | Composite PK `(indicator, provider)` | 168-hour VirusTotal hash response cache. |

### 11.2 Entity Relationship Diagram (`VERIFIED IN SOURCE`)

```mermaid
erDiagram
    ALERTS {
        int id PK
        string alert_id UK
        int severity
        json full_event
    }
    INVESTIGATION_CASES {
        int id PK
        string case_id UK
        string alert_id
        string lifecycle_status
        string review_decision
    }
    RESPONSE_REQUESTS {
        int id PK
        string request_id UK
        string case_id
        string parent_request_id
        string idempotency_key UK
        string status
        string execution_mode
    }
    AUDIT_EVENTS {
        int id PK
        string actor
        string action
        string resource
    }
    AGENTS_CASES {
        text case_id PK
        text alert_id
        text status
    }
    AGENTS_JOBS {
        text job_id PK
        text case_id FK
        text status
        text lease_owner
    }
    AGENTS_AGENT_RUNS {
        text run_id PK
        text case_id FK
        text agent_id
    }
    AGENTS_TOOL_CALLS {
        text call_id PK
        text run_id FK
        text tool_name
    }
    AGENTS_EVIDENCE {
        text evidence_id PK
        text case_id FK
    }
    AGENTS_REPORTS {
        text case_id PK
        text report_json
    }

    ALERTS ||..o{ INVESTIGATION_CASES : "app-level alert_id"
    INVESTIGATION_CASES ||..|| AGENTS_CASES : "app-level case_id"
    INVESTIGATION_CASES ||..o{ RESPONSE_REQUESTS : "app-level case_id"
    RESPONSE_REQUESTS o|..o| RESPONSE_REQUESTS : "app-level parent_request_id"
    AGENTS_CASES ||--o{ AGENTS_JOBS : "SQL FK"
    AGENTS_CASES ||--o{ AGENTS_AGENT_RUNS : "SQL FK"
    AGENTS_CASES ||--o{ AGENTS_EVIDENCE : "SQL FK"
    AGENTS_CASES ||--o| AGENTS_REPORTS : "SQL FK"
    AGENTS_AGENT_RUNS ||--o{ AGENTS_TOOL_CALLS : "SQL FK"
```

*(Dotted lines denote application-level logical references without DB foreign-key constraints; solid lines denote real SQL FKs.)*

### 11.3 Background Worker & Reliability Model (`vigil/workers/investigation_worker.py`, `vigil/core/database.py`)
- **Queue Mechanics:** Single/multi-worker safe `claim_job()` atomically checks `attempts < 3` AND `(status == 'queued' OR (status == 'running' AND lease_expires_at < now))` and updates `lease_owner`, `lease_expires_at` (`now + 120s`), and `heartbeat_at`.
- **Heartbeat:** While executing LangGraph `ainvoke`, `_heartbeat()` renews the lease periodically in the background.
- **At-Least-Once, NOT Exactly-Once:** If `agents-worker` crashes or takes >120s without heartbeating, another claim recovers the job up to `max_attempts = 3`. Repeated `save_evidence` / `save_report` calls upsert cleanly, though intermediate specialist runs may re-execute.
- **Schema Evolution Risk:** Both `backend/app/database/init_db.py` and `agents/vigil/core/database.py` use `create_all()` plus hardcoded additive `ALTER TABLE` lists (`init_db.py#L22-L35`); `alembic` in `requirements.txt` is unused. Future destructive/type-changing column edits cannot be rolled out automatically.

---

## 12. Infrastructure, Defensive Security Architecture & Observability

### 12.1 Compose Files & Runtime Status (`VERIFIED IN SOURCE` & `VERIFIED IN RUNTIME`)
- **`compose.remote.yaml` (Active VM101 Lab Stack):** Runs 7 default services (`postgres`, `wazuh-tunnel`, `agents-api`, `agents-worker`, `backend`, `frontend` on `0.0.0.0:8080`, `n8n` on `0.0.0.0:5678`) + optional `--profile soar-testbed` (`soar-testbed`, `NET_ADMIN`, `cap_add`). On `2026-12-09`, all `8/8` containers were `Up` and healthy (`overall: "healthy"`, DB latency `46ms`, Wazuh Manager `236ms`, Indexer `277ms`, `vigil_agents` `45ms`, `n8n` `29ms`).
- **`compose.yaml` (Local Dev Stack):** Expects external `wazuh-docker_default` network or local `.env`.
- **`docker-compose.yml` (Legacy Leftover):** Reintroduced by merge `74dfaef` (from `18bfc6b`), uses old `vigil_user` naming; harmless while explicit `-f compose.remote.yaml` is used, but `docker compose` without `-f` prefers `compose.yaml`.
- **Nginx Hardening (`frontend/nginx.conf`):** Disables `server_tokens`, adds `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy`, and sets `proxy_read_timeout 125s` to outlast backend's `120s` LLM probe timeout.

### 12.2 Defensive Security Findings Ledger

| ID | Severity | Component | Evidence | Defensive Impact & Precondition | Existing Mitigation | Recommendation | Status |
|---|---|---|---|---|---|---|---|
| `SEC-01` | **High** | `backend` + `frontend` (`system.py`, `main.py`, `compose.remote.yaml`) | `VERIFIED IN SOURCE` (`auth.enabled=False`), `VERIFIED IN RUNTIME` (`8080` & `5678` bound `0.0.0.0`) | Anyone with network reachability to VM101 `:8080` can approve/reject SOAR, delete alerts/cases, and overwrite cloud LLM API keys without login. | Relies on Tailscale ACL / private LAN + `.env` live switches + protected target lists. | Add session/JWT/OIDC authentication before exposing outside trusted lab subnet; bind ports to Tailscale/loopback IPs. | Open (known lab limitation) |
| `SEC-02` | **High** | `backend/app/integrations/*`, `n8n` HTTP nodes | `VERIFIED IN SOURCE` (`WAZUH_VERIFY_SSL=false`, `allowUnauthorizedCerts: true`) | Self-signed certs without CA pinning allow MitM on Manager/Indexer traffic across untrusted hops. | Traffic rides inside Tailscale WireGuard or SSH tunnel (`127.0.0.1:9200`). | Mount Wazuh `root-ca.pem` (as done in `docker-compose.yml` template) and enable TLS verification. | Open |
| `SEC-03` | **Medium** | `infra/wazuh/active-response/linux/vigilance_ar.py` (`isolate()`) | `VERIFIED IN SOURCE` | `isolate()` ignores return codes of `run(["iptables", ...])`; if iptables fails (missing permissions/module), script still logs `result: "ok"`. | Smoke-tested successfully inside privileged `soar-testbed` (`NET_ADMIN`). | Check return codes in `isolate()` (raise `RuntimeError` like `block_ip()` and `user()`). | Open |
| `SEC-04` | **Medium** | `backend/app/api/soar.py` (`retry_dispatch`, L275) | `VERIFIED IN SOURCE` | Retrying an `approved` row after an `.env` mode change skips Layer-1 backend re-validation. | Layer-2 n8n `Validate and plan` still rejects mismatched mode/allowlist and returns `failed`. | Call `_mode()` + `_check_target()` inside `retry_dispatch()` for parity with `decide_request()`. | Open |
| `SEC-05` | **Medium** | AI Agent Runtime (`runtime.py`, `validation.py`) | `VERIFIED IN SOURCE` | Untrusted Wazuh log payloads can attempt prompt injection, and `EvidenceValidator` cannot semantically verify arbitrary LLM prose in `narrative`. | Tools strictly read-only; zero SOAR access; structured claim checks + banned-phrase filter. | Keep SOAR AI-isolated; educate analysts to inspect cited `evidence_id` records during review. | Residual Risk |
| `SEC-06` | **Medium** | `vigil/llm/adapter.py` & `threat_intel/connector.py` | `VERIFIED IN SOURCE` | Selected alert fields/context are transmitted to external Cloud LLM APIs; file hashes sent to VirusTotal. | Never uploads raw files; VT lookup gated by `should_enrich_hash`. | Document data-egress boundary in thesis/policy; sanitize PII/secrets before submitting alerts if needed. | Residual Risk |
| `SEC-07` | **Low-Med** | `backend/app/services/audit.py` | `VERIFIED IN SOURCE`, `VERIFIED IN RUNTIME` | `audit_events` attributes every action to `"local-analyst (unauthenticated)"`, preventing individual accountability. | Append-only DB model (no delete/update routes). | Populate `actor` from authenticated identity once `SEC-01` is implemented. | Open |
| `SEC-08` | **Low** | `infra/n8n/build_workflow.py` (`VALIDATE`) | `VERIFIED IN SOURCE` | JS IPv6 validation rejects `::1` and `::` (and mapped `::ffff:...`), but omits `fe80::/10` / `ff00::/8`. | Backend Layer-1 (`ipaddress` module) & Endpoint Layer-3 scripts block link-local/multicast IPv6 cleanly. | Align Layer-2 JS validator with IPv6 `fe80`/`ff` prefix checks. | Open |
| `SEC-09` | **Low** | `docker-compose.yml`, `setup-soar-credentials.sh`, `Soar.tsx` | `VERIFIED IN SOURCE` | Legacy `docker-compose.yml` creates root confusion; `setup-soar-credentials.sh` fails on re-run (`vigilance-soar` exists); `Soar.tsx` undo modal is silent when reason < 10 chars. | `compose.remote.yaml` explicit in deploy scripts; validation still protects backend. | Remove/archive legacy `docker-compose.yml`, add idempotency handling to credential setup, show inline helper text in undo modal. | Open |
| `SEC-10` | **Operational** | Live VM101 DB (`response_requests`) | `VERIFIED IN RUNTIME` (`2026-12-09`) | Live DB contains informal test `reason` strings created during SOAR verification on Dec 8. | Deletable via UI/API (`DELETE /api/v1/soar/requests/{id}`), as none are stuck `dispatched`. | Delete those test request rows from `/soar` UI before panel demo/screenshots. | Actionable |

### 12.3 Observability & Operational Gaps
- **Available:** `/api/v1/health` checks 5 dependencies with latency in ms; Postgres `audit_events` tracks all API mutations; agent `active-responses.log` records structured JSON execution details.
- **Missing:** No Prometheus metrics/OpenTelemetry export despite `opentelemetry-api` in `backend/requirements.txt`; SOAR status `"succeeded"` confirms **Wazuh API accepted/queued the Active Response delivery**, not endpoint completion (endpoint outcome must be verified on endpoint logs or forwarded Wazuh alerts).

---

## 13. Testing, Evaluation, Feature Matrix, E2E Walkthroughs & Tech Debt

### 13.1 Test Catalog & Verification Status

| Suite Location | Scope & Test Functions | What Is Tested vs Mocked | Audit Verification Status |
|---|---|---|---|
| `agents/vigil-agents/tests/` (20 test files: `unit/`, `integration/`, `security/`, `e2e/`) | ~47 test functions covering blueprints, credentials (`0o600`), runtime rounds/dedup, NVIDIA SSE streaming, lease recovery, Wazuh `_source`/hash normalization, VT gate, narrative preservation, `EvidenceValidator`, hardening | In-memory SQLite + mocked HTTP transports (offline/deterministic; no live Wazuh/LLM calls) | **52/52 passed** in `VERIFIED BY EXISTING TEST RECORD` (`42a500f`, `2026-12-07`); **NOT RUN** during this Dec 9 read-only audit |
| `backend/tests/` (`test_soar_policy.py` 13 tests, `test_soar_api.py` 14 tests) | 27 pytest functions covering IPv4/IPv6/LAN/Tailscale/user/agent000 guardrails, create/approve/reject/dispatch/callback/undo API state machine & `409 POLICY_CHANGED` | FastAPI `TestClient` + SQLite DB + mocked `_dispatch` | **NOT RUN IN THIS AUDIT** (`VERIFIED IN SOURCE` only; commit `5ec546e`) |
| `infra/n8n/tests/policy.test.mjs` | 18 Node assertions testing all n8n Code nodes (`Validate and plan`, `Simulated`, `Build Active Response call`, `Failure result`) | Executes actual extracted JS from `vigilance-response.json` | **NOT RUN IN THIS AUDIT** (`VERIFIED IN SOURCE` only) |
| `infra/wazuh/active-response/tests/` (`test_vigilance_ar.py` 12 tests, `smoke-linux.sh`, `windows/tests/run-whatif.ps1`) | Linux AR validation/commands with mocked runner + Docker iptables smoke test + Windows `-WhatIf` validation | Mocked `run` in pytest; real `iptables` in `smoke-linux.sh`; safe `-WhatIf` on Windows | **NOT RUN IN THIS AUDIT** (`VERIFIED IN SOURCE` only) |
| Frontend (`frontend/`) | TypeScript typecheck + Vite bundle (`tsc -b && vite build`) + headless desktop/mobile visual render (`1440x900` & `390x844`) | Production static build + live VM101 UI screenshots | Passed at `1570d19` (`VERIFIED BY EXISTING TEST RECORD`; `Soar.tsx` later updated in `5ec546e` and running live in `frontend` container) |

### 13.2 Feasible FYP Evaluation Metrics Protocol (No Fabricated Baselines)

| Metric | Definition & Denominator | Collection Protocol | Baseline / Limitations |
|---|---|---|---|
| **Investigation Completion Rate** | `completed cases / total submitted cases` across controlled alert corpus | Query `agents.jobs` / `/api/v1/ai/investigations` after batch of $N$ test alerts (e.g., 15 runs across 3 scenarios) | Compare online Cloud LLM mode vs deterministic offline mode; watch rate limits. |
| **End-to-End Investigation Latency** | `report.updated_at - job.created_at` (seconds) | Measure via DB timestamps per model provider (e.g., NVIDIA Nemotron thinking vs faster DeepSeek/GPT models) | Cloud network variance affects latency; report median & IQR. |
| **Evidence-Reference Validity** | `% of observed_facts passing EvidenceValidator reference & claim checks` | Automated check across all generated `CaseReport` JSONs | Measures structural grounding, **not** semantic narrative accuracy. |
| **Human-Audited Narrative Accuracy** | `% of model narrative claims verified accurate against raw Wazuh `_source` by reviewer` | Dual student/supervisor manual checklist on $N$ sampled reports | Replaces automated claim verification for free-text summaries. |
| **SOAR Guardrail Enforcement Rate** | `% of disallowed targets rejected across Layer 1, Layer 2, Layer 3` | Attempt controlled invalid inputs (LAN IP, Tailscale IP, `root`, `majdi`, agent `000`/`001` in live mode) | Expected 100% `422`/`409`/refusal without altering endpoints. |
| **SOAR Execution & Rollback Latency** | Time from `Approve` click -> `active-responses.log` entry -> `Undo` restoration | Compare `decided_at` / `completed_at` with `soar-testbed` `active-responses.log` timestamps | Confirms full apply + rollback cycle on disposable container `002`. |

### 13.3 Feature & Maturity Matrix

| Feature Area | Intended Goal | Source State | Deployed VM101 State | Overall Maturity |
|---|---|---|---|---|
| **Wazuh Alert Sync & Browse** | Pull/dedup Wazuh alerts & inspect JSON | Complete (`routes.py`, `Alerts.tsx`) | Verified healthy & syncing (`277ms` indexer) | **Deployed & Verified** |
| **Multi-Agent AI Investigation** | Triage, Malware, Hunter orchestrated by Orchestrator | Complete (`vigil-agents`) | Verified healthy (`connector_mode: wazuh`) | **Deployed & Verified** |
| **UI-Managed LLM Keys & Probes** | Write-only keys + model selection + 120s probe | Complete (`ai_settings.py`, `Settings.tsx`) | Verified healthy on VM101 | **Deployed & Verified** |
| **VirusTotal Hash Enrichment** | Safe hash-only reputation + 7-day cache | Complete (`VirusTotalHashConnector`) | Active if `VIRUSTOTAL_API_KEY` set | **Implemented (Key-Gated)** |
| **Human Case Lifecycle & Review** | Separate SOC workflow states & review decisions | Complete (`investigations.py`, `IncidentDetail.tsx`) | Live on VM101 | **Deployed & Verified** |
| **Approval-Gated SOAR (Dry-Run & Live)** | n8n async workflow + 3-layer policy + Active Response + Undo | Complete (`soar.py`, `vigilance-response.json`, AR scripts) | Verified **7/7 live actions+undos** on `soar-testbed` `002` | **Deployed & Verified (Testbed)** |
| **Real Endpoint Rollout (`001` Windows)** | Run Windows `.cmd`/`.ps1` on production/laptop hosts | Scripts authored + `-WhatIf` tested | Intentionally **NOT** allowlisted for safety | **Implemented, Safety-Gated** |
| **User Authentication & RBAC** | Multi-analyst login & attribution | Not implemented (`auth.enabled=False`) | Open on lab Tailscale port `:8080` | **Missing / Planned** |
| **Alert Grouping & Dedicated IOC Tab** | Auto-cluster noisy alerts + IOC summary tab | Explicitly cancelled prior to implementation | Not implemented | **Deferred** |

### 13.4 Sanitized End-to-End Scenario Walkthroughs

1. **Normal E2E Flow (Brute Force -> Investigation -> Live Containment -> Rollback):**
   - Repeated failed SSH logins on `soar-testbed` (`002`) generate Wazuh alert -> `POST /alerts/sync` stores deduplicated alert -> `POST /ai/investigations/from-alert/{id}` queues job -> `OrchestratorAgent` delegates `TriageAgent` + `HunterAgent`, surfaces grounded `CaseReport` with attacker external IP -> Case transitions to `awaiting_review` -> Analyst approves findings, goes to `/soar?case_id=...`, creates `block_ip` for `203.0.113.7` on `002` -> Analyst clicks **Approve and run** -> n8n authenticates as `vigilance-soar`, dispatches `!vigilance-block-ip` -> `002` inserts `VIGILANCE` iptables `DROP` -> Callback updates status `succeeded` -> Analyst clicks **Unblock IP**, creates undo request, approves -> `iptables` rule removed.
2. **Failure & Negative Walkthroughs:**
   - **Cloud LLM Outage / Unconfigured Key:** If no key is stored, `AgentRuntime` automatically runs deterministic `_offline_plan()`; if a key is configured but upstream returns `403`/`5xx`/timeout, worker fails cleanly and records sanitized error without fabricating findings.
   - **Wazuh Unreachable:** `/api/v1/health` degrades (`wazuh_manager`/`wazuh_indexer` error reported); n8n live flow catches HTTP failure via `Failure result` node (redacts bearer tokens) and calls `/soar/callback` with `status="failed"`.
   - **Protected Target / Mode Mismatch:** Trying `block_ip` on `<VM100_LAN_IP>` or `disable_user` on `majdi` fails immediately with `422 PROTECTED_TARGET`. Switching `.env` between `dry_run` and `live` blocks stale pending approvals with `409 POLICY_CHANGED`.
   - **Duplicate Job / Worker Crash:** Duplicate `X-Idempotency-Key` with same payload returns existing `case_id` (mismatch returns `409`). Mid-job worker crash recovers automatically after 120s lease expiry up to 3 attempts.

### 13.5 Technical Debt & Prioritized Roadmap

| Priority | Item | Scope & Acceptance Criteria |
|---|---|---|
| **P0 (Pre-Demo)** | **Scope Lock + Test DB Cleanup** | Freeze new features; focus viva evaluation strictly on 3 core scenarios (Brute Force, Suspicious File/EICAR, Benign False Positive); delete informal Dec 8 test rows via `/soar` UI. |
| **P1 (Quick Fixes)** | **Fix `SEC-03`, `SEC-04`, `SEC-09`** | Add return-code checks to `isolate()` in `vigilance_ar.py`; add `_check_target` parity to `retry_dispatch` in `soar.py`; add `<10` char inline error in `Soar.tsx` undo modal; remove legacy `docker-compose.yml` after verifying unused. |
| **P2 (Audit Hygiene)** | **Run Full Test Suites Locally After Sync** | Pull `origin/main` to laptop (when ready) and execute `pytest` in `backend/tests`, `agents/vigil-agents/tests`, `infra/wazuh/active-response/tests`, and `node infra/n8n/tests/policy.test.mjs`, logging clean outputs for Chapter 4. |
| **P3 (Post-FYP / Hardening)** | **Auth + TLS Verification (`SEC-01`, `SEC-02`)** | Add analyst authentication (JWT/OIDC session) replacing `"local-analyst"` and enable CA-verified TLS to Wazuh Manager/Indexer. |

---

## 14. IIUM FYP Academic Handoff *(Provisional — Subject to Official FYP Document Verification)*

> **Academic Missing-Documents Notice:** Official IIUM FYP registration forms, approved project title, supervisor name, official FYP category confirmation, rubric, and team task-split agreement are **not present in the repository**. Framing below uses **System Development** provisionally (`context.md/VIGILANCE_PROJECT_CONTEXT.md` confirms university FYP in SIEM/SOAR/AI SOC). Do not treat generated suggestions as official student-authored text or invent academic citations.

### 14.1 Provisional Chapter Mapping & Traceability

| Chapter (System Development) | Grounded Source Content Available | Traceability Link (`Problem -> Outcome`) |
|---|---|---|
| **Ch. 1 — Introduction** | **Problem:** Alert overload & manual context gathering in raw Wazuh UI (`Alerts` / `Endpoints`), risk of unverified AI hallucinations or unsafe auto-remediation. **Objective:** Bounded read-only AI investigation + human-approved reversible SOAR. **Out-of-Scope:** DDoS/SQLi/phishing coverage, autonomous containment without human approval, production Windows rollout (`001` kept read-only). | Alert fatigue + unsafe AI -> Bounded 4-agent pipeline + 3-layer SOAR guardrails |
| **Ch. 2 — Literature Review** | Third-party baseline comparisons: **Wazuh** (native SIEM/FIM/SCA/AR), **DFIR-IRIS** (case/IOC workbench — conceptually similar case lifecycle), **n8n** (visual SOAR), **LangGraph** (stateful AI orchestration). *Student must supply peer-reviewed academic citations independently.* | Existing SIEM lacks AI synthesis + existing SOAR lacks read-only LLM grounding -> Hybrid integration |
| **Ch. 3 — Methodology** | Multi-tier architecture (`React/FastAPI/LangGraph/Postgres/n8n/Wazuh`), Postgres dual-schema ERD (`Section 11`), API contracts (`Section 6`), fail-closed SOAR state diagrams (`Section 10`). *Do not claim formal Scrum/Agile without sprint artifacts.* | Requirements -> Architecture, ERD, API & Policy Specs |
| **Ch. 4 — Implementation & Evaluation** | Working Docker stack on VM101 (`Section 12`), live AI + VT + Wazuh integration (`Sections 7-9`), live 7/7 SOAR testbed verification (`Section 10.4`), plus evaluation framework (`Section 13.2`). | Implementation -> Unit/Policy Tests + Live Testbed Verification |
| **Ch. 5 — Conclusion** | Demonstrates safe, auditable AI+SOAR workflow without compromising endpoint stability; limitations include unauthenticated lab UI (`SEC-01`), Linux-over-Tailscale isolation limitation, pull-based alert sync. | Verified achievements + honest engineering limitations |

### 14.2 FYP 1 Prototype vs. FYP 2 Working-System Readiness
- **FYP 1 (Design & High-Fidelity Prototype):** Exceeded — full UI, mock connector, deterministic offline pipeline, ERD, and dry-run SOAR work independently of live endpoints.
- **FYP 2 (Working Integrated System):** Achieved on lab infrastructure (VM100 + VM101) — live Wazuh telemetry sync, live multi-agent cloud LLM investigation, and live reversible containment proven on `soar-testbed` (`002`). Remaining academic tasks before viva: clean demo data (`SEC-10`), run and screenshot automated test suites, and collect quantitative evaluation tables across **3 focused scenarios**:
  1. **Scenario 1 — Brute Force / Unauthorized Access (`soartest` / SSH on `002`):** Sync alert -> AI Triage+Hunter -> Approve `block_ip` (`203.0.113.7`) -> verify `iptables` -> Approve `unblock_ip`.
  2. **Scenario 2 — Suspicious File Indicator (harmless EICAR test file on `002`):** Wazuh FIM hash -> AI MalwareAgent + VT reputation -> Approve `collect_forensics` -> inspect generated forensic bundle.
  3. **Scenario 3 — Benign / Negative Guardrail Test:** Benign alert -> AI reports `inconclusive`/`needs_review` -> `document_finding` only; additionally demonstrate policy blocking protected LAN IP or `majdi`/`root` (`422 PROTECTED_TARGET`) and dry-run vs live mode lock (`409 POLICY_CHANGED`).

### 14.3 Viva / Examiner Q&A (Source-Backed)
- **Beginner Q: *"Why did you build Vigilance if Wazuh already has a dashboard and Active Response?"***
  - **A:** Wazuh excels at telemetry detection and rule matching (`4.14.10`), but analysts still manually correlate across indices, CVEs, VirusTotal, and event timelines. Vigilance adds case-centric lifecycle tracking, 4 evidence-grounded AI specialists, human review, and an auditable approval/undo SOAR workflow (`soar.py` + n8n) before calling Wazuh Active Response.
- **Intermediate Q: *"How do you prevent the AI from hallucinating or accidentally blocking your own server / team accounts?"***
  - **A:** Two architectural barriers: (1) AI tools are 100% read-only (`ToolRegistry` allowlists, zero SOAR access) and checked by `EvidenceValidator` against fetched `EvidenceRecord` items (`vigil/core/validation.py`); (2) SOAR enforces three independent policy layers (`soar_policy.py`, n8n `Validate and plan`, and endpoint scripts) protecting lab LAN, Tailscale CGNAT, manager `000`, and admin/system accounts, plus a 4-switch live gate and explicit human approval + undo.
- **Advanced Q: *"How does n8n avoid race conditions and maintain least-privilege access to Wazuh?"***
  - **A:** Backend transitions requests to `dispatched` before calling n8n's webhook (`responseMode: "onReceived"` returning `HTTP 202`), eliminating synchronous callback overwrite races; callback completion rejects non-`dispatched` states (`409`). n8n authenticates to Wazuh using dedicated RBAC user `vigilance-soar` (`setup-soar-credentials.sh`), restricted strictly to `active-response:command` and `agent:read` on allowlisted agent IDs, with credentials stored encrypted inside n8n rather than `.env` or Git.

### 14.4 AI Assistance Transparency Note
This handoff document and substantial portions of the codebase's structured documentation/implementation commits (`Co-Authored-By: Claude Opus 5.5` in commit logs; Antigravity audit analysis) involved AI-assisted software engineering and auditing. Students must independently review all claims against source files, supply official IIUM citations/methodology text, verify personal contribution logs, and run local verification tests before final submission.

---

## 15. Evidence Discrepancies & Open Questions Index

1. **Source Divergence (`VERIFIED IN SOURCE` / `VERIFIED IN RUNTIME`):** Local workspace (`1570d19`) is 8 commits behind `origin/main` (`a5aa90b`), and live VM101 (`32beb11`) is 1 commit behind `origin/main` (`a5aa90b`). Student should fast-forward local `main` when ready to edit or run full local tests.
2. **Untested Commits Locally (`UNKNOWN` until run):** `backend/tests/*` (27 tests), `infra/n8n/tests/policy.test.mjs` (18 assertions), and `infra/wazuh/active-response/tests/*` have **not** been executed in this audit — run locally after syncing `origin/main` to convert status from `VERIFIED IN SOURCE` to `VERIFIED BY AUDIT TEST`.
3. **Uninspected Runtime Internals (`UNKNOWN`):** Direct VM100 Wazuh manager `ossec.conf` XML files, exact forensic bundle filenames inside live container path `/var/ossec/active-response/vigilance-forensics/resp-c7ea4e19027e`, and encrypted contents of n8n's database were not directly inspected via SSH to VM100 during this pass (VM100 manager health and `vigilance-soar` RBAC functionality were confirmed indirectly via VM101 `/health` and 7 live Active Response executions).
4. **Docker DNS Aliases (`VERIFIED IN SOURCE` & `VERIFIED IN RUNTIME`):** Nginx proxies `/api/` to `http://backend:8000` (`frontend/nginx.conf`) because `compose.remote.yaml` declares `aliases: [backend, agents-api]` on `wazuh-tunnel`'s `vigilance` network attachment, cleanly routing into the shared network namespace (`200 OK` verified live on VM101).
5. **Academic Governance (`UNKNOWN`):** Official IIUM FYP proposal/title approval, supervisor name, team workload split, and assessment rubric remain outside the repository.
