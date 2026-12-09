# Vigilance AI — Methodology & Technical Evidence for FYP1 Chapter 3

**Document Type:** Read-Only Documentation Evidence Extraction  
**Extraction Date (UTC):** `2026-12-09T13:26Z`  
**Verified Frozen Baseline:** `feat/fyp-stabilization` / `fyp1-functional-freeze` / `ui/visual-refinement` at `df81d0aa80be4bb7147a6e4f3567592c83f7c7e5` (`df81d0a`)  
**Source Artifacts Reused:** Git repository history (`0577830`–`df81d0a`), [backend/app/database/models.py](./backend/app/database/models.py), [backend/app/database/init_db.py](./backend/app/database/init_db.py), [agents/vigil-agents/vigil/core/database.py](./agents/vigil-agents/vigil/core/database.py), [agents/vigil-agents/vigil/core/models.py](./agents/vigil-agents/vigil/core/models.py), [backend/app/api/investigations.py](./backend/app/api/investigations.py), [backend/app/api/soar.py](./backend/app/api/soar.py), [VIGILANCE_DEPLOYMENT_VERIFICATION.md](./VIGILANCE_DEPLOYMENT_VERIFICATION.md), [VIGILANCE_FULL_SYSTEM_QA_REPORT.md](./VIGILANCE_FULL_SYSTEM_QA_REPORT.md), and [VIGILANCE_QA_DEPLOYMENT_HANDOFF.md](./VIGILANCE_QA_DEPLOYMENT_HANDOFF.md).

---

## 1. Actual Development Milestones from Git History

All dates, hashes, and branch states below are directly verified from `git log --all` (`28` reachable commits on `feat/fyp-stabilization` plus `18bfc6b` on `origin/docker-deployment`):

