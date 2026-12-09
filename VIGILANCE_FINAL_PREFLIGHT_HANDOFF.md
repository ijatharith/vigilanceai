# Vigilance AI — Final Preflight, Controlled Release Readiness & FYP Scope Freeze Handoff

**Audit Timestamp:** `2026-12-09 18:53+08:00`  
**Final Decision:** **CODE `READY FOR OPERATOR REVIEW` / LIVE DEPLOYMENT `BLOCKED` PENDING EXPLICIT OPERATOR APPROVAL & BOUNDARY DECISIONS**

---

## 1. Exact Reviewed Revision & Commit Status

| Repository Ref / Host | Exact Revision | Status & Notes |
|---|---|---|
| **Local `feat/fyp-stabilization` (`HEAD`)** | **`1338fcd3e6b5cadc69cdd55939ad82f4e13d5b8f`** (`1338fcd`, ahead 1 of `origin/main`) | Clean local commit `"Stabilize Alerts/Incident UI, SOAR policy checks, and AR error handling"`; **not pushed and not merged**. |
| **Cached `origin/main`** | `a5aa90b9d9303a14ae50e1bc0011ef2822ac3418` (`a5aa90b`) | Upstream base for `feat/fyp-stabilization`. |
| **Local `main`** | `1570d199ad2db7de62aa40ffc0442a7cae52b95b` (`1570d19`) | Completely untouched. |
| **Live VM101 (`/home/docker/vigilance`)** | `32beb11e3e052242c0212158a7baaf630375b276` (`32beb11`) | Unchanged (`0` queued/running investigations and `0` in-progress SOAR requests observed read-only on `2026-12-09`). |

**Committed Files in `1338fcd` (16 files, `+1098 / -116`, excluding `frontend/tsconfig.tsbuildinfo`, `.env`, and untracked handoff docs):**
- Backend: `backend/app/api/routes.py` (`_extract_username`), `backend/app/api/soar.py` (`CreateResponseRequest.normalise()` whitespace `< 10`-char fix + shared `_validate_for_dispatch`), `backend/tests/test_soar_api.py` (+6 new tests total: 5 `retry_dispatch` + 1 whitespace-reason test)
- Frontend: `frontend/src/lib/types.ts`, `frontend/src/lib/alertsPresentation.ts`, `frontend/src/lib/reportPresentation.ts`, `frontend/src/lib/format.ts`, `frontend/src/components/ui.tsx`, `frontend/src/pages/Alerts.tsx`, `frontend/src/pages/IncidentDetail.tsx` (includes auto-expanding `Technical Details: Evidence & Timeline` when clicking `#ev-...` chips), `frontend/src/pages/Soar.tsx`, `frontend/tests/presentation.test.mjs`
- Endpoint Active Response & Docs: `infra/wazuh/active-response/linux/vigilance_ar.py` (`_must_run` + safe idempotent `isolate()`), `infra/wazuh/active-response/tests/test_vigilance_ar.py` (+4 new tests), `README.md` (Compose labels), `writeup/SOAR_LIVE_RESPONSE.md` (updated label wording)

**Preflight Regression Checks & Additional Fixes Applied Before Commit `1338fcd`:**
1. **`CreateResponseRequest.normalise()` (`backend/app/api/soar.py#L46-L56`):** Enforced `len(self.reason) < 10` *after* `.strip()` so whitespace-only (`"          "`) or padded short (`"   short   "`) API payloads are rejected `422` just like `validateUndoReason()` in the UI.
2. **`IncidentDetail.tsx` Evidence Chip Anchors:** Added controlled state (`evidenceOpen`) + `hashchange`/click handler so clicking `#ev-001` automatically expands `<details>Technical Details: Evidence & Timeline</details>` and scrolls to the row.

---

## 2. Browser & Automated Test Results (`1338fcd` Source)

All automated suites and headless browser smoke checks executed **locally in isolated environments** (in-memory SQLite, mocked HTTP/command runners, or mocked local static SPA server on `127.0.0.1` — **never** against live VM101 or real endpoints):

