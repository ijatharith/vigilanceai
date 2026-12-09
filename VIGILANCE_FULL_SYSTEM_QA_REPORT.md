# Vigilance AI — Full System Functional QA Report

**Document Status:** `QA COMPLETE — FIXES VERIFIED ON qa/full-system-qa (AWAITING DEPLOYMENT APPROVAL)`  
**Report Date (UTC):** `2026-12-09T12:55Z`  
**Baseline Deployed Revision (VM101):** `feat/fyp-stabilization` at `21ae8d0a58fb38b6f4a0a0b57629de4fa28e0145` (`21ae8d0`)  
**Verified Local QA Branch:** `qa/full-system-qa` at `d3562f53a7f0bb46fd73ce6d590619cb7cf112fd` (`d3562f5`)  
**Previous Verified Handoffs Reused:** [VIGILANCE_FINAL_RELEASE_HANDOFF.md](./VIGILANCE_FINAL_RELEASE_HANDOFF.md), [VIGILANCE_DEPLOYMENT_VERIFICATION.md](./VIGILANCE_DEPLOYMENT_VERIFICATION.md)

---

## 1. Tested Revisions and Environments

| Target | Revision / Branch | Scope & Constraints |
|---|---|---|
| Local Consolidated QA Branch | `qa/full-system-qa` (`d3562f5`, merging `09fc7b1`, `baec0ef`, `3839fac`, `5346f77` atop `21ae8d0`) | Full isolated regression testing and Chrome Headless CDP workflows (`mock` API + built `frontend/dist`, SQLite in-memory, `MockTelemetryConnector`, `httpx.MockTransport`, mocked Linux AR `Runner`, Windows PowerShell `-WhatIf`, Node `n8n` policy suite). |
| Live VM101 Deployment | `21ae8d0` (unchanged; read-only verification only) | Strict read-only `GET` API checks, headless Chrome read-only page loads over Tailscale, and external socket-refusal checks (`:5678` refused, `cloud_egress_mode: disabled`, `live: false`, `dry_run: true`). Zero live mutations executed. |

> **Reusable Verification Assets Preserved:** [frontend/tests/qa-browser-suite.mjs](./frontend/tests/qa-browser-suite.mjs), [backend/tests/test_qa_functional.py](./backend/tests/test_qa_functional.py), [backend/tests/test_soar_qa_edges.py](./backend/tests/test_soar_qa_edges.py), [agents/vigil-agents/tests/integration/test_qa_functional.py](./agents/vigil-agents/tests/integration/test_qa_functional.py), plus expanded assertions in `policy.test.mjs`, `test_vigilance_ar.py`, and `run-whatif.ps1`.

---

## 2. Complete Functionality and Interactive-Control Inventory

### 2.1 Frontend Pages, Routes & Interactive Controls (`frontend/src/**`)

