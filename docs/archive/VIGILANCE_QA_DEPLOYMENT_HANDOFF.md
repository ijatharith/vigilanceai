# Vigilance AI — QA Patch Deployment, Functional Freeze & UI Handoff

**Document Status:** `DEPLOYED, VERIFIED & FUNCTIONALLY FROZEN (FYP1)`  
**Deployment Timestamp (UTC):** `2026-12-09T12:59Z–13:01Z`  
**Deployed Branch / Commit (VM101 & Local):** `feat/fyp-stabilization` at `df81d0aa80be4bb7147a6e4f3567592c83f7c7e5` (`df81d0a` — runtime fixes from `d3562f5` plus test-only `df81d0a` closing 4-layer `BUG-01` regression coverage)  
**Functional Freeze Tag:** `fyp1-functional-freeze` (`df81d0a`)  
**Clean UI Visual-Refinement Branch (For Izzat):** `ui/visual-refinement` (`df81d0a`)  
**Preserved Rollback Baseline (VM101):** `rollback-21ae8d0` (`21ae8d0a58fb38b6f4a0a0b57629de4fa28e0145`) + `main` (`32beb11`)  
**Related QA Report:** [VIGILANCE_FULL_SYSTEM_QA_REPORT.md](./VIGILANCE_FULL_SYSTEM_QA_REPORT.md) (bug-number cross-references in Section 3 aligned with `BUG-01..BUG-16` prior to deployment)

---

## 0. BUG-01 Four-Layer Policy Parity & Regression Coverage Confirmation

Prior to and alongside final sync (`df81d0a`), every SOAR validation layer was verified to consistently reject `0.0.0.0/8` (this-network), `224.0.0.0/4` (multicast), `240.0.0.0/4` (reserved), `255.255.255.255` (broadcast), and their `::ffff:` IPv4-mapped forms:

| Layer | Implementation Enforcement | Regression Test Suite & Observed Outcome |
|---|---|---|
| Backend SOAR Policy (`backend/app/services/soar_policy.py`) | `_IPV4_SPECIAL = (0.0.0.0/8, 224.0.0.0/3)` + `ipv4_mapped` unwrap in `check_ip()` | `pytest backend/tests/test_soar_policy.py backend/tests/test_soar_qa_edges.py` -> **`40 passed`** (`test_protected_special_ips_blocked` covers `0.0.0.0`, `0.0.0.1`, `224.0.0.1`, `240.0.0.1`, `255.255.255.255`, `::ffff:0.0.0.1`, `::ffff:240.0.0.1`) |
| n8n Response Workflow (`infra/n8n/build_workflow.py` & `vigilance-response.json`) | `protectedNets` includes `'224.0.0.0/3', '0.0.0.0/8'` + `::ffff:` strip + `inCidr` `bits = '32'` default | `node infra/n8n/tests/policy.test.mjs` -> **`25 passed`** (`N8N POLICY OK (25)`) |
| Linux Active Response (`infra/wazuh/active-response/linux/vigilance_ar.py`) | `IPV4_SPECIAL_NETS = ("0.0.0.0/8", "224.0.0.0/3")` + `ipv4_mapped` unwrap in `_check_ip()` | `pytest infra/wazuh/active-response/tests/test_vigilance_ar.py` -> **`19 passed`** (`test_block_special_and_mapped_ips_refused` checks `0.0.0.0`, `0.0.0.1`, `224.0.0.1`, `240.0.0.1`, `255.255.255.255`, `::ffff:240.0.0.1`) |
| Windows Active Response (`infra/wazuh/active-response/windows/vigilance_ar.ps1`) | `Get-CheckedIp` `MapToIPv4()` + `$bytes[0] -ge 224 -or $bytes[0] -eq 0` | `powershell -NoProfile -File infra/wazuh/active-response/windows/tests/run-whatif.ps1` -> **`20 passed`** (`WHATIF OK`) |

---

## 1. Pre-Deployment Backups & Data Preservation

Fresh backups were captured and validated on VM101 (`/home/docker/vigilance-backups/`) before syncing `d3562f5`:

| Artifact | Size (Bytes) | Mode | Verification Result |
|---|---:|---|---|
| `env-pre-d3562f5-20261209T125804Z` | `986` | `0600` | `test -s` passed; zero credential mutation |
| `vigilance-pre-d3562f5-20261209T125804Z.dump` | `225,656` | — | `pg_restore --list` passed (`99` TOC entries, `110` TOC lines) |
| `n8n-pre-d3562f5-20261209T125804Z.dump` | `686,796` | — | `pg_restore --list` passed (`1,574` TOC entries, `1,585` TOC lines) |

