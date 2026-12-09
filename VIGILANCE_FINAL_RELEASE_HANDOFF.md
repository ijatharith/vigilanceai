# Vigilance AI — Final Release & FYP1 Freeze Handoff

**Date:** `2026-12-09 20:10+08:00`  
**Deployment Status:** **`READY — AWAITING OPERATOR DEPLOYMENT APPROVAL`** *(no live VM101 changes, container restarts, firewall mutations, or cloud LLM calls were executed)*

---

## 1. Executive Summary
This final hardening pass adds **two fail-closed P0 safeguards** without adding agents, UI redesigns, DB schema changes, or new features:
1. **Fail-Closed Cloud Privacy Gate (`VIGIL_CLOUD_EGRESS_MODE=disabled` default):** Blocks all outbound cloud LLM inference and capability probes *before any network connection* unless explicitly set to `synthetic_only` **and** executing strictly against a server-owned fixture JSON in `mock` connector mode. Real Wazuh alerts, spoofed client `"synthetic"` markers, and live-tool runs are blocked deterministically; offline deterministic mode (`offline / deterministic-readonly-v1`) stays unaffected.
2. **Private Access Bindings & Dry-Run Defaults (`compose.remote.yaml`, `.env.example`, `infra/soar-deploy.sh`):** Changes `n8n` (`:5678`) and `frontend` (`:8080`) host bindings from `0.0.0.0` to loopback defaults (`N8N_BIND_IP=127.0.0.1`, `FRONTEND_BIND_IP=127.0.0.1`), updates `FRONTEND_ORIGIN` fallback, and moves `soar-deploy.sh` health polling to `127.0.0.1:8000` so loopback backend health checks succeed even when the UI binds to the host Tailscale IP.

Both commits (`1338fcd` stabilization + `21ae8d0` hardening) sit cleanly on local branch `feat/fyp-stabilization`, verified locally across all 7 automated suites, Compose config validation, and isolated Chrome browser smoke tests, awaiting explicit operator approval before deployment to VM101.

---

## 2. Exact Revisions, Scope & Changed Files

| Target | Revision / Branch | Status |
|---|---|---|
| **Local `main`** | `1570d199ad2db7de62aa40ffc0442a7cae52b95b` (`1570d19`) | Untouched |
| **Cached `origin/main`** | `a5aa90b9d9303a14ae50e1bc0011ef2822ac3418` (`a5aa90b`) | Upstream base |
| **Reviewed Stabilization Commit (`feat/fyp-stabilization`)** | `1338fcd3e6b5cadc69cdd55939ad82f4e13d5b8f` (`1338fcd`) | Committed locally (`+1098 / -116`, 16 files) |
| **Reviewed Hardening Commit (`feat/fyp-stabilization` `HEAD`)** | **`21ae8d0a58fb38b6f4a0a0b57629de4fa28e0145`** (`21ae8d0`, ahead 2 of `origin/main`) | Committed locally (**not pushed/merged**) |
| **Live VM101 (`/home/docker/vigilance`)** | `32beb11e3e052242c0212158a7baaf630375b276` (`32beb11`) | Unchanged (`0` running jobs / `0` in-progress SOAR requests observed read-only) |

**Files Modified / Created in Hardening Commit `21ae8d0` (13 files, `+304 / -15`):**
- `agents/vigil-agents/vigil/core/settings.py`: `Settings.cloud_egress_mode` (`VIGIL_CLOUD_EGRESS_MODE`, default `"disabled"`).
- `agents/vigil-agents/vigil/llm/adapter.py`: Added `CloudEgressBlockedError(ProviderInferenceError)` and fail-closed `egress_authorized: bool = False` gate inside `OpenAICompatibleAdapter.complete()` before any HTTP client creation.
- `agents/vigil-agents/vigil/llm/privacy_gate.py`: `canonical_alert_hash()`, `trusted_fixture_hashes()`, `is_trusted_synthetic_alert()`, `enforce_cloud_egress()` (verifies server fixture digest + `connector_mode == "mock"`).
- `agents/vigil-agents/vigil/llm/model_manager.py`: Accepts `settings`, enforces `enforce_cloud_egress()` inside both `adapter_for(..., alert=...)` and `probe_tool_capability()`.
- `agents/vigil-agents/vigil/agents/registry.py`, `agents/vigil-agents/vigil/agents/base.py`, `agents/vigil-agents/vigil/api/routes/health.py`: Pass `settings` and `request.alert` through, and report `"cloud_egress_mode"` on `/ready` (surfaced via `/api/v1/health` and `/api/v1/ai/health`).
- `agents/vigil-agents/tests/security/test_cloud_privacy_gate.py`, `agents/vigil-agents/tests/unit/test_nvidia_streaming.py`: 6 new privacy-gate tests; low-level transport tests explicitly authorize synthetic transport.
- `compose.remote.yaml`, `compose.yaml`, `.env.example`, `infra/soar-deploy.sh`: `VIGIL_CLOUD_EGRESS_MODE` env wiring, `FRONTEND_BIND_IP`/`N8N_BIND_IP` (`127.0.0.1` fail-closed defaults), and `127.0.0.1:8000` deploy health check.