- **Shell & Routing (`App.tsx`, `Layout.tsx`, `ui.tsx`):** Routes `/ -> /dashboard`, `/dashboard`, `/alerts`, `/incidents`, `/incidents/:caseId`, `/ai-analyst`, `/soar`, `/endpoints`, `/audit-logs`, `/settings`, and `*` 404 fallback (`EmptyState`). Controls: Skip link, 8 sidebar `NavLink` items, Sidebar Collapse/Expand (`vigilance.sidebar` `localStorage`), mobile menu drawer + backdrop, breadcrumb navigation, TopBar Global Search (`case-...` direct navigation vs `/alerts?q=`), `HealthIndicator` popover + `Recheck` + Escape/outside-click dismiss, Toast notifications, `Drawer` (`onClose`/Escape), and `ConfirmDialog` (`onConfirm`/`onCancel`/Escape).
- **Overview (`Overview.tsx`):** `Refresh` button; 6 KPI `<Link>` cards (`Stored alerts`, `Critical`, `Running`, `Completed`, `Endpoints`, `Awaiting review`); `Alert activity` `Show table` / `Show chart` toggle + interactive SVG bars with hover/focus tooltips; `Most frequent rules` links (`/alerts?rule_id=`); `Recent alerts` clickable + keyboard-accessible rows (`/alerts?alert=`); `AiBriefing` card + `/incidents/:caseId` link; `Investigations` links; `Endpoint health` links (`/alerts?agent_id=`).
- **Security Alerts (`Alerts.tsx`):** Source tabs (`Stored (PostgreSQL)` | `Live (Wazuh Indexer, 24 h)`); `Refresh live`, `Delete all` + `ConfirmDialog`, `Sync from Wazuh`; category tabs (`All Alerts`, `Authentication`, `File Activity`, `Other Alerts`); debounced `Search` input, `Severity` select, `Endpoint` select (including 0-alert URL-referenced agent), `Rule ID` input, `Clear` button, `Previous`/`Next` pagination; `StoredAlertDrawer` (`Technical Details` collapsible `<details>`, `Related alerts`, `Delete stored alert` + `ConfirmDialog`, `Open case-...`, `Investigate with AI`); `LiveAlertDrawer` (`Technical Details` collapsible `<details>`, `Investigate with AI`).
- **Incidents & Incident Detail (`Incidents.tsx`, `IncidentDetail.tsx`):**
  - List: `Refresh`, `New investigation` link, status filter tabs (`All`, `Running`, `Awaiting review`, `Reviewed`, `Failed`), keyboard/click row navigation, per-row `Delete` + `ConfirmDialog`.
  - Detail: `<- Incidents` back link, `Refresh`, `Export JSON` (`downloadJson`), `Delete` + `ConfirmDialog`; `Case summary` + alert link; `What happened?`, `Why does it matter?`, `Uncertainty & limitations`; `LifecyclePanel` (Status select `new`/`triage`/`investigating`/`awaiting_review`/`resolved`/`closed`, Assigned analyst input, Disposition select + Resolution summary textarea when `resolved`, `Save case status`); `ReviewPanel` (Optional note textarea, `Accept findings`, `Reject findings`, `Escalate`); collapsible `Technical Details: Evidence & Timeline` (`<details>` auto-expanding when `#ev-...` chip clicked) and `Technical Details: Specialist Results` (specialist tabs + `ToolCalls` argument expanders); `Create SOAR approval request` link (`/soar?case_id=...`).
- **AI Analyst (`AiAnalyst.tsx`):** `Recent cases` selector buttons; 3 input mode tabs (`Stored alert`, `Paste JSON`, `Sample alerts`); live stored-alert search + listbox selection; JSON textarea with live syntax/object validation; 4 prebuilt sample alert cards; `Run investigation` submit; `ActiveRun` live polling card + `Open full report` link + offline/provider labels; `AgentRoster` collapsible tool/skill `<details>`.
- **SOAR Automation (`Soar.tsx`):** `Refresh`; `Pending approvals` (`Approve`, `Reject`, `Delete` + `ConfirmDialog`, `Open case-...`); `Execution history` (`Retry dispatch` on `approved`, `Undo` + `ConfirmDialog` with >=10-char `validateUndoReason` textarea, `Delete` + `ConfirmDialog`, `Execution details` `<details>`, truthful `Accepted by Wazuh — endpoint execution not verified` / `Dry run completed` labels); `Investigation recommendations` (`Use in form` prefill); `Create approval request` form (`Select case`, `Case ID`, `Action` select across 8 actions, `Endpoint` select, `Target` input, `Reason` textarea, `Request approval`).
- **Endpoints (`Endpoints.tsx`):** `Refresh`, 4 KPIs, status tabs (`All`, `Active`, `Disconnected`, `Other`), click/keyboard rows, `Endpoint Drawer` (`/alerts?agent_id=` link + Raw JSON).
- **Audit Logs (`AuditLogs.tsx`):** `Refresh`, `Action` select, `Result` select, `Clear` filters button, per-row `Show`/`Hide` context JSON toggle, `Previous`/`Next` pagination.
- **Settings (`Settings.tsx`):** `Recheck connections`; 4 sub-tabs (`Integrations`, `AI Agents`, `Security & Policy`, `System Info`); `ModelAssignmentCard` per agent (`Provider` select, API key password input + `Connect & load models` / `Replace key` / `Remove key from UI`, `Model` select, `Save assignment`, `Test saved model`, `Refresh models`, tools/skills `<details>`).

### 2.2 Backend, VIGIL Agents & SOAR/Infra Inventory

