# SOAR Live Response Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Approved Vigilance response requests run real, reversible Wazuh Active Response actions through n8n, behind a three-level live switch, with dry-run as the default.

**Architecture:** The backend stays the policy and approval owner. It validates targets against protected lists and an agent allowlist, stamps each request `dry_run` or `live`, and sends approved requests to the n8n webhook. n8n re-checks policy. In live mode it authenticates to the Wazuh Manager API with a least-privilege user and runs a `!vigilance-*` script on the agent with `op` set to `apply` or `undo`, then calls back. The scripts on the endpoints re-validate their input and act.

**Tech Stack:** FastAPI + SQLAlchemy 2 (backend), pytest, n8n 2.46.7 workflow JSON, Wazuh 4.14 Active Response API, Python 3 (Linux scripts), PowerShell 5.1 + `.cmd` wrappers (Windows scripts), React 19 + TypeScript + Tailwind (frontend), Docker Compose.

**Spec:** `docs/superpowers/specs/2026-12-06-soar-live-response-design.md`

## Global Constraints

- Dry-run is the default everywhere. Live only when backend `N8N_DRY_RUN=false` AND n8n `SOAR_LIVE_ENABLED=true` AND the action is in `SOAR_LIVE_ACTIONS`.
- Protected IP defaults: `192.168.0.0/24,100.64.0.0/10`, plus loopback, link-local, multicast and unspecified addresses (always).
- Protected user defaults: `root,izzat,majdi,administrator,wazuh,ossec,docker`, compared case-insensitively.
- Agent `000` is never a live target.
- Action → script and op: `block_ip`/`unblock_ip` → `vigilance-block-ip` apply/undo; `isolate_endpoint`/`release_endpoint` → `vigilance-isolate` apply/undo; `disable_user`/`enable_user` → `vigilance-user` apply/undo; `collect_forensics` → `vigilance-forensics` apply; `document_finding` → no endpoint call.
- Windows agents get the script name with `.cmd` appended.
- UI wording: `dry_run_completed` → "Simulated"; `succeeded` for endpoint actions → "Delivered to agent"; `succeeded` for `document_finding` → "Recorded"; `failed` → "Failed: <reason>".
- No secrets in Git, workflow JSON, logs or chat. Wazuh SOAR credentials live only as the n8n credential `vigilance-soar-wazuh`.
- Never `docker compose down -v`. Rebuild only the changed services.
- **Commits:** the working tree has unrelated staged changes and Izzat has not asked for commits. Skip the commit steps and leave committing to Izzat.

## Review Focus

1. Undo of an undo, or a second undo of the same parent: expect `409 UNDO_NOT_ALLOWED` (Task 2 test `test_second_undo_refused`).
2. The allowlist changes between request and approval (agent removed, or live switched off): approval must refuse with `409 POLICY_CHANGED`, not dispatch (Task 2 test `test_approval_rechecks_policy`).
3. An IPv6 or IPv4-mapped address inside a protected range (`::ffff:192.168.0.12`): expect refusal (Task 1 test `test_ipv4_mapped_protected`).
4. Username case and domain forms (`ADMINISTRATOR`, `LAB\izzat`, `izzat@lab`): expect refusal (Task 1 test `test_user_forms_protected`).
5. n8n receives `execution_mode: live` while its own live flag is off: it must call back `failed` with reason `live mode disabled in n8n` and make no Wazuh call (Task 5, dry-run verification step 5).

---

### Task 1: Backend policy module and settings

**Files:**
- Modify: `backend/app/core/config.py` (inside `Settings`, after `N8N_DRY_RUN`)
- Create: `backend/app/services/soar_policy.py`
- Create: `backend/requirements-dev.txt` (`-r requirements.txt`, `pytest>=8`)
- Create: `backend/tests/__init__.py`, `backend/tests/conftest.py`, `backend/tests/test_soar_policy.py`