---

## 3. Cloud Privacy Gate Behavior, Provider Unknowns & Offline Mode

- **What Is Blocked by Default (`VIGIL_CLOUD_EGRESS_MODE=disabled`):** Every cloud LLM investigation call, multi-round tool continuation, chat call, and capability probe raises `CloudEgressBlockedError` before opening a socket (`0` network calls). `BaseAgent.run()` marks failed cloud runs `FAILED` with explicit policy rationale rather than faking offline results.
- **What `synthetic_only` Permits:** Only explicitly approved server-side runs where `VIGIL_CONNECTOR_MODE=mock` **and** `canonical_alert_hash(alert.original_alert)` matches a tracked fixture JSON in `fixtures/alerts/*.json`. Spoofed client JSON fields (`"synthetic": true`), log text phrases, and `wazuh` connector runs are all blocked (`TESTED` via `httpx.MockTransport`).
- **Residual Limitations:** Even under `synthetic_only`, `AgentRuntime` transmits fixture fields, hashes, and tool output JSON verbatim to the selected provider (`OPENROUTER`/`OPENAI`/`DEEPSEEK`/`NVIDIA`), so real endpoint telemetry must never be put into `fixtures/alerts/`. NVIDIA hosted trial account terms, exact policy revision date, and active model quotas remain **`UNKNOWN`** (unverified behind operator login).
- **Offline Demo Path (`deterministic-readonly-v1`):** Assigning agents to provider `"offline"` runs `AgentRuntime._execute_offline()` cleanly against Wazuh/mock telemetry with **zero external egress**, and is accurately labeled `offline` / `deterministic-readonly-v1` (not presented as cloud LLM reasoning).

---

## 4. Access Boundary, SOAR Mode & TLS Limitations

- **Access Bindings Observed (Read-Only on VM101 before deployment):**
  - Loopback-only (`127.0.0.1`): Postgres (`:5432`), Backend (`:8000`), `agents-api` (`:8100`).
  - Previously `0.0.0.0` on live VM101 (`32beb11`): `frontend` (`:8080`), `n8n` (`:5678`), SSH (`:22`). `n8n /rest/workflows` returned `HTTP 401` unauthenticated (`n8n /healthz` `HTTP 200`); Vigilance UI/API still has **`auth.enabled: false`** (`local-analyst` unauthenticated, not per-user attribution). Host `ufw` and Tailscale ACLs remain **`UNKNOWN`** without elevated sudo/console inspection.
  - Hardened `21ae8d0` defaults `N8N_BIND_IP=127.0.0.1` (blocking direct LAN/tailnet n8n UI exposure while preserving internal Docker webhooks) and `FRONTEND_BIND_IP=127.0.0.1` (or operator-selected Tailscale interface IP for approved tailnet access).
- **SOAR Mode:** Currently **`LIVE`** on VM101 for disposable `soar-testbed` (`002`) only (`000`/`001` excluded). **Target release mode in pending deployment plan is `dry-run`** (`N8N_DRY_RUN=true`, `SOAR_LIVE_ENABLED=false`).
- **TLS (Deferred Limitation):** `WAZUH_VERIFY_SSL` and `WAZUH_INDEXER_VERIFY_SSL` remain `false` (and n8n `allowUnauthorizedCerts=true`) because the Wazuh Manager certificate (`CN=wazuh.com, SAN=DNS:localhost`) mismatches VM100's private LAN IP even though `.deploy/wazuh-root-ca.pem` exists. Separate future certificate SAN alignment + TLS verification rollout is recommended before any non-lab use. System is **not production-hardened**.

---

## 5. Verification Ledger (`21ae8d0`, Local Isolated Environments Only)

