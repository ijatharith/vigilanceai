# Vigilance AI — Controlled Deployment & Verification Report

**Document Status:** `DEPLOYED & VERIFIED — FYP1 FREEZE READY`  
**Verification Date (UTC):** `2026-12-09T12:28Z`  
**Deployed Host:** VM101 (`/home/docker/vigilance`)  
**Deployed Branch / Revision:** `feat/fyp-stabilization` at `21ae8d0a58fb38b6f4a0a0b57629de4fa28e0145` (`21ae8d0`)  
**Preserved Rollback Revision:** `main` at `32beb11e3e052242c0212158a7baaf630375b276` (`32beb11`)  

---

## 1. Executive Summary

Commit `21ae8d0` (incorporating UI/workflow stabilization `1338fcd` and fail-closed cloud privacy + private port-binding hardening `21ae8d0`) was deployed cleanly to VM101 in accordance with all 10 approval conditions.

- **Backups & Data Preservation:** Verified non-empty `.env` copy (`0600`) and readable PostgreSQL custom-format dumps (`vigilance` and `n8n`, verified via `pg_restore --list`) prior to rebuilding containers. All pre-existing database records (`441` alerts, `4` prior investigation cases, `7` SOAR response requests, `121` prior audit events) and Wazuh agent enrollments (`000`, `001`, `002`) were preserved without volume pruning or destructive operations.
- **Private Access & SOAR Safety:** Frontend (`:8080`) was rebound strictly to VM101's private Tailscale interface (`FRONTEND_BIND_IP=<TAILSCALE_IP>`), cutting off LAN access (`<LAN_IP>:8080` refused). `n8n` (`:5678`) was rebound strictly to `127.0.0.1` (`N8N_BIND_IP=127.0.0.1`) and confirmed unreachable over both LAN and Tailscale while remaining healthy internally in **dry-run mode** (`N8N_DRY_RUN=true`, `SOAR_LIVE_ENABLED=false`).
- **Cloud Privacy Gate & Offline Verification:** `VIGIL_CLOUD_EGRESS_MODE=disabled` was enforced and proven live by an HTTP `409 MODEL_PROBE_FAILED` block against an active NVIDIA model probe before switching agents to `offline / deterministic-readonly-v1`. NVIDIA provider credentials and documented model assignments remain intact for future isolated `synthetic_only` + `mock` evaluation. An end-to-end live offline investigation (`case-031ea1d85429`) completed cleanly with `response_executed: false`.

---

## 2. Pre-Deployment Backups & Data Preservation (Conditions 1 & 2)

### 2.1 Verified Backups (`/home/docker/vigilance-backups/`)

| Artifact | Size (Bytes) | Mode | Verification Result |
|---|---:|---|---|
| `env-pre-21ae8d0-20261209T122115Z` | `856` | `0600` | `test -s` passed |
| `vigilance-pre-21ae8d0-20261209T122115Z.dump` | `223,714` | — | `pg_restore --list` passed (`99` TOC entries, `110` TOC lines) |
| `n8n-pre-21ae8d0-20261209T122115Z.dump` | `686,305` | — | `pg_restore --list` passed (`1,574` TOC entries, `1,585` TOC lines) |

> **Backup Note:** All Docker named volumes (`postgres-data`, `agents-cache`, `n8n-data`, `soar-testbed-ossec`), `origin/main`, local `main`, VM100 Wazuh Manager configs/certificates, and the Proxmox host were left untouched. Three directory ownership permissions (`backend/tests`, `infra/wazuh/active-response`) held by an earlier user account on VM101 were aligned to `docker:docker` inside `/home/docker/vigilance` so `git checkout feat/fyp-stabilization` cleanly matched `21ae8d0` across all tracked files (`git status --short` clean apart from the pre-existing untracked `compose.remote.yaml.pre-frontend-origin-20261127` backup).

### 2.2 PostgreSQL Record & Endpoint Preservation