| Date | Commit / Ref | Branch Context | Verified Milestone Scope |
|---|---|---|---|
| `2026-11-02` | `0577830` | `main` ancestor | **Initial Backend Prototype:** FastAPI backend core, DB models, Wazuh Manager/Indexer connectors (`20` files, `+2,433` lines). |
| `2026-11-08` | `cc2033c`, `2a4b9b7`, `a3bec8e` | `main` ancestor | Early repository context & documentation setup (`context.md`). |
| `2026-11-09` | `1889715` | `main` ancestor | **Core Multi-Agent & UI Architecture:** Added `agents/vigil-agents` service (`orchestrator`, `triage`, `malware`, `hunter`), React + Vite dashboard, and backend `/ai/*` investigation routes (`179` files, `+12,678 / -120` lines). |
| `2026-11-11` | `ba8a326`, `978e5ba` | `main` ancestor | **Repository Sync & System Writeup:** Added 20-chapter implementation & architecture reference under `writeup/01`–`99` (`+2,832` lines in `978e5ba`). |
| `2026-11-17` | `18bfc6b` | `origin/docker-deployment` (side branch) | **Containerization Baseline:** Added Dockerfiles, Nginx config, and `docker-compose.yml` (`9` files, `+169` lines). |
| `2026-11-27` | `3d03d31` | `main` ancestor | **Remote Split-Host Deployment & Persistence Updates:** Added `compose.remote.yaml`, SSH tunnel service (`infra/ssh-tunnel`), alerts/SOAR/incidents API & UI refinements, and `IZZAT_PROJECT_HANDOFF.md` (`24` files, `+1,453 / -34`). |
| `2026-12-07` | `42a500f`, `f00650d`, `1570d19` | `main` (`origin/main` ancestor / local `main`) | **Server Reconciliation & UX Hardening:** Reconciled VM101 setup, fixed SOAR `lastNode` callback overwrite, agent narrative handling, PostgreSQL alert sync counts, `model_probe_failed` reporting, and accessibility/layout polish. |
| `2026-12-08` | `74dfaef`, `fdc3a5f`, `5ec546e`, `a2bcf71`, `8acd34b`, `32beb11`, `a5aa90b` | `soar-live-response` -> `origin/main` | **Human-Approved Live SOAR & Active Response:** Added 8-action `soar_policy.py`, `n8n` `build_workflow.py` + `vigilance-response.json`, Linux `vigilance_ar.py`, Windows `vigilance_ar.ps1`, Docker `soar-testbed` (`agent 002`), credential helper, and `infra/soar-deploy.sh`. |
| `2026-12-09` | `1338fcd` | `feat/fyp-stabilization` | **FYP1 Stabilization & Simplification:** Conservative alert classification & raw-detail drawer, readable incident summary + uncertainty section, AR error propagation, SOAR retry policy parity, and frontend/SOAR regression tests (`16` files). |
| `2026-12-09` | `21ae8d0` | `feat/fyp-stabilization` (`rollback-21ae8d0`) | **Fail-Closed Cloud Privacy & Private Bindings:** Added `VIGIL_CLOUD_EGRESS_MODE=disabled` + synthetic fixture hash gate (`privacy_gate.py`), private `FRONTEND_BIND_IP` & `N8N_BIND_IP` compose defaults, and deployed verified baseline to VM101. |
| `2026-12-09` | `09fc7b1`, `3839fac`, `baec0ef`, `5346f77`, `6b2e91e`, `d3562f5` | `qa/full-system-qa` -> `feat/fyp-stabilization` | **Parallel Swarm QA & 16 Bug Fixes:** Consolidated functional fixes across frontend (`ConfirmDialog`/Settings/Alerts/IncidentDetail/Overview/SOAR/Endpoints/AuditLogs), backend (`NULL` severity counts, whitespace search, closed metadata edits, `_csv()` default fallback), and SOAR/n8n/AR parity (`231` verified PASS checks, `0` FAIL) and deployed to VM101. |
| `2026-12-09` | `df81d0a` | `feat/fyp-stabilization`, tag `fyp1-functional-freeze`, branch `ui/visual-refinement` | **BUG-01 4-Layer Test Parity & Functional Freeze:** Added remaining special IPv4 / IPv4-mapped test cases (`0.0.0.0/8`, `224.0.0.0/3`), verified all 4 suites (`40`/`25`/`19`/`20`), synced to VM101, and branched `ui/visual-refinement` for Izzat's UI polish pass. |

---

## 2. Major Feature Development & Refinement Chronology

1. **Stage 1 — Ingestion & Core Backend (`2026-11-02`, `0577830`):** Initial FastAPI backend, SQLAlchemy schema (`alerts`), Wazuh Manager/Indexer integration.
2. **Stage 2 — Read-Only Multi-Agent Architecture & Web Console (`2026-11-09` to `2026-11-11`, `1889715`–`978e5ba`):** Separated bounded AI investigation service (`vigil-agents`: Orchestrator, Triage, Malware, Hunter with SQLite/Postgres `agents` schema, queue leases, and React console) + architecture documentation (`writeup/`).
3. **Stage 3 — Split-Host Remote Containerization (`2026-11-17` to `2026-11-27`, `18bfc6b`, `3d03d31`):** Dockerized full stack (`compose.yaml`, `compose.remote.yaml`) with SSH tunnel to separate Wazuh Manager VM (`wazuh-tunnel`) and Nginx SPA frontend proxy.
4. **Stage 4 — Live Server Reconciliation & Reliability Fixes (`2026-12-07`, `42a500f`–`1570d19`):** Resolved SOAR `lastNode` callback race condition, Wazuh alert field normalization (`_source` unwrapping), alert sync counting, timeout tuning, and UI accessibility.
5. **Stage 5 — Policy-Gated SOAR & Active Response (`2026-12-08`, `5ec546e`–`a5aa90b`):** Implemented human-approved SOAR dispatch (`n8n` webhook + HMAC/Bearer callback), dry-run/live mode isolation, multi-layer target protection policies, cross-platform Active Response scripts, and isolated `soar-testbed` validation.
6. **Stage 6 — Hardening, Privacy Gate, Swarm QA & Freeze (`2026-12-09`, `1338fcd`–`df81d0a`):** Added fail-closed cloud egress enforcement (`disabled` vs `synthetic_only`), private Tailscale/loopback socket bindings, 16 QA bug fixes across UI/API/SOAR/n8n/AR, live VM101 deployment (`d3562f5` runtime + `df81d0a` tests), and FYP1 functional freeze.

