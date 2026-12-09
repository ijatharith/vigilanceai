# Vigilance AI — Stabilization, Simplification & FYP Scope Freeze Handoff

**Date:** `2026-12-09` (`+08:00`)  
**Branch:** `feat/fyp-stabilization` (branched cleanly from `origin/main` `a5aa90b`, leaving local `main` untouched at `1570d19`)  
**Workspace Status:** Reviewable working-tree diff on `feat/fyp-stabilization` (uncommitted and unpushed; live VM101 untouched at `32beb11`)

---

## 1. Executive Summary (Plain Language for FYP Students)

Your Vigilance AI prototype already had the hard engineering parts working end-to-end: Wazuh telemetry collection, four read-only AI agents, VirusTotal hash checking, human case review, and an approval-gated n8n + Wazuh Active Response workflow tested safely on a disposable container (`soar-testbed`).

This stabilization pass focused purely on **clarity, correctness, honesty, and safety** ahead of your FYP documentation and viva defense — without adding new features, AI agents, or infrastructure complexity:

1. **Easier-to-read Alerts page (`Task A`):** Instead of forcing a reader to decode raw Wazuh rule strings and JSON up front, known authentication and file/registry events now display plain-English titles (for example, `Failed Login Attempt`, `Successful Login`, `File Modified`, `Suspicious File Indicator`), an optional `Authentication` / `File Activity` / `Other Alerts` category filter with an explicit loaded-page scope note, `"Not available"` for missing fields, and a collapsible **Technical Details** section holding the original Wazuh rule metadata and raw JSON unchanged.
2. **Clearer Investigation Reports (`Task B`):** Case reports on the Incident Detail page now lead with four plain sections — **What happened?**, **Why does it matter?**, **Evidence & next steps**, and a prominent **Uncertainty & limitations** panel — while keeping detailed timelines and specialist tool logs under collapsible Technical Details and maintaining strict separation between AI opinions and human decisions.
3. **Targeted Safety & Truthfulness Fixes (`Task C`):**
   - Fixed Linux endpoint isolation (`vigilance_ar.py`) so failed `iptables`/`ip6tables` commands raise an error instead of logging `result: "ok"`, while keeping idempotent undo when no isolation chain exists.
   - Added full policy and mode revalidation inside backend `retry_dispatch` (`POST /api/v1/soar/requests/{id}/dispatch`), matching approval-time checks.
   - Disabled the SOAR Undo confirmation button when the reason has fewer than 10 non-whitespace characters and added visible inline validation text.
   - Updated SOAR live execution labels from `"Delivered to agent"` to `"Accepted by Wazuh — endpoint execution not verified"` (including for undo requests) so the dashboard never claims an endpoint change or restoration succeeded merely because Wazuh queued the command.
4. **Honest Security Boundary & Deployment Review (`Task D`):** Verified read-only listener bindings and Wazuh certificates on the lab VM without changing live configs, documented why TLS verification and browser authentication remain open lab-only limitations requiring explicit operator approval, and labeled legacy `docker-compose.yml` clearly in `README.md`.

**No live server changes, container restarts, firewall mutations, database edits, or live endpoint actions were performed.**

---

## 2. Revision Reconciliation & Differences Since Master Handoff

| Environment | Snapshot at Master Handoff (Dec 9) | Verified State at Stabilization Audit (Dec 9) | Notes |
|---|---|---|---|
| Local `main` | `1570d19` | `1570d19` (untouched) | Preserved cleanly; pre-existing untracked `ANTIGRAVITY_PROJECT_HANDOFF.md` and `docs/audit/` untouched. |
| Cached `origin/main` | `a5aa90b` | `a5aa90b` (baseline for `feat/fyp-stabilization`) | Includes SOAR live response (`5ec546e`) and deploy helpers (`8acd34b`, `32beb11`, `a5aa90b`). |
| Stabilization branch (`HEAD`) | N/A | `feat/fyp-stabilization` (`a5aa90b` + reviewable working diff) | Ready for review, local commit, and later approved deployment. |
| Live VM101 (`/home/docker/vigilance`) | `32beb11` | `32beb11` (unchanged, read-only verified) | 8/8 containers running; 441 stored alerts observed via read-only API query. |