| Table / Resource | Pre-Deploy (`32beb11`) | Post-Deploy (`21ae8d0`) | Notes |
|---|---:|---:|---|
| `alerts` | `441` | `441` | Zero loss across rebuild |
| `investigation_cases` | `4` | `4` pre-test (`5` post-demo) | Added verified offline demo case `case-031ea1d85429` |
| `response_requests` | `7` | `7` | Historical pre-freeze records preserved read-only |
| `audit_events` | `121` | `121` pre-test (`127` post-demo) | Append-only audit events recorded probe block, model switch, and offline case |
| Wazuh agent `000` (`majdi`) | `active` | `active` | Untouched manager node |
| Wazuh agent `001` (`Bunny`) | `active` | `active` | Preserved Windows endpoint |
| Wazuh agent `002` (`vigilance-ar-testbed`) | `active` (`synced`) | `active` (`synced`) | Image rebuilt with `21ae8d0` AR fix; enrollment preserved |

---

## 3. Container Health & Configuration Verification (Conditions 3 & 4)

### 3.1 Compose Runtime State (`compose.remote.yaml --profile soar-testbed ps`)

All 8 containers are running on VM101:

- `vigilance-backend-1`: `Up (healthy)` (rebuilt `--no-deps`)
- `vigilance-frontend-1`: `Up (healthy)` (rebuilt `--no-deps`, bound strictly to `<TAILSCALE_IP>:8080->8080/tcp`)
- `vigilance-agents-api-1`: `Up (healthy)` (rebuilt `--no-deps`)
- `vigilance-agents-worker-1`: `Up (healthy)` (rebuilt `--no-deps`)
- `vigilance-n8n-1`: `Up (healthy)` (recreated `--no-deps --force-recreate`, bound strictly to `127.0.0.1:5678->5678/tcp`)
- `vigilance-soar-testbed-1`: `Up` (rebuilt `--no-deps` with C1 `vigilance_ar.py` fix, preserving agent `002`)
- `vigilance-postgres-1`: `Up (healthy)` (untouched, `12 days` uptime)
- `vigilance-wazuh-tunnel-1`: `Up (healthy)` (untouched, `12 days` uptime, loopback `:8000` & `:8100`)

### 3.2 Live Health & SOAR Dry-Run Checks

- **`GET /api/v1/health`:**
  - `overall`: `"healthy"`
  - `database`: `"connected"` (`postgresql`, `57 ms`)
  - `wazuh_manager`: `"connected"` (`10/16` core daemons running)
  - `wazuh_indexer`: `"connected"` (`query_took_ms: 18`)
  - `vigil_agents`: `"connected"` (`connector_mode: "wazuh"`, **`cloud_egress_mode: "disabled"`**)
  - `n8n`: `"connected"` (**`dry_run: true`**)
- **`GET /api/v1/soar/policy`:**
  - **`live: false`** (dry-run enforced across backend, n8n, and `.env` with `N8N_DRY_RUN=true` and `SOAR_LIVE_ENABLED=false`)
  - `allowed_agents: ["002"]`

---

## 4. Access Restriction Verification (Condition 5)

Host listening sockets (`ss -tlnp`) and active probe checks confirm that administrative and internal services are isolated from LAN and unauthorized external interfaces:

| Target Socket / Endpoint | Bind Address Observed (`ss -tlnp`) | Probe Origin | Observed Result | Expected |
|---|---|---|---|---|
| Frontend (`:8080`) | `<TAILSCALE_IP>:8080` | Authorized Tailscale workstation | `HTTP 200` (`/api/v1/health`) | Allowed |
| Frontend (`:8080`) | `<TAILSCALE_IP>:8080` | VM101 via Tailscale interface | `HTTP 200` (`/api/v1/health`) | Allowed |
| Frontend (`:8080`) | Not bound on LAN | VM101 via `<LAN_IP>:8080` | Connection refused | Refused |
| n8n UI/API (`:5678`) | `127.0.0.1:5678` | Authorized Tailscale workstation (`<TAILSCALE_IP>:5678/healthz`) | Connection refused (`curl` exit `7`) | Refused |
| n8n UI/API (`:5678`) | `127.0.0.1:5678` | VM101 via `<TAILSCALE_IP>:5678/healthz` | Connection refused | Refused |
| n8n UI/API (`:5678`) | `127.0.0.1:5678` | VM101 via `<LAN_IP>:5678/healthz` | Connection refused | Refused |
| n8n UI/API (`:5678`) | `127.0.0.1:5678` | VM101 loopback (`127.0.0.1:5678/healthz`) | `HTTP 200` | Loopback only |
| PostgreSQL (`:5432`) | `127.0.0.1:5432` | `ss -tlnp` listener inspection | Loopback only (`127.0.0.1`) | Loopback only |
| Wazuh SSH Tunnel (`:8000`, `:8100`) | `127.0.0.1:8000`, `127.0.0.1:8100` | `ss -tlnp` listener inspection | Loopback only (`127.0.0.1`) | Loopback only |