**Interfaces:**
- Produces in `config.Settings`: `SOAR_ALLOWED_AGENTS: list[str]`, `SOAR_PROTECTED_IPS: list[str]`, `SOAR_PROTECTED_USERS: list[str]`, each parsed from a comma-separated env var of the same name with the defaults above (allowed agents default empty).
- Produces in `soar_policy`:
  - `ENDPOINT_ACTIONS: frozenset[str]` (all types except `document_finding`)
  - `UNDO_OF: dict[str, str]` = `{"unblock_ip": "block_ip", "release_endpoint": "isolate_endpoint", "enable_user": "disable_user"}`
  - `SCRIPT_FOR: dict[str, tuple[str, str]]`, which maps an action to `(script_base, op)`
  - `class PolicyError(Exception)` with `.code: str` and `.message: str`
  - `check_ip(value: str, protected: list[str]) -> str`, which returns the normalised IP or raises `PolicyError("PROTECTED_TARGET", ...)` / `("INVALID_TARGET", ...)`
  - `check_user(value: str, protected: list[str]) -> str`, which strips a `DOMAIN\` prefix and an `@domain` suffix for the comparison, and checks the pattern `^[A-Za-z0-9._-]{1,64}$`
  - `check_agent(agent_id: str, live: bool, allowed: list[str]) -> str`, which checks the pattern `^\d{3,5}$`; when live it refuses `000` (`PROTECTED_TARGET`) and anything not in `allowed` (`AGENT_NOT_ALLOWED`)

- [ ] **Step 1: Write failing tests** in `test_soar_policy.py`: `test_lan_ip_protected` (`192.168.0.12`), `test_tailscale_ip_protected` (`100.101.92.94`), `test_loopback_protected`, `test_ipv4_mapped_protected` (`::ffff:192.168.0.12`), `test_public_ip_allowed` (`203.0.113.7` returns `203.0.113.7`), `test_bad_ip_invalid`, `test_user_forms_protected` (`ADMINISTRATOR`, `LAB\izzat`, `izzat@lab` all raise `PROTECTED_TARGET`), `test_user_bad_chars_invalid` (`a;rm`), `test_agent_000_refused_live`, `test_agent_not_allowlisted_live`, `test_agent_any_in_dry_run` (`001` passes with `live=False`, `allowed=[]`). Each one asserts on `.code`.
- [ ] **Step 2: Run** `cd backend && python -m pytest tests/test_soar_policy.py -q`. Expected: import error / FAIL.
- [ ] **Step 3: Implement** the settings and `soar_policy.py`. Use `ipaddress`; unwrap `ipv4_mapped` before checking networks; treat `is_loopback`, `is_link_local`, `is_multicast` and `is_unspecified` as always protected.
- [ ] **Step 4: Run** the same command. Expected: 11 passed.

### Task 2: Backend data model, SOAR API and n8n payload

**Files:**
- Modify: `backend/app/database/models.py` (`ResponseRequest`: add `agent_id String NULL`, `parent_request_id String NULL index`, `execution_mode String NOT NULL default "dry_run"`)
- Modify: `backend/app/database/init_db.py` (same additive pattern as `investigation_cases`, for `response_requests`: `agent_id VARCHAR`, `parent_request_id VARCHAR`, `execution_mode VARCHAR DEFAULT 'dry_run' NOT NULL`)
- Modify: `backend/app/api/soar.py`
- Modify: `backend/app/api/system.py` (the `soar` note reports live/dry-run and the number of allowlisted agents)
- Create: `backend/tests/test_soar_api.py`

**Interfaces:**
- Consumes: everything from Task 1.
- Produces (HTTP):
  - `POST /api/v1/soar/requests` body: `case_id`, `action_type` (8 types), `target?`, `agent_id?`, `parent_request_id?`, `reason`, `idempotency_key?`.
    - Endpoint actions need `agent_id`.
    - Undo types need `parent_request_id` and take `case_id`/`target`/`agent_id` from the parent.
    - Target rules: IP for block/unblock, user for disable/enable, and `target = agent_id` for isolate/release/forensics.
    - Policy failures return `422` with the `PolicyError` code.
  - `GET /api/v1/soar/policy` → `{live: bool, allowed_agents, protected_ips, protected_users, actions: [8 types], undo_of}`.
  - Serialized request adds `agent_id`, `parent_request_id`, `execution_mode`, `undone_by` (request_id of a non-rejected child, or null).
  - The n8n payload adds `agent_id`, `execution_mode`, `script`, `op`.
- Undo rules: the parent exists; `UNDO_OF[child] == parent.action_type`; the parent status is `succeeded` (live) or `dry_run_completed` (dry-run) and its `execution_mode` matches the current mode; no non-rejected child exists. Otherwise return `409 UNDO_NOT_ALLOWED`.
- On approve: re-run the policy for the stored target/agent under the current settings. If the mode has changed or the policy fails, return `409 POLICY_CHANGED` and leave the request `pending_approval`.

- [ ] **Step 1: Write failing tests** in `test_soar_api.py`. Use FastAPI `TestClient`; the fixture creates an `InvestigationCase`; patch `settings` fields with `monkeypatch`; patch `soar._dispatch` with an `AsyncMock` that sets status `dispatched`. Tests:
  - `test_block_ip_requires_agent` (422)
  - `test_protected_ip_refused` (422, code `PROTECTED_TARGET`)
  - `test_live_agent_must_be_allowlisted`
  - `test_dry_run_request_stamped` (`execution_mode == "dry_run"`)
  - `test_live_request_stamped`
  - `test_undo_requires_completed_parent`
  - `test_undo_inherits_target`
  - `test_second_undo_refused`
  - `test_approval_rechecks_policy`
  - `test_policy_endpoint`
  - `test_callback_rejects_bad_token`
  - `test_payload_has_script_and_op`: call the real `_dispatch` with `httpx.MockTransport`; assert `script == "vigilance-block-ip"`, `op == "apply"`, `agent_id == "001"`.
- [ ] **Step 2: Run** `python -m pytest tests -q`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement** the model and `init_db` columns, the request schema changes, `_validate_policy(row_or_body, live) -> None`, the `/policy` route, the undo logic, the re-check on approve, and the payload fields. `ActionType` gains the three undo types.
- [ ] **Step 4: Run** `python -m pytest tests -q`. Expected: all pass. Then run `python -c "import app.main"` from `backend/`. Expected: no error.

### Task 3: Linux Active Response script

**Files:**
- Create: `infra/wazuh/active-response/linux/vigilance_ar.py` (installed under 4 names: `vigilance-block-ip`, `vigilance-isolate`, `vigilance-user`, `vigilance-forensics`; it picks its action from `os.path.basename(sys.argv[0])`)
- Create: `infra/wazuh/active-response/install-linux.sh` (copies to `/var/ossec/active-response/bin/<name>`, `chown root:wazuh`, `chmod 750`)
- Create: `infra/wazuh/active-response/tests/test_vigilance_ar.py`

**Interfaces:**
- Input: a Wazuh AR JSON line on stdin; reads `parameters.alert.data.vigilance` = `{op, request_id, srcip?, user?, allow_ips?: list[str]}`.
- Output: one JSON line appended to `/var/ossec/logs/active-responses.log`: `{"vigilance": true, "request_id", "action", "op", "result": "ok"|"refused"|"error", "detail"}`.
- `main(argv: list[str], stdin: TextIO, run: Callable[[list[str]], int], log_path: str) -> int`. `run` is injected so the tests never call iptables.
- Behaviour:
  - **block-ip:** chain `VIGILANCE` hooked into INPUT/OUTPUT once; apply = `-I VIGILANCE -s ip -j DROP` + `-d ip`; undo = `-D` for both. Idempotent: `-C` is checked first.
  - **isolate:** chain `VIGILANCE_ISOLATE` inserted at position 1 of INPUT/OUTPUT; allow `lo`, `ESTABLISHED,RELATED` and each `allow_ips` entry; then DROP. Undo = unhook and flush/delete the chain.
  - **user:** apply = `usermod -L` + `chage -E0`; undo = `usermod -U` + `chage -E -1`.
  - **forensics:** writes `ps aux`, `ss -tunap`, `last -n 50`, `getent passwd`, and `tail -n 500` of `/var/log/auth.log` or `/var/log/secure` to `/var/ossec/active-response/vigilance-forensics/<request_id>/`. The request_id must match `^resp-[0-9a-f]{12}$`.
  - The protected IP and user defaults are hard-coded in the script as well (defence in depth).

- [ ] **Step 1: Write failing tests:** `test_block_apply_commands`, `test_block_undo_commands`, `test_block_protected_refused` (no `run` calls, log result `refused`), `test_isolate_allows_manager_ips`, `test_user_protected_refused`, `test_forensics_rejects_bad_request_id`, `test_malformed_stdin_logs_error`.
- [ ] **Step 2: Run** `python -m pytest infra/wazuh/active-response/tests -q`. Expected: FAIL.
- [ ] **Step 3: Implement** `vigilance_ar.py` and `install-linux.sh`.
- [ ] **Step 4: Run** the same command. Expected: 7 passed.
- [ ] **Step 5: Real iptables check:** `docker run --rm --cap-add NET_ADMIN -v <repo>/infra/wazuh/active-response:/ar ubuntu:24.04 sh -c "apt-get update -qq && apt-get install -y -qq iptables python3 >/dev/null && sh /ar/tests/smoke-linux.sh"`. `tests/smoke-linux.sh` runs apply → `iptables -S VIGILANCE` contains `203.0.113.7` → undo → the rule is gone, then the same for isolate. Expected output ends with `SMOKE OK`. If Docker is not available locally, run this step on VM101 during Task 8.

### Task 4: Windows Active Response scripts

**Files:**
- Create: `infra/wazuh/active-response/windows/vigilance_ar.ps1`
- Create: `infra/wazuh/active-response/windows/vigilance-block-ip.cmd`, `vigilance-isolate.cmd`, `vigilance-user.cmd`, `vigilance-forensics.cmd`. Each one is: `@echo off` then `powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "%~dp0vigilance_ar.ps1" -Action <name>`.
- Create: `infra/wazuh/active-response/windows/README.md` (install into `C:\Program Files (x86)\ossec-agent\active-response\bin\`; not installed on Bunny this round)

**Interfaces:**
- Same input and log line as Task 3. The log goes to `C:\Program Files (x86)\ossec-agent\active-response\active-responses.log`.
- `-Action` is one of `block-ip`, `isolate`, `user`, `forensics`. The `-InputJson` parameter, used for tests, replaces stdin. `-WhatIf` prints the commands instead of running them.
- Behaviour:
  - **block-ip:** `netsh advfirewall firewall add rule name="Vigilance-Block-<ip>" dir=in|out action=block remoteip=<ip>`; undo deletes both by name.
  - **isolate:** save `netsh advfirewall show allprofiles` to `vigilance-isolate-backup.txt`; add allow rules `Vigilance-Isolate-Allow-<ip>` for `allow_ips`; set `blockinbound,blockoutbound` on all profiles. Undo restores `blockinbound,allowoutbound` and deletes the allow rules.
  - **user:** `net user <u> /active:no|yes`.
  - **forensics:** `Get-Process`, `Get-NetTCPConnection`, `Get-LocalUser`, and the last 200 Security events to a folder named after the request_id.
  - The same protected checks as Task 3.

- [ ] **Step 1: Write** `windows/tests/run-whatif.ps1`. It runs each action with `-InputJson` and `-WhatIf` and asserts the expected command text appears, plus refusal for `192.168.0.12` and `Administrator`. It prints `WHATIF OK`.
- [ ] **Step 2: Implement** the `.ps1` and the `.cmd` wrappers.
- [ ] **Step 3: Run** `powershell -NoProfile -File infra/wazuh/active-response/windows/tests/run-whatif.ps1`. Expected: `WHATIF OK`. Then run `Invoke-ScriptAnalyzer` if the module is installed (otherwise note it as skipped). Expected: no Error-severity findings.

### Task 5: n8n workflow and compose configuration

**Files:**
- Modify (rewrite): `infra/n8n/workflows/vigilance-response.json` (keep id `vigilance-response-v1`; settings `availableInMCP: true`)
- Modify: `compose.remote.yaml` and `compose.yaml` n8n `environment:` (add `SOAR_LIVE_ENABLED: ${SOAR_LIVE_ENABLED:-false}`, `SOAR_LIVE_ACTIONS: ${SOAR_LIVE_ACTIONS:-}`, `SOAR_ALLOWED_AGENTS: ${SOAR_ALLOWED_AGENTS:-}`, `SOAR_PROTECTED_IPS`, `SOAR_PROTECTED_USERS`, `SOAR_MANAGER_IPS: ${SOAR_MANAGER_IPS:-192.168.0.12,100.101.92.94}`, `WAZUH_API_URL: https://192.168.0.12:55000`). The backend service gets the three `SOAR_*` policy vars.
- Modify: `.env.example` (the new vars with safe defaults)