| Verification Suite | Command & Environment | Exact Observed Result | Status / Scope |
|---|---|---|---|
| **Frontend Unit Tests** | `node --test frontend/tests/presentation.test.mjs` (Node v26.13.1) | **5 passed, 0 failed** (`287.5 ms`) | Tested `alertsPresentation.ts`, `reportPresentation.ts`, `validateUndoReason`, `responseStatusLabel`. |
| **Frontend Build & Typecheck** | `npm --prefix frontend run build` (`tsc -b && vite build`) | **Passed** (`42 modules`, `462 ms`) | `dist/` built cleanly with zero TypeScript errors. |
| **Headless Browser Smoke (CDP)** | `node <scratch>/preflight-browser-smoke.mjs` (Chrome Headless against `frontend/dist` + mocked `/api/v1/*` on `127.0.0.1`) | **Exited `0`** (`BROWSER SMOKE OK`, `0` console/runtime errors) | Verified at **1440×900** and **390×844** (no horizontal overflow): `/alerts` category pills + loaded-page scope note + `"Not available"` + `<details>` JSON drawer; `/incidents/case-0123456789ab` 4-section layout + prominent `Uncertainty & limitations` + `#ev-001` click opening Evidence `<details>`; `/soar` `Dry run completed` / `Recorded` / `Accepted by Wazuh — endpoint execution not verified` + disabled Undo button & `role="alert"` for `"   short  "`. |
| **Backend SOAR Pytest** | `PYTHONPATH=backend/.venv/Lib/site-packages;backend` + `agents/vigil-agents/.venv/Scripts/python.exe -m pytest backend/tests` | **35 passed** in `4.36 s` (`20` API + `15` policy) | In-memory SQLite + mocked `_dispatch`; covers new whitespace reason & `retry_dispatch` policy parity tests. |
| **Linux Active Response Pytest** | `agents/vigil-agents/.venv/Scripts/python.exe -m pytest infra/wazuh/active-response/tests/test_vigilance_ar.py` | **16 passed** in `0.83 s` | Mocked `Runner`; includes 4 new `isolate()` error propagation & idempotent undo tests. |
| **Multi-Agent Core Pytest** | `agents/vigil-agents/.venv/Scripts/python.exe -m pytest agents/vigil-agents/tests` | **52 passed** in `6.85 s` | In-memory SQLite + offline/mock transports. |
| **n8n Policy JS Tests** | `node infra/n8n/tests/policy.test.mjs` | **18 passed** (`N8N POLICY OK (18)`) | Tests actual JS code extracted from `vigilance-response.json`. |
| **Windows AR `-WhatIf` Harness** | `powershell -NoProfile -File infra/wazuh/active-response/windows/tests/run-whatif.ps1` | **13 passed** (`WHATIF OK`) | Dry command preview into temp dir; zero host changes. |
| **Linux Container `iptables` Smoke** | `infra/wazuh/active-response/tests/smoke-linux.sh` | **SKIPPED** | Local Docker Desktop daemon not running (`dockerDesktopLinuxEngine` unavailable); not executed on VM101 or live testbed. |

**Semantic Verification:** Live `succeeded` responses now display **`Accepted by Wazuh — endpoint execution not verified`** across both apply and undo actions unless `result.endpoint_verified === true` is explicitly present.

---

## 3. Security Release Gate (Read-Only Assessment)