---

## 3. Evidence of Individual Contributions (With Attribution Caveat)

> **Attribution Methodological Caveat (Verified vs. Assumed):** Git commit author fields record *who ran `git commit` on a given branch*, **not** sole design or implementation responsibility. Multiple features involved shared server configuration on VM101, joint problem analysis, cross-member handoffs (`IZZAT_PROJECT_HANDOFF.md`, `writeup/MAJDI_SOAR_APPROVAL.md`, `VIGILANCE_*`), and AI-assisted coding/QA workflows.

| Git Author Identity | Commits (`feat/fyp-stabilization`) | Commits (Side Branch) | Primary Subsystems & Artifacts Associated with Commits | Cross-Check / Handoff Context |
|---|---|---|---|---|
| `ijatharith` (Izzat) | `13` (`0577830`–`a5aa90b`) | `1` (`18bfc6b` on `origin/docker-deployment`) | Initial backend & Wazuh integration (`0577830`); initial `vigil-agents`, React UI & backend investigation routes (`1889715`); Dockerfiles & `docker-compose.yml` (`18bfc6b`); `soar-live-response` subsystem (`5ec546e`: `soar_policy.py`, `build_workflow.py`, Linux/Windows AR scripts, `soar-testbed`, `setup-soar-credentials.sh`, `soar-deploy.sh`, design specs). | Authored initial architecture and the `soar-live-response` workflow design (`writeup/MAJDI_SOAR_APPROVAL.md` & `docs/superpowers/*`); subsequent UI visual refinement assigned on `ui/visual-refinement`. |
| `Majdi Ahmadi` (Majdi) | `15` (`ba8a326`–`df81d0a`) | — | Architecture/ops writeups (`978e5ba`); split-host `compose.remote.yaml` & SSH tunnel integration (`3d03d31`); VM101 reconciliation, DB sync/agent bug fixes & UI accessibility (`42a500f`–`1570d19`); FYP1 stabilization (`1338fcd`); fail-closed cloud privacy gate & private network bindings (`21ae8d0`); swarm QA integration (`09fc7b1`–`d3562f5`), BUG-01 parity tests (`df81d0a`), controlled VM101 deployments & release/QA documentation (`VIGILANCE_*`). | Coordinated VM101 infrastructure/deployments, multi-agent QA, privacy hardening, and Chapter 3/4 documentation handoffs (assisted by AI coding/QA tooling during Dec 7–9 sprints). |

---

## 4. Exact Database Relationships, Primary Keys, Foreign Keys & Cardinalities (Final ERD)

PostgreSQL hosts **two separate databases** (`infra/postgres/init.sql`):
1. **`vigilance` application database**, partitioned into two schemas:
   - `public` schema (managed by FastAPI backend ORM in [models.py](./backend/app/database/models.py) + additive startup columns in [init_db.py](./backend/app/database/init_db.py)). All relationships inside `public` and across `public <-> agents` are **logical application-level references** (0 SQL `FOREIGN KEY` constraints declared in `models.py`).
   - `agents` schema in PostgreSQL (or schema-less SQLite in local tests, managed by `VigilStore` in [database.py](./agents/vigil-agents/vigil/core/database.py)). Contains **5 SQL-enforced `FOREIGN KEY` constraints** referencing `cases.case_id` and `agent_runs.run_id`, plus **2 logical `case_id` tables** (`memories`, `delegations`) and **3 standalone config/cache tables** (`model_assignments`, `model_capabilities`, `threat_intel_cache`).