**New Read-Only Observations Beyond the Dec 9 Master Handoff:**
- **Sanitized Alert Shapes (`GET /api/v1/alerts/stored`):** Sampled top rules across 441 stored alerts confirmed rule IDs `60122` (`authentication_failed`), `52002` (`apparmor` / `Apparmor DENIED`), `750`/`751`/`752`/`594`/`597`/`598` (`syscheck_registry`), `5501`/`5715` (`authentication_success`), `67022`/`67023`/`67024`/`67028` (`windows`, `WEF`), and `60110`/`60137` (`windows_security`), guiding conservative rule ID + group matching in `alertsPresentation.ts`.
- **Listener Bindings (`D1`):** Read-only `ss -tlnp` on VM101 confirmed PostgreSQL (`:5432`), Backend (`:8000`), and `agents-api` (`:8100`) bind strictly to `127.0.0.1`, whereas Nginx (`:8080`), n8n (`:5678`), and SSH (`:22`) bind to `0.0.0.0`. `ufw` status could not be read without `sudo`.
- **Wazuh TLS Certificate (`D2`):** Read-only `openssl s_client` against the Wazuh Manager API (`:55000`) observed `subject=/issuer=C=US, ST=California, L=San Francisco, O=Wazuh, CN=wazuh.com` with `SAN=DNS:localhost`, while `.deploy/wazuh-root-ca.pem` exists on VM101. Because `WAZUH_API_URL` connects by private LAN IP rather than `localhost`, strict hostname verification fails unless certs are re-issued with matching SANs or routed over a matching hostname.

---

## 3. Task-by-Task Status & Acceptance Ledger