**Interfaces:**
- Consumes: the n8n payload from Task 2; script names and the stdin contract from Tasks 3 and 4.
- Produces: callbacks `{request_id, status, execution_id, result}`:
  - dry-run: `result.would_call = {method, path, body}`
  - live: `result.wazuh = {affected, failed}`
  - failure: `result.error`
- Nodes, in order:
  1. Webhook (`POST vigilance-response`, respond immediately, code 202)
  2. Code "Validate and plan" (auth, allowlist, env policy re-check, mode resolution, build `vigilance` data with `allow_ips` from `SOAR_MANAGER_IPS` for isolate)
  3. IF "Live endpoint action?"
  4. false → Code "Simulated or recorded result"
  5. true → HTTP "Wazuh authenticate" (`POST /security/user/authenticate?raw=true`, Basic Auth credential `vigilance-soar-wazuh`, `allowUnauthorizedCerts`, response as text)
  6. HTTP "Get agent" (`GET /agents?agents_list=<id>&select=os.platform,status`)
  7. Code "Build Active Response call" (refuse if the agent is not `active`; add `.cmd` for windows)
  8. HTTP "Run Active Response" (`PUT /active-response?agents_list=<id>`, body `{command: "!<script>", alert: {data: {vigilance: ...}}}`)
  9. Code "Summarise Wazuh result"
  10. HTTP "Record completion in Vigilance" (unchanged URL and token)