All existing records, named volumes (`postgres-data`, `agents-cache`, `n8n-data`, `soar-testbed-ossec`), and Wazuh enrollments were preserved without data loss (`df81d0a` changed only the 4 test files atop `d3562f5` and required no additional container rebuild):

| Resource | Pre-Deploy (`21ae8d0`) | Post-Deploy (`d3562f5`) | Notes |
|---|---:|---:|---|
| `alerts` | `441` | `441` | Zero loss |
| `investigation_cases` | `5` | `5` | Zero loss (`case-031ea1d85429` + 4 prior cases intact) |
| `response_requests` | `7` | `7` | Historical pre-freeze SOAR records preserved read-only |
| `audit_events` | `127` | `127` | Append-only audit log preserved intact |
| Wazuh agents (`000`, `001`, `002`) | `3/3` active | `3/3` active | `002 vigilance-ar-testbed` synced after testbed rebuild |

> **Ownership Alignment Note on VM101:** Existing directories inside `/home/docker/vigilance` previously owned by `izzat` (`backend`, `frontend`, `agents`, `infra`) were aligned to `docker:docker` inside the working repository so `d3562f5` checked out cleanly with zero modified tracked files (`git status --short` clean apart from pre-existing untracked `compose.remote.yaml.pre-frontend-origin-20261127`).

---

## 2. Container Rebuild & `n8n` Workflow Verification

Only affected services were rebuilt/recreated (`--no-deps`), leaving `postgres`, `wazuh-tunnel`, `agents-api`, `agents-worker`, and all volumes untouched:

- **Rebuilt (`--build --no-deps`):** `vigilance-backend-1` (`Up (healthy)`), `vigilance-frontend-1` (`Up (healthy)`), `vigilance-soar-testbed-1` (`Up`).
- **Recreated (`--no-deps --force-recreate`):** `vigilance-n8n-1` (`Up (healthy)`, `n8nio/n8n:2.46.7`).
- **Untouched:** `vigilance-postgres-1`, `vigilance-wazuh-tunnel-1`, `vigilance-agents-api-1`, `vigilance-agents-worker-1` (`agents` source code had only a test file addition).

### `n8n` Database, Workflow & Callback Verification

1. **Workflow Code & Activation (`n8n` Postgres `workflow_entity`):**
   - `id`: `vigilance-response-v1` (`Vigilance Approved Response`)
   - `active`: `true`
   - `updatedAt`: `2026-12-09 12:59:40.957+00` (freshly updated on container startup)
   - Updated node logic verified in stored workflow JSON: `has_bare_cidr_fix = true` (`bits = '32'`) and `has_ipv6_guard = true` (`fe[89ab]`), confirming `BUG-02` fix is active in live `n8n`.
2. **Webhook Registration (`webhook_entity`):** `POST /vigilance-response` active for `vigilance-response-v1`.
3. **Credential Preservation (`credentials_entity`):** `vigilance-soar-wazuh` (`Vigilance SOAR Wazuh`, `httpBasicAuth`) preserved intact and referenced in workflow JSON (`has_cred_ref = true`).
4. **Startup Logs (`docker compose logs n8n`):** Clean initialization (`Processed 0 draft workflows, 1 published workflows`).
5. **Callback Compatibility Check:** Reaching `POST http://backend:8000/api/v1/soar/callback` with `{}` from inside `vigilance-n8n-1` returned `HTTP/1.1 422 Unprocessable Content`, confirming internal DNS/route connectivity and request validation without mutating any SOAR record.

---

## 3. Preserved Safety, Privacy & Access Controls

| Control / Endpoint | Verified Live State on `d3562f5` |
|---|---|
| `GET /api/v1/health` | `overall: "healthy"`, `cloud_egress_mode: "disabled"`, `n8n.dry_run: true` |
| `GET /api/v1/soar/policy` | `live: false`, `allowed_agents: ["002"]` (`N8N_DRY_RUN=true`, `SOAR_LIVE_ENABLED=false`) |
| `GET /api/v1/ai/agents` | All `4` agents on `offline / deterministic-readonly-v1` |
| `GET /api/v1/ai/providers` | `nvidia` `configured: true` (credentials preserved for future isolated `synthetic_only` eval) |
| Frontend Port (`:8080`) | Bound strictly to `<TAILSCALE_IP>:8080` (`HTTP 200` on Tailscale workstation & VM101; `<LAN_IP>:8080` refused) |
| n8n Port (`:5678`) | Bound strictly to `127.0.0.1:5678` (`HTTP 200` on loopback; `<LAN_IP>:5678` & `<TAILSCALE_IP>:5678` refused) |
| Internal Ports (`:5432`, `:8000`, `:8100`) | Bound strictly to `127.0.0.1` (`ss -tlnp`) |