- **Backend API (`backend/app/api/**`):** `main.py`/`errors.py` (CORS, `SQLAlchemyError -> 503`, `Exception -> 500`, uniform error envelope); `dashboard.py` (`GET /api/v1/dashboard/stats`); `routes.py` (`GET /api/v1/wazuh/{status,agents}`, `GET /api/v1/{alerts,wazuh/alerts}`, `POST /api/v1/alerts/sync`, `GET/DELETE /api/v1/alerts/stored{,/{alert_id}}`); `investigations.py` (`GET /api/v1/ai/{health,agents,investigations,investigations/{case_id},investigations/{case_id}/report,recommendations}`, `POST /api/v1/ai/investigations{,/from-alert/{alert_id},/{case_id}/review}`, `PUT /api/v1/ai/investigations/{case_id}/lifecycle`, `DELETE /api/v1/ai/investigations/{case_id}`); `ai_settings.py` (`GET /api/v1/ai/providers{,/{id}/models}`, `PUT|DELETE /api/v1/ai/providers/{id}/credential`, `PUT /api/v1/ai/agents/{id}/model`, `POST /api/v1/ai/agents/{id}/model/probe`); `soar.py` (`GET /api/v1/soar/{policy,requests}`, `POST /api/v1/soar/requests{,/{id}/decision,/{id}/dispatch,/callback}`, `DELETE /api/v1/soar/requests/{id}`); `system.py` (`GET /api/v1/{health,settings/integrations,audit-logs}`).
- **VIGIL Agents Service (`agents/vigil-agents/vigil/**`):** FastAPI service (`/health`, `/ready`, `/api/v1/{agents,providers,investigations...}` with `require_bearer` auth & 256 KiB payload limit); LangGraph `prepare -> investigate` workflow; `AgentRuntime` bounded tool calls + deterministic `_execute_offline`; `EvidenceValidator`; Wazuh `normalizer`; `llm/privacy_gate.py` & `OpenAICompatibleAdapter.egress_authorized` fail-closed gate.
- **SOAR Policy, n8n & Active Response (`soar_policy.py`, `infra/**`):** Policy checks (`check_ip`, `check_user`, `check_agent`, `UNDO_OF` mapping); 11-node `n8n` workflow (`infra/n8n/build_workflow.py` in sync with `vigilance-response.json`); Linux `vigilance_ar.py` & Windows `vigilance_ar.ps1` AR scripts; Ubuntu testbed container `vigilance-soar-testbed` (`agent 002`); Compose private socket bindings (`FRONTEND_BIND_IP`, `N8N_BIND_IP`).

---

## 3. Test Case Matrix