---

## 5. Cloud Privacy Gate, Preserved NVIDIA Assignments & Live Offline Investigation (Conditions 6, 7 & 8)

### 5.1 Live Proof of Fail-Closed Cloud Egress Gate

Before changing VM101 agent model assignments, a live probe (`POST /api/v1/ai/agents/triage/model/probe`) was executed while `triage` was still assigned to `nvidia/nemotron-3.5-lightning-30b-a3b` with `VIGIL_CLOUD_EGRESS_MODE=disabled`:

- **HTTP Status:** `409 Conflict`
- **Error Code:** `MODEL_PROBE_FAILED`
- **Server Message:** `"External cloud LLM inference is disabled by server privacy policy (VIGIL_CLOUD_EGRESS_MODE=disabled). Use offline deterministic agents or explicitly authorize synthetic_only mode."`
- **Audit Record:** Logged in PostgreSQL `audit_events` as `ai.model.probe` -> `Failure`. No external request was made to NVIDIA NIM.

### 5.2 Preserved NVIDIA Assignments for Future Isolated Synthetic Evaluation

Prior to switching VM101 agents to offline mode, live `GET /api/v1/ai/agents` confirmed the following NVIDIA assignments, which are documented here alongside preserved provider credentials (`GET /api/v1/ai/providers` -> `nvidia.configured = true`) for later use **only** in an isolated `VIGIL_CLOUD_EGRESS_MODE=synthetic_only` + `VIGIL_CONNECTOR_MODE=mock` environment:

| Agent ID | Preserved Cloud Provider | Preserved Cloud Model ID | Live Post-Deploy Assignment |
|---|---|---|---|
| `orchestrator` | `nvidia` | `nvidia/nemotron-3-ultra-550b-a55b` | `offline` / `deterministic-readonly-v1` |
| `triage` | `nvidia` | `nvidia/nemotron-3.5-lightning-30b-a3b` | `offline` / `deterministic-readonly-v1` |
| `malware` | `nvidia` | `nvidia/nemotron-3.5-lightning-30b-a3b` | `offline` / `deterministic-readonly-v1` |
| `hunter` | `nvidia` | `nvidia/nemotron-3.5-lightning-30b-a3b` | `offline` / `deterministic-readonly-v1` |

### 5.3 Actual Live Offline Investigation Verification

After switching all 4 agents via `PUT /api/v1/ai/agents/{agent_id}/model` to `offline / deterministic-readonly-v1`, a sanitized synthetic RFC 5737 alert (`fyp-offline-verify-20261209-01`, Wazuh rule `5763` level `10` on agent `002` `vigilance-ar-testbed`, source IP `203.0.113.10`, user `demo-analyst`, `origin: "manual"`) was submitted to live VM101 (`POST /api/v1/ai/investigations`).

- **Case ID:** `case-031ea1d85429` (`job-03091dce7ea1`)
- **Completion Status:** `completed` (`report_ready: true`, `terminal: true`, `~0.9s` end-to-end execution)
- **Agents & Models Executed:** `orchestrator` (`offline / deterministic-readonly-v1`) -> delegated read-only to `triage` (`offline / deterministic-readonly-v1`)
- **Safety / Grounding Verified:**
  - `response_executed`: `false`
  - `analyst_review_required`: `true`
  - `security_assessment`: `"inconclusive"`
  - Evidence reference recorded: `ev-04a375c61fd5` (`wazuh-agent:002` from live `wazuh_manager_agent` query)
  - Executive summary, timeline (`1` event), uncertainty/limitations, and non-executed recommended next steps rendered cleanly in `/incidents/case-031ea1d85429`.

---

## 6. Sanitized Live Screenshots (Condition 9)