| Task | Status | Exact Files & Symbols | Rationale & Acceptance Summary |
|---|---|---|---|
| **A1** Readable Alerts presentation | **Implemented** | `backend/app/api/routes.py` (`_extract_username`, `_serialize`), `frontend/src/lib/types.ts` (`StoredAlert.username`), `frontend/src/lib/alertsPresentation.ts` (`presentAlert`, `extractAlertUsername`), `frontend/src/pages/Alerts.tsx` | Maps trusted Wazuh rule IDs/groups to neutral titles and plain-English descriptions; renders missing fields explicitly as `"Not available"`; zero LLM calls or DB changes. |
| **A2** Presentation category filter | **Implemented** | `frontend/src/lib/alertsPresentation.ts` (`ALERT_CATEGORIES`, `classifyAlertCategory`), `frontend/src/pages/Alerts.tsx` | Adds `All Alerts` (default), `Authentication`, `File Activity`, `Other Alerts` with loaded counts and explicit scope notice (`Category filter narrows the N alerts loaded on this page`). |
| **A3** Progressive disclosure & safety | **Implemented** | `frontend/src/pages/Alerts.tsx` (`StoredAlertDrawer`, `LiveAlertDrawer`) | Moves original rule ID, original description, groups, MITRE, index, and untrusted JSON into collapsible `<details>` Technical Details; supports `Enter`/`Space` row keys; keeps original `alert_id` / raw `LiveAlert` for investigation. |
| **A4** Alerts regression tests | **Implemented** | `frontend/tests/presentation.test.mjs` | Node built-in unit tests verify auth/file/unmapped/overlap/missing-field fixtures and untrusted log safety. |
| **B** Simplified investigation report | **Implemented** | `frontend/src/lib/reportPresentation.ts` (`buildReportSummary`), `frontend/src/pages/IncidentDetail.tsx` | Organizes view into `What happened?`, `Why does it matter?`, `Evidence & next steps`, and prominent `Uncertainty & limitations`; moves timeline & specialist tool loops into `<details>` Technical Details without losing links, review, lifecycle, export, or SOAR links. |
| **C1** `SEC-03` Linux `isolate()` error checks | **Implemented** | `infra/wazuh/active-response/linux/vigilance_ar.py` (`_must_run`, `isolate`), `infra/wazuh/active-response/tests/test_vigilance_ar.py` | Propagates `iptables`/`ip6tables` errors on apply/undo; checks built-in `INPUT` chain first so missing `VIGILANCE_ISOLATE` during idempotent undo stays distinct from permission/command errors. 4 new mocked tests pass (`16/16`). |
| **C2** `SEC-04` `retry_dispatch()` policy parity | **Implemented** | `backend/app/api/soar.py` (`_undo_child`, `_validate_for_dispatch`, `decide_request`, `retry_dispatch`), `backend/tests/test_soar_api.py` | Extracts `_validate_for_dispatch()` checking mode parity, target/agent policy, and parent undo eligibility before both `approve` and `retry_dispatch`. 5 new mocked dispatch tests pass (`34/34`). |
| **C3** `SEC-09` Undo modal validation feedback | **Implemented** | `frontend/src/lib/format.ts` (`validateUndoReason`), `frontend/src/components/ui.tsx` (`ConfirmDialog.confirmDisabled`), `frontend/src/pages/Soar.tsx`, `frontend/tests/presentation.test.mjs` | Disables confirm button until trimmed reason reaches 10 chars and renders live inline `role="alert"` guidance. |
| **C4** Accurate SOAR outcome labels | **Implemented** | `frontend/src/lib/format.ts` (`responseStatusLabel`), `frontend/src/pages/Soar.tsx`, `writeup/SOAR_LIVE_RESPONSE.md` | Replaces `"Delivered to agent"` with `"Accepted by Wazuh — endpoint execution not verified"` (and `"Dry run completed"` / `"Recorded"`), preserving persisted DB status enums untouched. |
| **D1** Lab access boundary review | **Reviewed & Deferred** | Read-only VM101 (`ss`, Tailscale status) & `compose.remote.yaml` | Confirmed `:8080` and `:5678` bind `0.0.0.0` without Vigilance app auth. Proposes Tailscale-IP/loopback port binding and gateway auth; deferred pending operator approval (**release blocker for non-lab exposure**). |
| **D2** TLS verification review | **Reviewed & Deferred** | Read-only `openssl` on Wazuh `:55000` & VM101 `.deploy/wazuh-root-ca.pem` | Identified cert `CN=wazuh.com`/`SAN=DNS:localhost` mismatch with `<VM100_LAN_IP>`; deferred certificate regeneration/hostname change pending explicit approval. |
| **D3** Legacy Compose labeling | **Implemented** | `README.md` (`Repository layout`) | Clearly documents `compose.remote.yaml` (VM101 active), `compose.yaml` (local all-in-one), and `docker-compose.yml` (legacy reference only); left file untouched. |

*(Note: Frontend `frontend/tsconfig.tsbuildinfo` also updated automatically during `tsc -b && vite build`.)*

---

## 4. Presentation Design: Alerts & Reports

### 4.1 Alert Classification Rules, Overlap Precedence & Fallback (`frontend/src/lib/alertsPresentation.ts`)
- **Strict Precedence:** `Authentication` (checked first) → `File Activity` (checked second) → `Other Alerts` (default). For example, if a rule carries both an authentication group and a syscheck group, it classifies deterministically under `Authentication`.
- **Trusted Fields Only:** Classification inspects **only** `rule_id` and `rule_groups` populated by Wazuh/PostgreSQL — **never** arbitrary log message text inside `full_log` or untrusted descriptions.
- **Unmapped Fallback:** Any event outside trusted auth/file rules (such as AppArmor `52002` or routine Windows service noise `60642`) falls cleanly into `Other Alerts`, renders its original description (trimmed, escaped as plain React text), and points to **Technical Details**.
- **Original Data Preservation:** Switching category filters never modifies backend records or AI payloads; clicking **Investigate with AI** still submits the exact stored `alert_id` or raw `LiveAlert` JSON.