| Gate Check | Read-Only Observed Fact | Gate Result & Required Action |
|---|---|---|
| **Service Reachability & Bindings** | `postgres` (`:5432`), `backend` (`:8000`), `agents-api` (`:8100`) bind strictly to `127.0.0.1` on VM101. **However**, `frontend` (`:8080`), `n8n` (`:5678`), and `ssh` (`:22`) bind to `0.0.0.0`. Vigilance has **no individual user authentication** (`auth.enabled: false`; `"local-analyst"`). | **BLOCKER (outside trusted private lab)** — Binding `:5678` and `:8080` to `0.0.0.0` exposes unauthenticated dashboard & admin UI to the local network/tailnet. |
| **Firewall (`ufw`) & Tailscale ACLs** | **`UNKNOWN`** — Host `ufw status` requires `sudo` (not elevated during read-only inspection), and Tailscale ACL policy rules are not readable from the client host. Tailscale membership alone does **not** prove per-user authorization or LAN exclusion (`0.0.0.0`). | **BLOCKER FOR UNRESTRICTED RELEASE** — Cannot verify only approved team devices can reach `:8080` / `:5678`. |
| **Recommended Minimal Access Restriction (Not Applied)** | Keep `compose.remote.yaml` changes minimal and scoped: bind `n8n` `:5678` to `127.0.0.1:5678:5678` (preserving internal `http://n8n:5678` Docker webhook calls from `backend`), bind `frontend` `:8080` to VM101's Tailscale IP or put it behind HTTP Basic Auth / Tailscale Serve, and verify `ufw` + Tailscale ACLs to approved team devices only. | Awaiting explicit operator approval before editing live Compose or firewall settings. |
| **Current VM101 SOAR Mode** | Observed via read-only `GET /api/v1/soar/policy`: **`live: true`**, `allowed_agents: ["002"]` (`vigilance-ar-testbed` only; `000` Manager & `001` laptop excluded). | **OPERATOR DECISION REQUIRED** — Recommended default release mode is **`dry-run`** (`N8N_DRY_RUN=true`, `SOAR_LIVE_ENABLED=false`) via `sudo bash infra/soar-deploy.sh dryrun`, switching to `live` (`002` only) only during supervised viva tests. |
| **TLS Verification Limitation** | `.deploy/wazuh-root-ca.pem` exists on VM101, while `compose.remote.yaml` sets `WAZUH_VERIFY_SSL="false"`, `WAZUH_INDEXER_VERIFY_SSL="false"`, and `allowUnauthorizedCerts: true` in n8n. Read-only `openssl` shows Wazuh Manager cert `CN=wazuh.com, SAN=DNS:localhost`, which **mismatches** the VM100 LAN IP in `WAZUH_API_URL`. | **DOCUMENTED LAB LIMITATION** — Requires a separate approved CA/SAN certificate update (matching SAN hostname/IP) before enabling verification; never treat this prototype as production-hardened. |

---

## 4. Deployment & Rollback Plan (NOT EXECUTED — Approval Required)

### 4.1 Affected Components on VM101
Commit `1338fcd` modifies **three** deployed containers on VM101:
1. **`backend`** (`backend/app/api/routes.py`, `backend/app/api/soar.py`)
2. **`frontend`** (`frontend/src/*` bundled by Nginx image build)
3. **`soar-testbed`** (`infra/wazuh/active-response/linux/vigilance_ar.py` is **baked into the image at build time** by `infra/wazuh/testbed/Dockerfile` into `/var/ossec/active-response/bin/vigilance-*`! Rebuilding only `backend`/`frontend` does **NOT** update the endpoint script on `002`. Any other Linux host running Active Response must also re-run `install-linux.sh`.)

### 4.2 Safe Deployment Steps (Awaiting Explicit Operator Approval)
1. **Pre-Flight Idle Check:** Re-confirm via `/api/v1/ai/investigations` and `/api/v1/soar/requests` that zero jobs are `queued`/`running` and zero requests are `dispatched` (`0` / `0` observed on `2026-12-09`).
2. **Verified Non-Empty Backups (Preserving Volumes & History):**
   - Back up `.env` (`install -m 600 -o root -g root .env /home/docker/vigilance-backups/env-<ts>`).
   - Dump both Postgres DBs (`pg_dump -Fc` for `vigilance` and `n8n` via `docker compose -f compose.remote.yaml exec -T postgres ...`) and verify **non-empty (`test -s`)** plus structural readability (`pg_restore --list <dump> >/dev/null`). *(Note: readable dump verifies archive integrity, not a full restore drill.)*
   - Preserve `postgres-data`, `agents-cache`, `n8n-data`, and `soar-testbed-ossec` volumes (**never** use `docker compose down -v` or prune volumes).