2. **`n8n` database** (`CREATE DATABASE n8n;`): external workflow engine internal schema (`workflow_entity`, `webhook_entity`, `credentials_entity`, execution history) — operationally coupled via HTTP webhooks/callbacks (`request_id`, `execution_id`) rather than SQL joins.

### 4.1 Exact Table Inventory, Keys & Cardinalities

| Schema | Table | Primary Key | Unique Keys | Foreign Keys (SQL) | Logical App References | Cardinality & Relationship Role |
|---|---|---|---|---|---|---|
| `public` | `alerts` | `id` (`Integer`) | `alert_id` (`String`) | None | Referenced optionally by `public.investigation_cases.alert_id` | `alerts (0..1) ── (0..*) investigation_cases` (manual/live cases may omit/not store alert) |
| `public` | `investigation_cases` | `id` (`Integer`) | `case_id` (`String`) | None | Logical `1:1` to `agents.cases.case_id`; referenced by `public.response_requests.case_id`; `audit_events.resource` | `investigation_cases (1) ── (1) agents.cases`; `(1) ── (0..*) response_requests` |
| `public` | `response_requests` | `id` (`Integer`) | `request_id`, `idempotency_key` | None | `case_id -> investigation_cases.case_id`; self-ref `parent_request_id -> response_requests.request_id` (undo) | `investigation_cases (1) ── (0..*) response_requests`; self `0..1 : 0..1` (active undo enforces max 1 non-rejected child) |
| `public` | `audit_events` | `id` (`Integer`) | None | None | Polymorphic `resource` (`alert_id`, `case_id`, `request_id`, `agent_id`, `provider_id`) | Append-only event log (`0..*` per resource) |
| `agents` | `cases` | `case_id` (`Text`) | — | None | Matches `public.investigation_cases.case_id`; also indexed `alert_id` | Parent aggregate root for all agent investigation artifacts |
| `agents` | `reports` | `case_id` (`Text`) | — | `case_id -> cases.case_id` | 1 synthesized report per case | `cases (1) ── (0..1) reports` (shared PK/FK) |
| `agents` | `jobs` | `job_id` (`Text`) | `idempotency_key` (`Text`) | `case_id -> cases.case_id` | Worker lease queue (`lease_owner`, `lease_expires_at`, `heartbeat_at`) | `cases (1) ── (1..*) jobs` (practically `1:1` queued job per case) |
| `agents` | `agent_runs` | `run_id` (`Text`) | — | `case_id -> cases.case_id` | Orchestrator + up to 3 specialists per case | `cases (1) ── (0..*) agent_runs` |
| `agents` | `evidence` | `evidence_id` (`Text`) | — | `case_id -> cases.case_id` | Immutable normalized evidence records cited in claims/reports | `cases (1) ── (0..*) evidence` |
| `agents` | `tool_calls` | `call_id` (`Text`) | — | `run_id -> agent_runs.run_id` | Bounded tool invocations per agent run | `agent_runs (1) ── (0..*) tool_calls` |
| `agents` | `memories` | `id` (`Integer` auto) | — | None (logical) | `case_id -> cases.case_id` (namespaced by `case_id, agent_id`) | `cases (1) .. (0..*) memories` |
| `agents` | `delegations` | `id` (`Integer` auto) | — | None (logical) | `case_id -> cases.case_id` (`source_agent -> target_agent`) | `cases (1) .. (0..*) delegations` |
| `agents` | `model_assignments` | `agent_id` (`Text`) | — | None | Standalone config (`orchestrator`, `triage`, `malware`, `hunter`) | Independent lookup (`4` rows) |
| `agents` | `model_capabilities` | `(provider, model_id)` (composite) | — | None | Standalone cached tool-calling capability probe matrix | Independent lookup |
| `agents` | `threat_intel_cache` | `(indicator, provider)` (composite) | — | None | Standalone TTL cache for threat-intel lookups | Independent cache |