| ID | Area | Scope / Case Tested | Env Type | Expected Outcome | Actual Outcome | Status |
|---|---|---|---|---|---|---|
| QA-FE-01 | Shell & Nav | All 9 routes, 404 fallback, sidebar collapse, mobile menu (1440x900 & 390x844), health popover Escape/outside-click, global search (`case-...` & keyword) | Isolated Mock + Chrome CDP | All routes render with 0 console/page errors and 0 horizontal overflow | All assertions passed (`0` errors, `0` overflow) | `PASS` |
| QA-FE-02 | Overview | KPIs, `Show table`/`Show chart` toggle + SVG tooltip, briefing loading/error states (without false empty state), keyboard Enter/Space row nav | Isolated Mock + Chrome CDP | Loading/error states distinguish cleanly; keyboard nav navigates to alert drawer | Passed after `BUG-14` fix | `PASS` |
| QA-FE-03 | Alerts | URL param sync + filter clearing, 0-alert endpoint option, category filter counts, pagination recovery on last-row delete, drawer + raw JSON + delete confirm reset | Isolated Mock + Chrome CDP | Empty page-2 auto-recovers; URL changes sync cleanly without wiping edits | Passed after `BUG-12` fix | `PASS` |
| QA-FE-04 | Incidents | Invalid case ID error, resolved metadata edit (`disposition`/`summary`), cross-case `specTab` reset, review submit, `#ev-` auto-expand, 404 non-spinner error | Isolated Mock + Chrome CDP | Save button enables on disposition edit; `#ev-` expands accordion; 404 stops spinner | Passed after `BUG-13` fix | `PASS` |
| QA-FE-05 | AI Analyst | Stored alert search/select, invalid JSON error vs valid JSON submit, sample card submit, polling progress, offline label verification, health error state | Isolated Mock + Chrome CDP | Invalid JSON blocked inline; sample submits cleanly with offline model label | Passed | `PASS` |
| QA-FE-06 | SOAR | Policy validation, `ConfirmDialog` Undo textarea continuous typing without focus loss, approve/reject/retry dispatch, `Use in form`, execution error & agent load error | Isolated Mock + Chrome CDP | Full reason text typed uninterrupted; API errors show `ErrorState` cleanly | Passed after `BUG-05` & `BUG-15` fixes | `PASS` |
| QA-FE-07 | Endpoints / Audit / Settings | Missing endpoint IP `—` fallback + Space key; Audit Logs filtered empty state + `Clear`; Settings connect key -> load models -> select provider without reset -> save -> probe -> remove | Isolated Mock + Chrome CDP | Provider selection retained across credential reload; Save unlocks and succeeds | Passed after `BUG-04` & `BUG-16` fixes | `PASS` |
| QA-FE-08 | Live UI (Read-Only) | Load all 9 live UI routes on deployed VM101 over Tailscale (`/dashboard`, `/alerts`, `/incidents`, `/ai-analyst`, `/soar`, `/endpoints`, `/audit-logs`, `/settings`, `/incidents/:caseId`) | Live VM101 (`21ae8d0`, Read-Only) | HTTP 200 on all 9 routes, 0 console/page errors, 0 5xx responses, 0 non-GET requests | 9/9 live routes passed cleanly (`0` mutations, `0` errors) | `PASS` |
| QA-BE-01 | Dashboard & Alerts | `dashboard_stats` totals & severity sums including NULL severity rows; `list_stored_alerts` low filter + whitespace `?q=%20%20%20` normalization + pagination | Isolated SQLite + Mock | `low` count & filter include `NULL` severity; whitespace search treated as unfiltered | Passed after `BUG-09` & `BUG-11` fixes | `PASS` |
| QA-BE-02 | Incidents & AI | Case creation/reuse, lifecycle transitions + `closed -> closed` metadata update without overwriting `closed_at`, review guards, delete cascade, 502/503 agent errors | Isolated SQLite + Mock | Valid transitions & metadata edits succeed; upstream errors map cleanly | Passed after `BUG-10` fix | `PASS` |
| QA-BE-03 | AI Settings & Config | Provider/model catalog, encrypted/safe credential redaction in audit logs, `_csv()` default fallback when env var empty (`""`), privacy gate block on cloud probe/run | Isolated SQLite + Mock | Keys redacted; empty env falls back to safe protected CIDRs/users; cloud blocked `409` | Passed after `BUG-08` fix (`test_qa_functional.py`: 8/8; `test_cloud_privacy_gate.py`: 6/6) | `PASS` |
| QA-AG-01 | VIGIL Agents | Bearer auth enforcement, 256 KiB payload guard, Wazuh normalizer, offline deterministic workflow delegation (`prepare -> investigate`), `httpx.MockTransport` synthetic_only gate, `EvidenceValidator` | Isolated SQLite + Mock (`MockTelemetryConnector`) | Auth & size limits enforced; offline & synthetic flows grounded (`response_executed: false`) | Passed (`64/64` pytest in `agents/vigil-agents/tests`) | `PASS` |
| QA-SOAR-01 | SOAR API & Policy | Request creation, `idempotency_key` replay (including undo requests!), policy blocks (`192.168.0.0/24`, `100.64.0.0/10`, `0.0.0.0/8`, `224.0.0.0/3`, `agent 000`, domain/UPN protected users), dry-run/live `execution_mode` callback transition guard, retry eligibility | Isolated SQLite + Mock `_dispatch` | Illegal transitions return `422`/`409`; undo idempotency replays cleanly; special CIDRs refused | Passed after `BUG-01`, `BUG-03`, `BUG-06` fixes (`58/58`) | `PASS` |
| QA-N8N-01 | n8n Workflow | Token verification, bare-IP CIDR parsing (`inCidr`), IPv4 special CIDRs + IPv6 link-local `fe80::/10`/multicast `ff00::/8`/loopback refusal, Windows `.cmd` routing, bearer-token redaction, `build_workflow.py` == `vigilance-response.json` parity | Isolated Node Test | All 24 policy/node tests pass; JSON generated matches committed workflow | Passed after `BUG-02` fix (`24/24` in `policy.test.mjs`) | `PASS` |
| QA-AR-01 | Active Response | Linux `vigilance_ar.py` (`block_ip`, `isolate` apply/undo, `_ensure_chain` failure handling, `0.0.0.0/8` & `224.0.0.0/3` refusal) & Windows `vigilance_ar.ps1` (`-WhatIf` apply/undo, special IPv4 refusal) | Isolated Mock Runner & `-WhatIf` | Hook failure raises `Refused`; protected/special IPs blocked on both Linux & Windows | Passed after `BUG-01` & `BUG-07` fixes (`19/19` Linux AR + `17/17` Windows WhatIf) | `PASS` |
| QA-LIVE-01 | Live Backend & Security | Read-only `GET` across 16 VM101 `/api/v1/*` endpoints (`health`, `dashboard/stats`, `alerts`, `alerts/stored`, `ai/*`, `soar/*`, `wazuh/*`, `settings/integrations`, `audit-logs`) + external TCP probe to `:5678` | Live VM101 (`21ae8d0`, Read-Only) | All 16 endpoints HTTP 200; `overall: healthy`, `egress: disabled`, `dry_run: true`, `live: false`, `3/3` agents active; `:5678` refused | All 16 `GET` checks passed; `:5678` refused (`ConnectionRefusedError`) | `PASS` |
| QA-COMPOSE | Infra Config | `compose.remote.yaml` & `compose.yaml` validation with `.env.example` defaults | Local Compose CLI | Exits 0 without config errors | Passed (`exit 0` both) | `PASS` |
| QA-AR-LINUX-DOCKER | Real `iptables` Container Smoke | `infra/wazuh/active-response/tests/smoke-linux.sh` inside `NET_ADMIN` container | Local Docker Daemon | Execute real Linux firewall chain creation & removal | Local Docker Desktop Linux engine is offline on Windows workstation | `BLOCKED` |
| QA-LIVE-MUTATE | Live Mutations / Cloud / Live SOAR | Live NVIDIA LLM calls, mutating VM101 POST/PUT/DELETE workflows, real Wazuh AR host isolation/blocking | Live VM101 / Cloud | Out of bounds under QA safety & privacy rules | Explicitly prohibited under no-mutation, dry-run, and `cloud_egress_mode=disabled` constraints | `NOT TESTED` |