- Every node from 2 to 9 has `onError: continueErrorOutput` wired to Code "Failure result" → callback. Step 2 calls back only when the auth check passed.

- [ ] **Step 1: Write** the workflow JSON.
- [ ] **Step 2: Validate:** `python -I <scratchpad>/n8n_mcp.py validate_workflow '{"workflow": <json>}'` (or the n8n MCP tool if it is loaded). Expected: no errors.
- [ ] **Step 3: Validate compose:** `docker compose -f compose.remote.yaml --env-file .env.example config --quiet`. Expected: exit 0. If Docker is not available locally, run it on VM101 in Task 8.

### Task 6: Dashboard

**Files:**
- Modify: `frontend/src/lib/types.ts` (`ResponseRequest`: 8-member `action_type` union, `agent_id`, `parent_request_id`, `execution_mode`, `undone_by`; new `SoarPolicy`)
- Modify: `frontend/src/pages/Soar.tsx`
- Modify: `frontend/src/lib/format.ts` (add `responseStatusLabel(item: ResponseRequest): string`, implementing the UI wording in Global Constraints)

**Interfaces:**
- Consumes: `GET /soar/policy`, `GET /agents` (the existing Wazuh agents route, which the Endpoints page already uses), and the request fields from Task 2.
- Behaviour:
  - The create form shows an **Endpoint** select for endpoint actions, and the target field only for IP and user actions.
  - Undo types are not in the create form; they come only from the **Undo** button.
  - Every request shows a `DRY-RUN` or `LIVE` badge.
  - History items with an undoable status and no `undone_by` show **Undo**, which opens a reason prompt and POSTs the undo with `parent_request_id`.
  - A **Policy** panel shows the live state, allowed agents and protected lists.
  - The top `Notice` reflects `policy.live`.
  - Status labels come from `responseStatusLabel`.