### 4.2 Sanitized Before / After Examples

| Alert Example | Before Stabilization | After Stabilization (`presentAlert`) |
|---|---|---|
| **Windows Failed Logon (`60122`, groups `windows, windows_security, authentication_failed`)** | Row showed raw string `Logon Failure - Unknown user or bad password`; missing username not surfaced in table; raw JSON shown directly inside drawer. | Title: **`Failed Login Attempt`** (`Authentication` badge). Summary notes a single failure may reflect mistyped credentials or probing. Shows `Source IP / User` (or `Not available`). Raw JSON & original rule fields inside collapsible **Technical Details**. |
| **Linux FIM Change (`550`, groups `ossec, syscheck, syscheck_entry_modified`)** | Row showed `Integrity checksum changed.`; no context distinguishing expected updates from compromise. | Title: **`File Modified`** (`File Activity` badge). Summary explicitly notes file modification alone is not evidence of compromise. |
| **AppArmor Denial (`52002`, groups `local, syslog, apparmor`, no `srcip`/`user`)** | Raw string `Apparmor DENIED` shown alongside blank dashes `—`. | Category: **`Other Alerts`** (`mapped: false`). Retains original description safely as text; explains no simplified mapping applies; renders missing `Source IP` and `Username` as **`Not available`**. |

### 4.3 Essential Terminology for FYP Defense: Alert vs. Incident / Case vs. Confirmed Compromise
- **Alert:** A single raw telemetry record emitted by a Wazuh rule (e.g., failed SSH login or file checksum change). Alerts frequently contain false positives and benign admin noise.
- **Incident / Case (`case-...`):** A Vigilance investigation unit linking an alert, bounded AI-retrieved evidence (`EvidenceRecord`s), observed facts, unverified hypotheses, and human workflow state (`new` → `triage` → `investigating` → `awaiting_review` → `resolved` → `closed`).
- **Confirmed Compromise:** A **human analyst disposition** (e.g., `true_positive` on case resolution) supported by verified log evidence. Neither a single Wazuh alert, a VirusTotal hit, an `AI: Suspicious` tag, nor an `Accepted by Wazuh` SOAR callback counts as confirmed compromise or completed remediation on its own.

---

## 5. Correctness Fixes & Isolated Regression Test Results

### 5.1 What Changed & Why (Specifically SOAR Dispatch vs. Verification)
- **Why `"Delivered to agent"` was misleading (`C4`):** n8n returns `succeeded` when Wazuh Manager API `PUT /active-response` returns `total_affected_items > 0` and `failed_items == []`. That proves **Wazuh accepted the message for dispatch** (`execd`), NOT that the endpoint script executed cleanly (e.g., an endpoint could refuse a rule with exit code `3`, lack `iptables`, or drop connectivity). Therefore `responseStatusLabel()` now renders **`Accepted by Wazuh — endpoint execution not verified`** for all non-`document_finding` live `succeeded` rows (including `unblock_ip`, `release_endpoint`, and `enable_user`), reserving **`Verified on endpoint`** only if `result.endpoint_verified === true` is ever explicitly supplied.
- **Backend Retry Gap (`C2`):** `retry_dispatch` previously skipped the `POLICY_CHANGED` guard used in `decide_request`. Shared `_validate_for_dispatch()` now fails closed (`409 POLICY_CHANGED`, zero webhook calls) if live/dry-run mode, allowlisted agents, protected targets, or parent-undo status changed while waiting for retry.
- **Linux Isolate Error Swallowing (`C1`):** `isolate()` previously ignored all `iptables`/`ip6tables` return codes. Now `_must_run()` enforces non-zero failure propagation while running `[tool, "-S", "INPUT"]` first on undo so an absent `VIGILANCE_ISOLATE` chain remains a safe idempotent no-op rather than masking a permission failure.