### 4.2 Final Entity-Relationship Diagram (Solid = SQL FK, Dashed = Logical Reference)

```mermaid
erDiagram
    PUBLIC_ALERTS ||..o{ PUBLIC_INVESTIGATION_CASES : "alert_id (0..1 to 0..*)"
    PUBLIC_INVESTIGATION_CASES ||..o{ PUBLIC_RESPONSE_REQUESTS : "case_id (1 to 0..*)"
    PUBLIC_RESPONSE_REQUESTS ||..o| PUBLIC_RESPONSE_REQUESTS : "parent_request_id (undo 0..1 to 0..1)"
    PUBLIC_INVESTIGATION_CASES ||..|| AGENTS_CASES : "case_id (1 to 1)"
    PUBLIC_INVESTIGATION_CASES ||..o{ PUBLIC_AUDIT_EVENTS : "resource (0..*)"

    AGENTS_CASES ||--o| AGENTS_REPORTS : "case_id (FK)"
    AGENTS_CASES ||--o{ AGENTS_JOBS : "case_id (FK)"
    AGENTS_CASES ||--o{ AGENTS_AGENT_RUNS : "case_id (FK)"
    AGENTS_CASES ||--o{ AGENTS_EVIDENCE : "case_id (FK)"
    AGENTS_AGENT_RUNS ||--o{ AGENTS_TOOL_CALLS : "run_id (FK)"
    AGENTS_CASES ||..o{ AGENTS_MEMORIES : "case_id (logical)"
    AGENTS_CASES ||..o{ AGENTS_DELEGATIONS : "case_id (logical)"

    PUBLIC_ALERTS {
        int id PK
        string alert_id UK
        int severity
        string agent_id
    }
    PUBLIC_INVESTIGATION_CASES {
        int id PK
        string case_id UK
        string alert_id
        string status
        string lifecycle_status
        string review_decision
    }
    PUBLIC_RESPONSE_REQUESTS {
        int id PK
        string request_id UK
        string case_id
        string parent_request_id
        string action_type
        string status
        string execution_mode
        string idempotency_key UK
    }
    PUBLIC_AUDIT_EVENTS {
        int id PK
        string actor
        string action
        string resource
        string result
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
        text idempotency_key UK
    }
    AGENTS_REPORTS {
        text case_id PK
        text updated_at
    }
    AGENTS_AGENT_RUNS {
        text run_id PK
        text case_id FK
        text agent_id
        text provider
        text model_id
    }
    AGENTS_EVIDENCE {
        text evidence_id PK
        text case_id FK
        text source_type
    }
    AGENTS_TOOL_CALLS {
        text call_id PK
        text run_id FK
        text tool_name
    }
    AGENTS_MEMORIES {
        int id PK
        text case_id
        text agent_id
    }
    AGENTS_DELEGATIONS {
        int id PK
        text case_id
        text source_agent
        text target_agent
    }
```

---

## 5. Actual Investigation & SOAR Workflow State Transitions

### 5.1 AI Investigation Technical Job States (`vigil/core/models.py` -> `AgentStatus`) & Backend Cache

- **Job Lifecycle States (`agents.jobs.status` / `cases.status`):** `queued` -> `running` -> terminal (`completed` | `partial` | `failed` | `cancelled`). Workers hold time-bounded leases (`claim_job()` / heartbeat) and run LangGraph `prepare -> investigate` strictly read-only (`response_executed = false` enforced in `CaseReport`).
- **Backend Sync Guard ([investigations.py](./backend/app/api/investigations.py)):** `_cache_status()` updates cached `status` and `security_assessment`, and advances `lifecycle_status` (`new` | `triage` | `investigating`) -> `awaiting_review` **only when `report_ready == True` and `status in {"completed", "partial"}`**.

### 5.2 Analyst Case Handling & Read-Only AI Review (`backend/app/api/investigations.py`)