---

## 4. Safe Post-Deployment Retests (`d3562f5` Live + Isolated)

1. **Dashboard & Low-Severity Aggregation Parity (`BUG-09` Live Check):** `GET /api/v1/dashboard/stats` returned `critical + high + medium + low == total_alerts == 441` and `low_alerts == 378 == GET /api/v1/alerts/stored?severity=low` (`meta.total`).
2. **Whitespace Search Handling (`BUG-11` Live Check):** `GET /api/v1/alerts/stored?q=%20%20%20&limit=5` returned `meta.total == 441`, matching unfiltered `total_alerts`.
3. **Browser Functional & Live Route Suite (`node frontend/tests/qa-browser-suite.mjs --live-url=...`):** **`17 passed, 0 failed`** (`8` mock interactive functional suites across all 9 pages + `9` read-only live VM101 UI route loads with `0` console errors, `0` page errors, and `0` live mutations).

---

## 5. Remaining Limitations

1. Live mutating workflows (new SOAR approvals/callbacks, case mutations, credential edits, cloud NVIDIA runs) were intentionally not triggered against live VM101 after deployment under strict no-mutation, dry-run, and `cloud_egress_mode=disabled` safety rules; behavioral coverage rests on the `203` isolated regression checks run against `d3562f5` on `qa/full-system-qa` prior to fast-forward merge plus read-only VM101 verification.
2. `infra/wazuh/active-response/tests/smoke-linux.sh` remains `BLOCKED` on the Windows workstation due to Docker Desktop Linux engine being offline; `soar-testbed` rebuilt cleanly with the updated `vigilance_ar.py` script and kept `002` active.
3. Plain HTTP over Tailscale (no TLS reverse proxy), single-operator `local-analyst` mode (`auth.enabled = false`), and `verify_tls = false` for Wazuh API TLS remain unchanged as known operational bounds for FYP1.

---

## 6. Functional Freeze & Handoff for Izzat (`ui/visual-refinement`)

Functional development is frozen at annotated tag **`fyp1-functional-freeze`** (`df81d0a`). A clean local branch **`ui/visual-refinement`** is prepared at exact commit `df81d0a` (`main` and `origin/main` remain untouched).

### Handoff Instructions (Git & Claude Code UI Refinement)
1. **Share / Push Branch (when ready):** `git push origin feat/fyp-stabilization ui/visual-refinement fyp1-functional-freeze` (not pushed automatically; push explicitly if sharing via GitHub).
2. **Working Branch for Izzat:** Check out `ui/visual-refinement` (`git checkout ui/visual-refinement`).
3. **Strict Functional Guardrails During Visual Polish:**
   - Edit visual styling/layout (`frontend/src/**`, CSS/Tailwind classes, spacing, typography) only; **do NOT modify** `backend/**`, `agents/**`, `infra/**`, `compose*.yaml`, API paths, query parameter keys, `Drawer`/`ConfirmDialog` focus refs (`BUG-05`), `Settings` provider state scoping (`BUG-04`), `Alerts` URL/pagination logic (`BUG-12`), `IncidentDetail` resolved edit/error handling (`BUG-13`), or evidence/disclaimer/dry-run safety notices.
4. **Mandatory Regression Check Before Merging Visual Changes:**
   ```powershell
   npm --prefix frontend run build
   node --test frontend/tests/presentation.test.mjs
   node frontend/tests/qa-browser-suite.mjs
   ```
   All checks must report `0` errors before deploying any visual updates to VM101.

---

## 7. Quick Rollback Reference (To `21ae8d0`)

If rollback is ever needed on VM101:
1. `cd /home/docker/vigilance && git checkout rollback-21ae8d0`
2. Restore `.env` from `/home/docker/vigilance-backups/env-pre-d3562f5-20261209T125804Z` (`chmod 600 .env`)
3. `docker compose -f compose.remote.yaml up -d --build --no-deps backend frontend && docker compose -f compose.remote.yaml --profile soar-testbed up -d --build --no-deps soar-testbed && docker compose -f compose.remote.yaml up -d --no-deps --force-recreate n8n`