### 5.2 Isolated Test Ledger (Baseline vs. Post-Change)

All checks ran locally against **in-memory SQLite, mocked HTTP/command runners, fixtures, or non-mutating `-WhatIf`** (`PYTHONPATH` included `backend/.venv/Lib/site-packages` when running `backend/tests` via `agents/vigil-agents/.venv/Scripts/python.exe` because `backend/.venv` omits `pytest`).

| Suite & Exact Command | Baseline (`a5aa90b`) | Post-Change (`feat/fyp-stabilization`) | Scope / Exclusions |
|---|---|---|---|
| **Frontend Presentation & SOAR Formatting Tests**<br>`node --test frontend/tests/presentation.test.mjs` | *Not present at baseline* | **5 passed, 0 failed** (`233.8 ms`) | Covers `alertsPresentation.ts`, `reportPresentation.ts`, `validateUndoReason`, `responseStatusLabel`. |
| **Frontend Typecheck & Production Build**<br>`npm --prefix frontend run build` (`tsc -b && vite build`) | **Passed** (`40 modules`, `553 ms`) | **Passed** (`42 modules`, `447 ms`) | Static bundle + strict TypeScript compile; no browser E2E runner executed after edits. |
| **Backend SOAR Policy & API Tests**<br>`backend/tests` (`test_soar_api.py`, `test_soar_policy.py`) | **29 passed** (`3.26 s`) | **34 passed** (`3.10 s`) | Isolated in-memory SQLite + mocked `_dispatch`; includes +5 new `retry_dispatch` policy parity tests. |
| **Linux Active Response Unit Tests**<br>`pytest infra/wazuh/active-response/tests/test_vigilance_ar.py` | **12 passed** (`0.64 s`) | **16 passed** (`0.68 s`) | Mocked `Runner`; includes +4 `isolate()` failure/idempotency tests. |
| **n8n Policy JavaScript Tests**<br>`node infra/n8n/tests/policy.test.mjs` | **18 passed** (`N8N POLICY OK (18)`) | **18 passed** (`N8N POLICY OK (18)`) | Executes exact JS code nodes extracted from `vigilance-response.json`. |
| **Windows Active Response `-WhatIf` Harness**<br>`powershell -NoProfile -File infra/wazuh/active-response/windows/tests/run-whatif.ps1` | **13 passed** (`WHATIF OK`) | **13 passed** (`WHATIF OK`) | Non-mutating `-WhatIf` command preview into temp folder only. |
| **Multi-Agent Core & Security Tests**<br>`pytest agents/vigil-agents/tests` | **52 passed** (`5.98 s`) | **52 passed** (`5.65 s`) | In-memory SQLite + offline/mock transports. |
| **Linux Real `iptables` Container Smoke Test**<br>`infra/wazuh/active-response/tests/smoke-linux.sh` | **SKIPPED** | **SKIPPED** | Requires Linux Docker host with `--cap-add NET_ADMIN`; not executed to avoid live host/container mutation. |

---

## 6. Security Boundary Observations & Operator Decisions Required (`D1` / `D2`)

1. **`D1` — Lab Access Boundary (`OPEN RELEASE BLOCKER FOR ANY NON-LAB / EXPOSED USE`):**
   - **Verified:** Backend (`:8000`), `agents-api` (`:8100`), and Postgres (`:5432`) bind to `127.0.0.1` only. However, Nginx (`:8080`) and n8n (`:5678`) bind `0.0.0.0` in `compose.remote.yaml`, and Vigilance itself has **zero user login** (`auth.enabled: false`; every request acts as `"local-analyst"`).
   - **Unknown without `sudo` / Tailscale admin console:** Host `ufw` state and full Tailscale ACL rules between team members' nodes.
   - **Why Tailscale alone is insufficient:** Any device on the same lab LAN (`0.0.0.0:8080`, `0.0.0.0:5678`) or shared tailnet can open `:8080` or `:5678` without individual credentials, approve/delete SOAR requests, or replace LLM keys.
   - **Recommended minimal fix (requires approval before editing live infrastructure):** Bind `:8080` and `:5678` in `compose.remote.yaml` specifically to VM101's Tailscale/loopback address (or `:5678` to `127.0.0.1` since n8n webhooks ride the internal `vigilance` Docker network), add HTTP Basic Auth / reverse-proxy auth on `:8080`, and keep `N8N_DRY_RUN=true` outside controlled viva demos.