`LifecycleStatus` is governed by `ALLOWED_TRANSITIONS` + endpoint guards:
- `new` -> `triage` | `investigating`
- `triage` -> `investigating` | `awaiting_review` | `resolved`
- `investigating` -> `awaiting_review` | `resolved`
- `awaiting_review` -> `investigating` | `resolved`
- `resolved` -> `closed` | `investigating` (same-status `resolved -> resolved` updates allowed; moving to `resolved` requires non-empty `disposition` and `resolution_summary`, HTTP `422 RESOLUTION_REQUIRED`)
- `closed` -> `investigating` (or same-status `closed -> closed` metadata update without overwriting `closed_at`; transitioning `new`/`triage`/`investigating`/`awaiting_review` directly to `closed` returns `409 RESOLVE_BEFORE_CLOSE`; reopening from `resolved`/`closed` to `investigating` clears `resolved_at`, `closed_at`, `disposition`, and `resolution_summary`).
- **Analyst Review (`POST /investigations/{case_id}/review`):** Allowed only when cached AI run `status in {"completed", "partial"}` (`409 CASE_NOT_REVIEWABLE` otherwise). Records `decision` (`findings_accepted` | `findings_rejected` | `escalated`), `note`, and `reviewed_at`; executes zero SOAR actions.

### 5.3 SOAR Approval & Execution State Machine (`backend/app/api/soar.py`)

| From State | Event / Endpoint | Guard Conditions | Next State | Audit & Side Effects |
|---|---|---|---|---|
| *(none)* | `POST /soar/requests` | Valid `case_id` (`404`), `reason >= 10` trimmed chars (`422`), policy check (`422`), idempotency dedup; if undo action (`UNDO_OF`), valid eligible completed parent (`409 UNDO_NOT_ALLOWED`) | `pending_approval` | Snapshots `dry_run` & `execution_mode` (`dry_run` vs `live`); logs `response.request`. |
| `pending_approval` | `POST /soar/requests/{id}/decision` (`reject`) | `status == "pending_approval"` (`409 RESPONSE_ALREADY_DECIDED`) | `rejected` | Sets `decided_by`, `decision_note`, `decided_at`; logs `response.decision`. |
| `pending_approval` | `POST /soar/requests/{id}/decision` (`approve`) | `status == "pending_approval"`, `_validate_for_dispatch` (same `execution_mode == _mode()`, target/allowlist recheck, undo parent check; `409 POLICY_CHANGED`) | `approved` -> immediately attempts `_dispatch` -> `dispatched` | If webhook HTTP fails / errors while `status == "dispatched"`, reverts `dispatched -> approved` (`dispatched_at = None`) for retry. |
| `approved` | `POST /soar/requests/{id}/dispatch` | `status == "approved"` (`409`), `_validate_for_dispatch` passes (`409 POLICY_CHANGED`) | `dispatched` (or back to `approved` on failure) | Retries n8n webhook delivery safely. |
| `dispatched` | `POST /soar/callback` | Constant-time `Bearer N8N_CALLBACK_TOKEN` (`401`); mode-compatible callback status (`dry_run` forbids `"succeeded"`, `live` forbids `"dry_run_completed"`, `422 INVALID_CALLBACK_STATUS`); duplicate callback in terminal state returns `{duplicate: true}` | `dry_run_completed` \| `succeeded` \| `failed` | Sets `execution_id`, `result`, `completed_at`; logs `response.complete`. |
| `dry_run_completed` \| `succeeded` | Undo creation (`POST /soar/requests`) | Current `_mode()` must match parent `execution_mode` and no non-rejected `_undo_child` exists | Creates linked child in `pending_approval` (`parent_request_id`) | Rejected child frees parent to accept another undo request. |
| Any except `dispatched` | `DELETE /soar/requests/{id}` | Blocks `status == "dispatched"` (`409 RESPONSE_IN_PROGRESS`) | *(deleted)* | Logs `response.delete`. |

---

## 6. Latest Deployed Revision & QA Deployment Status