All 7 screenshots below were captured directly from the deployed VM101 UI over the authorized Tailscale channel at `1440x900` using headless Chrome (`0` console/runtime errors) after deployment of commit `21ae8d0` on `2026-12-09`, and visually inspected for clean layout and secret/private-IP hygiene:

| Screen / Purpose | Route | Sanitized Live Screenshot |
|---|---|---|
| Overview Dashboard (`All systems connected`, `441` alerts, `3/3` active endpoints, AI briefing) | `/dashboard` | [01-dashboard-live.png](<local-artifact-dir>/scratch/live-release-screenshots/01-dashboard-live.png) |
| Simplified Security Alerts Table (category filter, `"Not available"` fallback) | `/alerts` | [02-alerts-live.png](<local-artifact-dir>/scratch/live-release-screenshots/02-alerts-live.png) |
| Alert Drawer + Expanded `Technical Details` (safe `002` testbed alert) | `/alerts` (Live Indexer tab) | [03-alerts-technical-details-live.png](<local-artifact-dir>/scratch/live-release-screenshots/03-alerts-technical-details-live.png) |
| Incidents List (`5` cases including `case-031ea1d85429`) | `/incidents` | [04-incidents-live.png](<local-artifact-dir>/scratch/live-release-screenshots/04-incidents-live.png) |
| Incident Detail (`case-031ea1d85429`: offline report, `Uncertainty & limitations`, `Evidence & Timeline`) | `/incidents/case-031ea1d85429` | [05-incident-detail-live.png](<local-artifact-dir>/scratch/live-release-screenshots/05-incident-detail-live.png) |
| SOAR Automation (`Dry-run mode`, `Response policy`, truthful status labels) | `/soar` | [06-soar-dryrun-live.png](<local-artifact-dir>/scratch/live-release-screenshots/06-soar-dryrun-live.png) |
| Append-Only Audit Logs (`ai.model.probe` block, offline switch, investigation submit) | `/audit-logs` | [07-audit-logs-live.png](<local-artifact-dir>/scratch/live-release-screenshots/07-audit-logs-live.png) |

---

## 7. Remaining Limitations & Operational Notes

1. **Transport Encryption & App Auth:** Frontend traffic over the private Tailscale interface uses HTTP (`:8080`) without TLS certificates, and the Vigilance UI operates without per-user login/RBAC (`local-analyst` single-operator mode).
2. **Host Firewall / Tailscale ACLs:** Access restriction relies on Docker socket bindings (`FRONTEND_BIND_IP=<TAILSCALE_IP>`, `N8N_BIND_IP=127.0.0.1`), which were verified live; host `ufw` rules and Tailnet ACL policies remain recommended future hardening.
3. **Offline Deterministic Scope:** In offline mode, agents run bounded deterministic analysis and Wazuh MCP read-only lookups without LLM narrative synthesis (`status: "completed"`, conservative `inconclusive` assessment where evidence is sparse). Full multi-agent LLM comparative evaluation must run in a separate `VIGIL_CLOUD_EGRESS_MODE=synthetic_only` + `VIGIL_CONNECTOR_MODE=mock` environment as approved.
4. **Preserved Historical DB Rows:** Pre-freeze `response_requests` (`7` rows) remain read-only in PostgreSQL history per Condition 2; `Execution details` remain collapsed by default in the UI.
5. **Local Container Smoke Script:** `infra/wazuh/active-response/tests/smoke-linux.sh` was not executed on the local Windows laptop (local Docker Desktop daemon offline), while unit tests (`test_vigilance_ar.py` 16/16) and VM101 `soar-testbed` build/agent `002` sync succeeded.

---

## 8. Rollback Reference (If Ever Needed)

1. `cd /home/docker/vigilance`
2. `git checkout main` (returns to `32beb11e3e052242c0212158a7baaf630375b276`)
3. Restore `.env` from `/home/docker/vigilance-backups/env-pre-21ae8d0-20261209T122115Z` (`chmod 600 .env`)
4. `docker compose -f compose.remote.yaml up -d --build --no-deps backend frontend agents-api agents-worker` and `--force-recreate --no-deps n8n`
5. If database restoration is ever required: `pg_restore` from `/home/docker/vigilance-backups/vigilance-pre-21ae8d0-20261209T122115Z.dump` / `n8n-pre-21ae8d0-20261209T122115Z.dump` (verified readable).