2. **`D2` — Wazuh TLS Verification (`LAB LIMITATION — DEFERRED PENDING APPROVAL`):**
   - **Verified:** `.deploy/wazuh-root-ca.pem` exists on VM101, and `WAZUH_VERIFY_SSL` / `WAZUH_INDEXER_VERIFY_SSL` are currently `"false"` in `compose.remote.yaml` (and `allowUnauthorizedCerts: true` in `build_workflow.py`). Manager cert carries `CN=wazuh.com, SAN=DNS:localhost`, which **does not match** `<VM100_LAN_IP>`.
   - **Why SSH tunnel / Tailscale is not TLS verification:** Encrypting the hop does not validate server certificate identity at the HTTP client layer.
   - **Recommended minimal path (requires approval):** Re-issue/configure Wazuh Manager/Indexer certificates with matching SANs for VM100 (or connect via matching SAN hostname with `/etc/hosts` override + mounted `wazuh-root-ca.pem`), set `SSL_CERT_FILE` / `WAZUH_VERIFY_SSL=true`, test `/api/v1/health`, and keep `"false"` config backed up for instant rollback.

---

## 7. FYP Documentation Impact & Proposed Evaluation Scope

- **What Changed & Why:** Presentation and safety polish only — Alerts now read cleanly for analysts/examiners; Incident reports lead with summary + prominent uncertainty before tool details; Linux `isolate()` propagates firewall errors; backend `retry_dispatch` matches approval guardrails; SOAR status labels distinguish Wazuh acceptance from endpoint verification.
- **What Stayed Unchanged:** All 4 AI agents (`Orchestrator`, `Triage`, `Malware`, `Hunter`), `EvidenceValidator`, VirusTotal hash policy, PostgreSQL schema (no migrations), Wazuh detection rules, n8n workflow structure, and endpoint Active Response command payloads.
- **Proposed Evaluation Scope (3 Controlled Scenarios — Provisional Pending Supervisor Confirmation):**
  1. **Scenario 1 — Suspicious Authentication Activity:** Failed SSH / Windows logon fixtures (`60122` / `5712`) → AI triage correlation → dry-run or authorized testbed approval/undo flow.
  2. **Scenario 2 — Suspicious File Activity:** Harmless sample file metadata / hash reputation fixture (`550` / `virustotal`) → Malware agent static + VT reputation review → forensic collection recommendation.
  3. **Scenario 3 — Benign Activity & Policy Negative Control:** Normal/inconclusive event (`5501` / `52002`) → no endpoint action (`document_finding` or close), plus negative tests proving protected LAN/Tailscale IPs and admin accounts are rejected.
  - *(Other attack classes such as DDoS, SQLi, XSS, and phishing remain outside the proposed evaluation scope, not modified in Wazuh ingestion.)*
- **Viva Key Takeaways for Students:** Always explain clearly that an alert is telemetry, an AI report is a cited draft (structural validation ≠ semantic guarantee), and `"Accepted by Wazuh"` means queued for delivery rather than proven OS completion unless confirmed in `active-responses.log`.

---

## 8. Minimal Safe Deployment & Rollback Plan (NOT EXECUTED — Approval Required)

**Explicit Approval Needed Before Running:**
1. Approval to sync `feat/fyp-stabilization` (and commit `a5aa90b`) onto VM101 `/home/docker/vigilance`.
2. Explicit confirmation of desired SOAR mode after deploy (`dryrun` vs `live` on `002` only).
3. Separate explicit approval if you also want `D1` port bindings or `D2` TLS config changed later.