- **Deployed Revision (VM101 `/home/docker/vigilance` & Local `feat/fyp-stabilization`):** `df81d0aa80be4bb7147a6e4f3567592c83f7c7e5` (`df81d0a`: runtime code identical to `d3562f5` plus 4-layer `BUG-01` test parity updates).
- **Functional Freeze & UI Branching:** Tagged `fyp1-functional-freeze` (`df81d0a`) and branched `ui/visual-refinement` (`df81d0a`) for Izzat's Claude Code UI pass (`main` / `origin/main` untouched).
- **Rollback & Pre-Deploy Backups on VM101:** Branch `rollback-21ae8d0` (`21ae8d0`), VM101 `main` (`32beb11`), and verified dumps in `/home/docker/vigilance-backups/` (`env-pre-d3562f5-20261209T125804Z`, `vigilance-pre-d3562f5-20261209T125804Z.dump`, `n8n-pre-d3562f5-20261209T125804Z.dump` passing `pg_restore --list`).
- **Live Runtime Status (Verified `2026-12-09T13:01Z–13:07Z`):**
  - All `8/8` services healthy/up (`backend`, `frontend`, `agents-api`, `agents-worker`, `n8n`, `postgres`, `wazuh-tunnel`, `soar-testbed`).
  - `GET /api/v1/health`: `overall: "healthy"`, `cloud_egress_mode: "disabled"`, `n8n.dry_run: true`.
  - `GET /api/v1/soar/policy`: `live: false`, `allowed_agents: ["002"]`.
  - `n8n` `workflow_entity` (`vigilance-response-v1`): `active = true`, `inCidr`/`fe[89ab]` fixes present in DB, webhook `POST /vigilance-response` active, `vigilance-soar-wazuh` credential preserved.
  - All `4` AI agents active on `offline / deterministic-readonly-v1` (with `nvidia` credentials preserved for future isolated `synthetic_only` + `mock` evaluation).
  - Private network boundaries verified (`:8080` Tailscale-only, LAN refused; `:5678` loopback-only, Tailscale & LAN refused).
  - Preserved production data counts: `alerts=441`, `investigation_cases=5`, `response_requests=7`, `audit_events=127`, Wazuh agents `3/3` active (`000`, `001`, `002`).

---

## 7. Distinction: Verified Historical Evidence vs. Assumptions & Proposed Activities

| Classification | Items Covered | Evidence Basis |
|---|---|---|
| **Verified Historical Evidence** | Git commits (`0577830`–`df81d0a`), PostgreSQL ORM/Core DDL (`models.py`, `database.py`, `init.sql`), API state transitions (`investigations.py`, `soar.py`), live VM101 health/DB/`n8n`/socket checks, `231` post-QA PASS checks (`d3562f5`) + `104` BUG-01 parity tests (`df81d0a`). | Directly observed from workspace source files, Git CLI, PostgreSQL inspection, and executed test/probe outputs. |
| **Explicit Caveats / Non-Claims** | Exact percentage of code authored solo per student without pair discussion or AI assistance; runtime behavior of real `iptables` inside `smoke-linux.sh` (`BLOCKED` locally: Docker Desktop offline); live NVIDIA cloud inference and live host blocking (prohibited/unexecuted). | Git metadata records committer history, not offline collaboration; safety constraints prevent cloud telemetry egress and live endpoint mutation. |
| **Proposed / Pending Activities (FYP1 Post-Freeze & FYP2)** | Izzat's cosmetic visual refinement on `ui/visual-refinement` followed by regression check (`qa-browser-suite.mjs`); pushing `feat/fyp-stabilization`, `ui/visual-refinement`, and `fyp1-functional-freeze` to `origin`; capturing final clean FYP1 documentation screenshots after UI polish; future comparative NVIDIA (`synthetic_only` + `mock`) evaluation and TLS/RBAC hardening. | Explicitly deferred out of functional freeze scope per project roadmap and approval boundaries. |