| Suite / Check | Exact Scope & Type | Actual Output Summary |
|---|---|---|
| `agents/vigil-agents/tests` (`pytest`) | Local / SQLite in-memory + `httpx.MockTransport` | **58 passed** (`5.19 s`; includes 6 new privacy-gate tests in `test_cloud_privacy_gate.py`) |
| `backend/tests` (`pytest`) | Local / SQLite in-memory + mocked `_dispatch` | **35 passed** (`3.69 s`; includes retry policy parity + whitespace reason `422` tests) |
| `infra/wazuh/active-response/tests/test_vigilance_ar.py` (`pytest`) | Local / Mocked `Runner` | **16 passed** (`0.58 s`; includes `isolate()` apply/undo error propagation tests) |
| `frontend/tests/presentation.test.mjs` (`node --test`) | Local / Pure unit tests | **5 passed, 0 failed** (`227.3 ms`) |
| `npm --prefix frontend run build` | Local / TypeScript + Vite bundle | **Built cleanly** (`42 modules`, `505 ms`) |
| Headless Chrome CDP smoke (`<scratch>/preflight-browser-smoke.mjs`) | Local `127.0.0.1` mock API, `1440×900` & `390×844` | **`BROWSER SMOKE OK` (`exit 0`, `0` runtime errors)** |
| `infra/n8n/tests/policy.test.mjs` (`node`) | Local / Extracted n8n JS assertions | **18 passed (`N8N POLICY OK (18)`)** |
| `infra/wazuh/active-response/windows/tests/run-whatif.ps1` | Local / Non-mutating `-WhatIf` command preview | **13 passed (`WHATIF OK`)** |
| `docker compose config --quiet` (`compose.remote.yaml` & `compose.yaml`) | Local / Compose interpolation check (`.env.example`) | **Exited `0`** on both files |
| `infra/wazuh/active-response/tests/smoke-linux.sh` | Real `iptables` in disposable Docker Linux container | **SKIPPED** (local Docker Desktop Linux engine stopped; not run on VM101) |

---

## 6. Pending Deployment, Backup & Rollback Plan (Awaiting Approval)

**Will Execute on VM101 ONLY After Explicit Operator Approval:**
1. Confirm `0` running/queued jobs and `0` dispatched SOAR requests on VM101.
2. Create protected `.env` backup (`chmod 600 root:root`) and `pg_dump -Fc` backups of `vigilance` and `n8n` DBs in `/home/docker/vigilance-backups/`, validating non-empty (`test -s`) and `pg_restore --list` readability (volumes preserved; zero `down -v`).
3. Fast-forward/checkout `feat/fyp-stabilization` (`21ae8d0`) on `/home/docker/vigilance` and validate `docker compose -f compose.remote.yaml config --quiet`.
4. Update VM101 `.env` per operator decision: `VIGIL_CLOUD_EGRESS_MODE=disabled`, `N8N_DRY_RUN=true`, `SOAR_LIVE_ENABLED=false`, `N8N_BIND_IP=127.0.0.1`, and approved `FRONTEND_BIND_IP` (`127.0.0.1` or VM101's Tailscale IP).
5. Rebuild only affected services preserving tunnel/Postgres/keys:
   - `docker compose -f compose.remote.yaml up -d --build --no-deps backend frontend agents-api agents-worker`
   - `docker compose -f compose.remote.yaml up -d --no-deps --force-recreate n8n`
   - `docker compose -f compose.remote.yaml --profile soar-testbed up -d --build --no-deps soar-testbed` (delivering updated `vigilance_ar.py` while keeping `soar-testbed-ossec` key and agent `002` active).
6. Verify `/api/v1/health` (`overall: healthy`, `cloud_egress_mode: disabled`, `dry_run: true`), test approved access vs refused direct `:5678`/`:8080` LAN access, and capture live FYP1 screenshots (or switch agent assignments to `offline / deterministic-readonly-v1` if requested for offline showcase).
7. **Rollback:** Checkout `32beb11` on VM101, restore backed-up `.env`, and rebuild affected `--no-deps` services.

---

## 7. Sanitized Screenshot Index (`MOCK / ISOLATED` — Pre-Deployment)

Captured from local `127.0.0.1` mock server against build `21ae8d0`/`1338fcd` (code-identical frontend): `<local-artifact-dir>\scratch\preflight-screenshots\`
- `alerts-desktop.png`, `alerts-drawer-desktop.png`, `alerts-mobile.png` *(labeled `MOCK / ISOLATED`)*
- `incident-desktop.png`, `incident-mobile.png` *(labeled `MOCK / ISOLATED`)*
- `soar-desktop.png`, `soar-undo-invalid-desktop.png`, `soar-mobile.png` *(labeled `MOCK / ISOLATED`; `soar-desktop.png` banner shows mock `live: true`)*

*(Live VM101 screenshots across Dashboard, Alerts, Incidents, SOAR dry-run, and Audit Logs will be captured right after approved deployment.)*

---

## 8. Remaining Blockers & Next Steps for FYP1
- **Release Gate Blocker:** Operator approval required for VM101 deployment, `FRONTEND_BIND_IP` choice (`Tailscale IP` vs `127.0.0.1`), optional switch of VM101 agent assignments to `offline / deterministic-readonly-v1` (since default `VIGIL_CLOUD_EGRESS_MODE=disabled` rejects cloud calls on live telemetry), and future TLS/firewall hardening outside lab scope.
- **After Deployment Passes:** Maintain strict feature freeze; proceed to FYP1 Chapters 1–3 writeup, poster preparation, and dry-run/offline demo rehearsal.