3. **Sync & Build Only Affected Services (`--no-deps`):**
   - Push/pull reviewed commit `1338fcd` cleanly onto VM101 `/home/docker/vigilance` and run `docker compose -f compose.remote.yaml config --quiet`.
   - Rebuild and recreate without cascading restarts:
     `docker compose -f compose.remote.yaml up -d --build --no-deps backend frontend`
   - If updating C1 (`vigilance_ar.py`) on the disposable testbed container:
     `docker compose -f compose.remote.yaml --profile soar-testbed up -d --build --no-deps soar-testbed`
     then verify existing agent `002` client key preserved in `soar-testbed-ossec` and `GET /api/v1/wazuh/agents` still reports `002 vigilance-ar-testbed (active)`.
   - Set desired SOAR release mode explicitly (recommended default: `sudo bash infra/soar-deploy.sh dryrun`).
4. **Post-Deploy Read-Only Verification:**
   - Poll `/api/v1/health` (`overall: "healthy"`, 5/5 services connected).
   - Check `/api/v1/soar/policy` confirms expected mode (`live: false` for dry-run default; `allowed_agents` contains no `000`/`001`).
   - Open `/alerts`, `/incidents/<id>`, and `/soar` in browser from an approved team device and confirm UI rendering and read-only evidence visibility.

### 4.3 Per-Component Rollback Plan
- Checkout previous VM101 revision `32beb11` (or `a5aa90b`), rebuild affected services:
  `docker compose -f compose.remote.yaml up -d --build --no-deps backend frontend`
  (and `--profile soar-testbed up -d --build --no-deps soar-testbed` if rebuilt), restoring `.env` from `/home/docker/vigilance-backups/env-<ts>` if mode switches changed.
- Because `1338fcd` introduced **zero database schema migrations**, application/code rollback is clean; however, database restore is **not** claimed lossless without testing a `pg_restore` drill first.

---

## 5. Sanitized Evidence Locations & FYP Scope Freeze Statement

- **Sanitized Headless Chrome Screenshots (Local Scratch):** `<local-artifact-dir>\scratch\preflight-screenshots\`
  - `alerts-desktop.png`, `alerts-drawer-desktop.png`, `alerts-mobile.png`
  - `incident-desktop.png`, `incident-mobile.png`
  - `soar-desktop.png`, `soar-undo-invalid-desktop.png`, `soar-mobile.png`
- **Test Harness Script (Local Scratch):** `<local-artifact-dir>\scratch\preflight-browser-smoke.mjs`
- **Scope Freeze Statement (Subject to FYP Supervisor Confirmation):**
  - **Frozen Demo/Evaluation Scope:** (1) Suspicious authentication activity (sanitized failed-login fixtures, AI triage, dry-run / testbed-gated response), (2) Suspicious file indicators (harmless sample metadata & hash reputation lookup, read-only forensics recommendation), and (3) Benign activity / negative policy controls (safe handling + explicit rejection of protected targets).
  - **Out of Scope / Unchanged:** Other Wazuh rule categories continue to ingest cleanly into `Other Alerts` without restriction, and no claims are made regarding DDoS, SQLi, XSS, malware detonation, autonomous containment, or production multi-user security. No new agents, alert clustering, IOC dashboards, model training, or DB migrations were added.

---

## 6. Final Release Decision

- **Code & Test Readiness (`feat/fyp-stabilization` @ `1338fcd`):** **`READY FOR OPERATOR REVIEW`** — All 7 automated suites + headless desktop/mobile browser smoke checks passed cleanly, `main` is untouched at `1570d19`, and zero secrets or sensitive data appear in code or docs.
- **Live Deployment / Exposure Status:** **`BLOCKED` UNTIL OPERATOR APPROVAL** for three concrete reasons:
  1. Unverified access restrictions (`ufw` / Tailscale ACLs unreadable without `sudo`/console) while `:8080` and `:5678` bind `0.0.0.0` without individual app login.
  2. VM101 currently runs in `LIVE` mode (`allowed_agents: ["002"]`) rather than default `dry-run`; operator must decide desired post-deploy mode.
  3. Live deployment, service rebuilds (`backend`, `frontend`, `soar-testbed`), and any network/TLS configuration changes require explicit operator authorization.