- [ ] **Step 1: Implement** the type, format and page changes.
- [ ] **Step 2: Run** `npm --prefix frontend run build`. Expected: exit 0 with no TypeScript errors.

### Task 7: Active Response test agent

**Files:**
- Create: `infra/wazuh/testbed/Dockerfile` (`ubuntu:24.04`; install `wazuh-agent=4.14.*` from the Wazuh apt repo, plus `iptables`, `python3`, `procps`, `iproute2`; copy the Linux script under its 4 names into `/var/ossec/active-response/bin/` as `root:wazuh 750`)
- Create: `infra/wazuh/testbed/entrypoint.sh` (sets the manager to `${WAZUH_MANAGER}` and the agent name to `vigilance-ar-testbed`, runs `agent-auth` once, starts the agent, tails the logs; also creates the user `soartest` for the disable/enable tests)
- Modify: `compose.remote.yaml` (service `soar-testbed`, `profiles: [soar-testbed]`, `cap_add: [NET_ADMIN]`, env `WAZUH_MANAGER: 192.168.0.12`, named volume `soar-testbed-ossec` for `/var/ossec/etc` so the enrollment survives restarts, network `vigilance`)

- [ ] **Step 1: Write** the files.
- [ ] **Step 2: Build** locally if Docker is available: `docker build infra/wazuh/testbed`. Expected: success. Otherwise do it in Task 8.