**Safe Deployment Procedure (VM101, Zero Database Schema Changes):**
1. **Verified Non-Empty Backups First:**
   - Run `pg_dump` for `vigilance` and `n8n` databases into `/home/docker/vigilance-backups/`, plus copy `.env` (`chmod 600 root:root`).
   - Verify every backup file is non-empty (`test -s <file>`) and readable (`pg_restore --list` or `head`) before touching containers. **Never** run `docker compose down -v`.
2. **Pull / Checkout Reviewed Commit on VM101:**
   - `git status -s` (confirm only expected files), fetch, and checkout reviewed commit on VM101 `/home/docker/vigilance`.
3. **Rebuild Only Changed Vigilance Containers (Keep Postgres, Tunnel, Agents, Testbed Running):**
   - Run `docker compose -f compose.remote.yaml config --quiet`
   - Run `docker compose -f compose.remote.yaml up -d --build --no-deps backend frontend`
   - *(Note: `vigilance_ar.py` only changed for Linux `isolate()`, which affects `soar-testbed` image only if rebuilt; if deploying C1 to testbed, run `--profile soar-testbed up -d --build --no-deps soar-testbed` and keep `--no-deps` so `002` preserves its client key or re-verifies enrollment.)*
4. **Non-Mutating Verification:**
   - Poll `http://127.0.0.1:8080/api/v1/health` until `overall == "healthy"` across all 5 services.
   - Verify `/alerts` category pills, `Technical Details` drawer toggle, `/incidents/<existing_case>` 4-section layout, and `/soar` updated outcome labels + undo `<10` char button disable in browser (read-only).
   - Check `/api/v1/soar/policy` confirms expected mode and `allowed_agents` (`["002"]` or empty).
5. **Rollback Plan (Back to Known-Good `32beb11` / `a5aa90b`):**
   - Check out previous commit `32beb11` on VM101 and run `docker compose -f compose.remote.yaml up -d --build --no-deps backend frontend` (and restore `.env` backup only if `.env` changed). Since zero DB migrations were introduced, rollback is immediate and lossless.

---

## 9. Proposed Local Git Commits (For Review Before Committing)

If you want clean commits on `feat/fyp-stabilization` after inspecting `git diff`:
1. `Simplify Alerts page with conservative categories and technical details` (`backend/app/api/routes.py`, `frontend/src/lib/types.ts`, `frontend/src/lib/alertsPresentation.ts`, `frontend/src/pages/Alerts.tsx`)
2. `Simplify investigation report layout with prominent limitations` (`frontend/src/lib/reportPresentation.ts`, `frontend/src/pages/IncidentDetail.tsx`)
3. `Fix Linux isolate error checking, backend retry policy check, and SOAR UI clarity` (`infra/wazuh/active-response/linux/vigilance_ar.py`, `infra/wazuh/active-response/tests/test_vigilance_ar.py`, `backend/app/api/soar.py`, `backend/tests/test_soar_api.py`, `frontend/src/components/ui.tsx`, `frontend/src/lib/format.ts`, `frontend/src/pages/Soar.tsx`, `writeup/SOAR_LIVE_RESPONSE.md`)
4. `Document active vs legacy Compose files and add frontend presentation tests` (`README.md`, `frontend/tests/presentation.test.mjs`)

---

## 10. Non-Mutation & Blockers Confirmation

- **Confirmed:** Zero live server deployments, container restarts, firewall mutations, Tailscale/UFW changes, credential dumps, secret disclosures, historical data deletions, or live endpoint containment runs occurred during this task.
- **Remaining Blockers / Open Items:**
  - Deployment to VM101 awaits your review and explicit approval.
  - Linux real `iptables` smoke test (`smoke-linux.sh`) remains skipped locally (requires Linux `--cap-add NET_ADMIN` Docker container).
  - `D1` (port/auth hardening) and `D2` (Wazuh CA certificate hostname SAN alignment) require explicit architectural approval before modifying live configs.