---

## 4. PASS, FAIL, BLOCKED and NOT TESTED Counts

> **Note:** Automated counts below reflect the **post-fix consolidated regression run** on `qa/full-system-qa` (`d3562f5`). Prior to fixes, `16` distinct functional bugs were reproduced and failed (or exhibited defective state); all `16` passed upon retest.

| Category | PASS | FAIL | BLOCKED | NOT TESTED | Breakdown |
|---|---:|---:|---:|---:|---|
| Automated Isolated Tests (`pytest`, `node`, `ps1`, Chrome CDP Mock) | **203** | **0** | **1** | **0** | `66` Backend + `64` VIGIL Agents + `19` Linux AR + `17` Windows AR + `24` n8n Policy + `5` Frontend Unit + `8` Chrome CDP Functional Mock Suites (`smoke-linux.sh` = `1` BLOCKED) |
| Live VM101 Read-Only Checks (`21ae8d0` over Tailscale) | **26** | **0** | **0** | **0** | `9` Chrome CDP live route loads (`0` errors / `0` mutations) + `16` read-only `GET /api/v1/*` API checks + `1` external `:5678` TCP refusal check |
| Local Config Validations | **2** | **0** | **0** | **0** | `compose.remote.yaml --env-file .env.example` + `compose.yaml --env-file .env.example` |
| Policy-Prohibited / Out-of-Scope Operations | — | — | **0** | **3 groups** | Live cloud LLM calls (`disabled`), live SOAR host execution, live VM101 mutating workflows (plus PostgreSQL-specific `FOR UPDATE` SQL tested in SQLite locally only) |
| **Consolidated Total Verified Checks** | **231** | **0** | **1** | **3 groups** | Zero open failures on `qa/full-system-qa` |

---

## 5. Confirmed Bugs and Severity Classifications

All **16** confirmed functional bugs discovered during QA were reproduced, root-caused, minimally fixed on `qa/full-system-qa`, and regression-tested:

| Bug # | Severity | Area | Summary |
|---|---|---|---|
| **BUG-01** | **High** | Security / SOAR Policy (`soar_policy.py`, `vigilance_ar.py`, `vigilance_ar.ps1`) | Special IPv4 ranges `0.0.0.0/8` (this-network), `240.0.0.0/4` (reserved), and `255.255.255.255` (broadcast) passed backend & Linux AR validation (and `0.0.0.0/8` passed Windows AR), mismatched against `n8n` which rejected `0.0.0.0/8` and `224.0.0.0/3`. |
| **BUG-02** | **High** | SOAR Workflow (`infra/n8n/build_workflow.py` & `vigilance-response.json`) | `inCidr()` computed `2 ** (32 - +undefined) = NaN` if `SOAR_PROTECTED_IPS` held a bare IP without `/prefix`, failing open; IPv6 filter only rejected `::1` and `::`, missing link-local `fe80::/10`, multicast `ff00::/8`, and expanded zero loopback forms. |
| **BUG-03** | **High** | SOAR API (`backend/app/api/soar.py`) | `POST /api/v1/soar/callback` accepted `"succeeded"` for `dry_run` requests (breaking dry-run undo eligibility and misreporting dry runs) and `"dry_run_completed"` for `live` requests; `_dispatch` failed silently without an audit record if `N8N_WEBHOOK_URL`/`TOKEN` were unset. |
| **BUG-04** | **High** | Frontend (`frontend/src/pages/Settings.tsx`) | `ModelAssignmentCard` reset `provider` and `model` back to `"offline"` when `saveCredential()` reloaded `providers`, making connecting a cloud provider key + selecting/saving a model break unless re-selected. |
| **BUG-05** | **Medium-High** | Frontend (`frontend/src/components/ui.tsx`) | `ConfirmDialog` & `Drawer` `useEffect` depended on inline callback props (`onCancel`, `onClose`, `busy`), stealing focus back to the dialog root on every parent state update (blocking continuous typing in `Soar.tsx`'s Undo Reason textarea after 1 character). |
| **BUG-06** | **Medium** | SOAR API (`backend/app/api/soar.py`) | Replaying an undo request with the same `idempotency_key` returned `409 UNDO_NOT_ALLOWED` because parent status and `_undo_child` were checked before idempotency lookup; whitespace-only `idempotency_key` strings were also accepted unstripped. |
| **BUG-07** | **Medium** | Linux AR (`infra/wazuh/active-response/linux/vigilance_ar.py`) | `_ensure_chain` used `run()` instead of `_must_run()` when inserting `INPUT`/`OUTPUT` jump rules, silently reporting success if `iptables` hook insertion failed. |
| **BUG-08** | **Medium** | Config (`backend/app/core/config.py`) | `_csv(name, default)` returned `[]` if an operator left `SOAR_PROTECTED_IPS=""` or `SOAR_PROTECTED_USERS=""` blank in `.env` outside Compose, wiping default protections. |
| **BUG-09** | **Medium** | Backend (`dashboard.py`, `routes.py`) | `Alert.severity IS NULL` rows were counted in `total_alerts` and 24h activity charts (as level 0 / low) but omitted from `dashboard_stats.low_alerts` and `?severity=low` filtering. |
| **BUG-10** | **Medium** | Backend (`investigations.py`) | Same-status metadata update on a `closed` case (`closed -> closed`, e.g., updating `assigned_to`) failed with `409 RESOLVE_BEFORE_CLOSE` and risked overwriting `closed_at`. |
| **BUG-11** | **Low-Medium** | Backend (`routes.py`) | `list_stored_alerts` did not `.strip()` `q`, turning whitespace-only searches (`?q=%20%20%20`) into empty results instead of ignoring whitespace. |
| **BUG-12** | **Medium** | Frontend (`frontend/src/pages/Alerts.tsx`) | Navigating from filtered links to plain `/alerts` left old URL filters active; `?alert=` changes overwrote local filters; 0-alert endpoints passed in URL vanished from the Endpoint dropdown; deleting the last alert on page `> 1` stranded the table on an empty page; `confirmDelete` stayed open across drawers. |
| **BUG-13** | **Medium** | Frontend (`frontend/src/pages/IncidentDetail.tsx`) | `LifecyclePanel` disabled `Save` when editing `disposition`/`resolution_summary` on an already-resolved case; `specTab` went stale across case navigation; `status.error` showed an endless `"Investigation in progress"` spinner; `ReviewPanel` note could desync across cases. |
| **BUG-14** | **Low-Medium** | Frontend (`frontend/src/pages/Overview.tsx`) | `AiBriefing` flashed `"No completed investigation yet"` during initial load or error instead of showing loading/error retry states; `Recent alerts` rows lacked keyboard Enter/Space support. |
| **BUG-15** | **Low-Medium** | Frontend (`frontend/src/pages/Soar.tsx`) | `Execution history` omitted `requests.error` rendering (displaying `"No decisions yet"` on API errors); Endpoint select showed no inline error message if `/wazuh/agents` failed. |
| **BUG-16** | **Low** | Frontend (`Endpoints.tsx`, `AuditLogs.tsx`) | `Endpoints.tsx` rendered missing `ip`/`registerIP` fields blank inside `<Mono>` and omitted Space key drawer open; `AuditLogs.tsx` lacked filtered empty-state + Clear button + offset clamp. |

---

## 6. Root Causes, Fixes and Changed Files

| Bug(s) | Changed Files | Fix Applied & Verification Test |
|---|---|---|
| BUG-01 | `backend/app/services/soar_policy.py`, `infra/wazuh/active-response/linux/vigilance_ar.py`, `infra/wazuh/active-response/windows/vigilance_ar.ps1` | Added `0.0.0.0/8` & `224.0.0.0/3` checks consistently across Python, Linux AR, and Windows PS1; verified via `test_soar_qa_edges.py`, `test_vigilance_ar.py`, `run-whatif.ps1`. |
| BUG-02 | `infra/n8n/build_workflow.py`, `infra/n8n/workflows/vigilance-response.json` | Defaulted missing CIDR prefix to `/32` with `0..32` validation, blocked `fe80::/10`, `ff00::/8`, expanded zero IPv6 loopback, and regenerated workflow JSON; verified via `infra/n8n/tests/policy.test.mjs`. |
| BUG-03 & BUG-06 | `backend/app/api/soar.py` | Enforced mode-specific callback status transitions (`422 INVALID_CALLBACK_STATUS`), added `response.dispatch` failure audit when unconfigured, extracted `_idempotency_key` + checked replay before parent/undo guards, and stripped `idempotency_key`; verified via `backend/tests/test_soar_qa_edges.py`. |
| BUG-07 | `infra/wazuh/active-response/linux/vigilance_ar.py` | Replaced `run(...)` with `_must_run(run, ..., "block_ip hook")` inside `_ensure_chain`; verified via `infra/wazuh/active-response/tests/test_vigilance_ar.py`. |
| BUG-08 | `backend/app/core/config.py` | Updated `_csv()` to fall back to `default` when `(os.getenv(name) or "").strip()` is empty; verified via `backend/tests/test_qa_functional.py`. |
| BUG-09, BUG-10, BUG-11 | `backend/app/api/dashboard.py`, `backend/app/api/routes.py`, `backend/app/api/investigations.py` | Included `Alert.severity.is_(None)` in `low` aggregations/filters, stripped `q` in `list_stored_alerts`, allowed `closed -> closed` metadata updates without clobbering `closed_at`; verified via `backend/tests/test_qa_functional.py`. |
| BUG-04, BUG-05, BUG-12 to BUG-16 | `frontend/src/components/ui.tsx`, `frontend/src/pages/{Settings,Alerts,IncidentDetail,Overview,Soar,Endpoints,AuditLogs}.tsx` | Ref-stabilized `Drawer`/`ConfirmDialog` effects, preserved user provider selection in `Settings`, fixed URL/pagination/drawer resets in `Alerts`, fixed resolved edits/`specTab`/error states in `IncidentDetail`, added briefing/error/keyboard states in `Overview`/`Soar`/`Endpoints`/`AuditLogs`; verified via `frontend/tests/qa-browser-suite.mjs`. |

---

## 7. Retest and Regression Results

All commands below ran cleanly **after the final merge (`d3562f5`) on `qa/full-system-qa`**:

- **Backend (`agents/vigil-agents/.venv/Scripts/python.exe -m pytest backend/tests`):** **`66 passed` in `4.49 s`** (`test_qa_functional.py` 8, `test_soar_api.py` 20, `test_soar_policy.py` 15, `test_soar_qa_edges.py` 23).
- **VIGIL Agents (`pytest agents/vigil-agents/tests`):** **`64 passed` in `6.34 s`** (including `integration/test_qa_functional.py` 6, `security/test_cloud_privacy_gate.py` 6).
- **Linux Active Response (`pytest infra/wazuh/active-response/tests/test_vigilance_ar.py`):** **`19 passed` in `0.68 s`**.
- **Windows Active Response (`powershell -NoProfile -File infra/wazuh/active-response/windows/tests/run-whatif.ps1`):** **`17 passed` (`WHATIF OK`)**.
- **n8n Policy & Workflow Parity (`node infra/n8n/tests/policy.test.mjs`):** **`24 passed` (`N8N POLICY OK (24)`)**.
- **Frontend Build & Unit Tests (`npm --prefix frontend run build` + `node --test frontend/tests/presentation.test.mjs`):** **`42` modules built (`416 ms`), `5/5` unit tests passed**.
- **Frontend Headless Chrome CDP Suite (`node frontend/tests/qa-browser-suite.mjs` against mock API + live read-only VM101):** **`17 passed, 0 failed` (`8` mock functional suites + `9` live read-only route checks, `0` console/page errors)**.
- **Compose Config (`docker compose -f compose.remote.yaml --env-file .env.example config --quiet` & `compose.yaml`):** Both exited `0`.
- **Live VM101 Read-Only Verification (`21ae8d0`):** `16/16` `GET /api/v1/*` endpoints returned `200`, `overall: healthy`, `cloud_egress_mode: disabled`, `dry_run: true`, `live: false`, `3/3` Wazuh agents `active`, and external `:5678` refused (`ConnectionRefusedError`).

---

## 8. Remaining Limitations and Untested Functionality

1. **Deployment Lag Until Approved:** Live VM101 remains at `21ae8d0`; the `16` QA fixes above sit on local branch `qa/full-system-qa` (`d3562f5`) awaiting operator approval to deploy.
2. **Blocked Local Container Smoke Test:** `infra/wazuh/active-response/tests/smoke-linux.sh` (live `iptables` execution in a `NET_ADMIN` container) is `BLOCKED` locally because the Docker Desktop Linux engine is offline on this Windows workstation.
3. **Unexercised Production Paths (By Safety Policy & Test Harness Scope):** Live NVIDIA cloud LLM execution, live VM101 database mutations, live SOAR endpoint enforcement, and live PostgreSQL concurrency paths (`pg_insert ... RETURNING`, `FOR UPDATE SKIP LOCKED`) remain outside automated testing here (isolated backend/agent suites use SQLite in-memory).
4. **Known Operational/Environmental Boundaries:** The app runs without per-user login/RBAC (`local-analyst`), uses HTTP over the Tailscale interface without TLS, uses `verify_tls: false` for Wazuh Manager/Indexer API clients due to self-signed certificates, and requires `PYTHONPATH` or `agents/vigil-agents/.venv` to invoke `pytest` because `backend/.venv` does not bundle `pytest`.

---

## 9. Optional Cosmetic Improvements (Unimplemented — For Frontend Developer)

- Surface `cloud_egress_mode` badge from `/api/v1/health` (`vigil_agents.detail.cloud_egress_mode`) in `Settings -> Integrations` and the `HealthIndicator` popover.
- Add an explicit close (`X`) button inside the mobile slide-over sidebar drawer and Escape key support for `mobileOpen` in `Layout.tsx`.
- Add a dedicated empty-row fallback inside `ActivityChart`'s table mode when all 24 returned hourly buckets sum to `0`.

---

## 10. Final Functional Release-Readiness Recommendation

**RECOMMENDED READY FOR CONTROLLED QA PATCH DEPLOYMENT (`qa/full-system-qa` @ `d3562f5`).**  
All core functional, API, SOAR safety-policy, privacy-gate, and browser interaction workflows are verified green (`231` consolidated PASS checks, `0` FAIL) without changing architecture, visual design, database schemas, or safety defaults. After deploying `d3562f5`, the frontend developer can focus cleanly on cosmetic visual polish without risking broken forms, modal focus bugs, filter state loss, or policy drift.

---

## 11. Consolidated Deployment Approval Request

To bring VM101 up to verified revision `d3562f5` (`qa/full-system-qa`):

- **Revision to Deploy:** Fast-forward/merge `qa/full-system-qa` (`d3562f5`) into `feat/fyp-stabilization` (keeping `main` / `origin/main` untouched unless requested) and sync to VM101 `/home/docker/vigilance`.
- **Containers to Rebuild / Update:** `backend`, `frontend`, `soar-testbed` (`--build --no-deps`), and re-import updated `infra/n8n/workflows/vigilance-response.json` into `n8n` (preserving `postgres-data`, `agents-cache`, `n8n-data`, `soar-testbed-ossec`, and all historical cases/alerts/SOAR logs). (`agents-api` / `agents-worker` runtime Python code did not change—only an integration test was added.)
- **Preserved Safety Controls:** Keep `VIGIL_CLOUD_EGRESS_MODE=disabled`, `N8N_DRY_RUN=true`, `SOAR_LIVE_ENABLED=false`, `FRONTEND_BIND_IP=<TAILSCALE_IP>`, `N8N_BIND_IP=127.0.0.1`, and `offline / deterministic-readonly-v1` agents.
- **Pre-Deploy & Rollback:** Run fresh `pg_dump -Fc` (`vigilance` & `n8n`) + `pg_restore --list` + `0600` `.env` backup before rebuild; roll back to `21ae8d0` (or `32beb11`) if any health or access-restriction check fails.

**Awaiting explicit operator approval before modifying or deploying to live VM101.**