### Task 8: Deploy and verify (Izzat runs the commands; Claude gives them in batches)

**Files:**
- Create: `writeup/SOAR_LIVE_RESPONSE.md` (operator runbook: switches, allowlist, how to add an endpoint, how to install the Windows scripts, undo, troubleshooting, and the "delivered ≠ completed" limitation)

Steps. Each batch is given to Izzat to run; the output is checked before the next batch.

- [ ] **1. Local gate:** Tasks 1–6 tests and builds are green, plus `python -m pytest agents/vigil-agents/tests -q` still passes.
- [ ] **2. Back up** on VM101: `pg_dump` of `vigilance` and `n8n` into `/home/docker/vigilance-backups/`, and an n8n workflow export.
- [ ] **3. Copy** the changed files to `/home/docker/vigilance`; add the new `.env` vars (`SOAR_LIVE_ENABLED=false`, `N8N_DRY_RUN=true`); check them by name only.
- [ ] **4. Rebuild:** `config --quiet`, then `up -d --build --no-deps backend`, `up -d --build frontend`, `up -d --force-recreate n8n`. Health is all `connected`.
- [ ] **5. Dry-run verification:**
  - Create and approve `document_finding`, `block_ip` (203.0.113.7 on agent 001) and `isolate_endpoint` from the dashboard. Each ends `Simulated`, and `would_call` shows `!vigilance-block-ip` / `op: apply`.
  - Undo the simulated block. That ends `Simulated`.
  - A `192.168.0.12` block is refused at creation.
  - Send a hand-crafted webhook call with `execution_mode: live` while the n8n flag is off. It ends `failed` with `live mode disabled in n8n`.
  - The audit log shows every step.
- [ ] **6. Stop here until Majdi's approval is confirmed by Izzat.**
- [ ] **7. Wazuh user on VM100:** create the API user `vigilance-soar`, a policy with `active-response:command` + `agent:read` on `agent:id:<testbed-id>`, a role and a role-user link (Wazuh API calls given to Izzat). Create the n8n credential `vigilance-soar-wazuh` via `n8n import:credentials` from a temporary file that is deleted right after.
- [ ] **8. Testbed:** `docker compose --profile soar-testbed up -d --build soar-testbed`; confirm the agent is active in Wazuh; note its ID.
- [ ] **9. Go live for the testbed only:** `.env` `N8N_DRY_RUN=false`, `SOAR_LIVE_ENABLED=true`, `SOAR_LIVE_ACTIONS=block_ip,unblock_ip,isolate_endpoint,release_endpoint,disable_user,enable_user,collect_forensics`, `SOAR_ALLOWED_AGENTS=<testbed-id>`; recreate backend and n8n.
- [ ] **10. Live verification** through the dashboard, checking inside the testbed with `docker compose exec soar-testbed ...` after each step:
  - Block 203.0.113.7 → the `iptables -S VIGILANCE` rule exists → undo → it is gone.
  - Isolate → the `VIGILANCE_ISOLATE` chain exists and the agent stays connected → release → the chain is gone.
  - Disable `soartest` → `passwd -S soartest` shows `L` → enable → `P`.
  - Forensics → the folder exists.
  - Each step shows "Delivered to agent" and appears in the audit log and the n8n execution list.
- [ ] **11. Decide the resting state with Izzat:** leave live mode on for the testbed only, or switch back to dry-run. Write the final state into the runbook.
