# Vigilance SOAR: live response through n8n and Wazuh Active Response

Date: 2026-12-06. Status: draft for review.

## Intent

Vigilance already has the *decision* half of SOAR: analysts raise response requests from a case, a human approves or rejects them, the backend sends approved requests to n8n, and n8n calls back to record the result. Every step is audited. But n8n refuses anything that is not dry-run, so no endpoint is ever touched.

This work adds the *execution* half. An approved request makes n8n run a real, reversible action on a Wazuh-enrolled endpoint through Wazuh Active Response. Every live action can be undone through the same approval path. This completes FYP objectives 7 and 8 ("hand suitable recommendations to an orchestrated workflow"; "require human approval for impactful actions") and Phase 5 of the roadmap.

## Goals

- All five request types execute for real when live mode is on: `block_ip`, `isolate_endpoint`, `disable_user`, `collect_forensics`, `document_finding`.
- Every endpoint-changing action has an undo: `unblock_ip`, `release_endpoint`, `enable_user`. Undo requests go through the same human approval.
- Live mode is opt-in at three levels, and dry-run stays the default.
- The dashboard always shows truthfully whether something was simulated, sent to the agent, or failed.
- Proven end to end against a disposable test agent before any real endpoint.

## Non-goals

- Automatic responses without a human (agents still cannot reach n8n).
- Website login and roles. This is a known limitation and stays one; `decided_by` remains `local-analyst`.
- Confirming that the endpoint *finished* the action. Wazuh's API only confirms the command was delivered to the agent. Endpoint-side confirmation is future work.
- Pulling forensic bundles back into Vigilance.

## Anti-goals: things that would make this a failure even if it "works"

- Locking anyone out of the lab: blocking or isolating VM100, VM101, the Proxmox host, the router or the Tailscale path, or disabling `root`, `izzat`, `majdi`, `Administrator` or the Wazuh service accounts.
- An action with no way back.
- The UI claiming an action succeeded when it was only simulated or only sent.
- A secret landing in Git, n8n workflow JSON, logs or chat.

## Constraints (from the project wiki and handoff)

- n8n runs only allowlisted, human-approved requests. Policy is enforced by the backend and re-checked in n8n.
- Live mode needs reviewed adapters, credentials, target allowlists, rollback and authorisation, plus **Majdi's explicit approval** before it is switched on against any real endpoint.
- Only VM100 and VM101 may be changed. No new VMs without Majdi. Never `docker compose down -v` or delete volumes.
- The deployed tree `/home/docker/vigilance` on VM101 is a copied tree: copy changed files and rebuild only the affected services.
- Back up the `vigilance` and `n8n` databases before schema or workflow changes.
- Wazuh is 4.14.x (Docker single-node on VM100). The backend reaches the Manager API at `https://192.168.0.12:55000`; n8n is on the same Docker network as the backend.

## Approaches considered

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | n8n calls the Wazuh Manager API (`PUT /active-response`) to run Vigilance Active Response scripts on endpoints, behind a live switch, with target allowlists and approved undo actions | Real effect and the strongest demo. Needs scripts installed on endpoints and a Wazuh API user. Highest risk, contained by the controls below |
| B | Richer dry-run only: per-action n8n branches build and record the exact Wazuh call they would make | Safe and needs no sign-off, but nothing actually happens |
| C | Build A but leave live mode off this round | Same as A minus the live proof |

Izzat chose **A** on 2026-12-06.

Within A, there were two smaller choices (my calls):

- **Wazuh built-in scripts vs Vigilance scripts.** Built-ins (`firewall-drop`, `netsh`, `disable-account`) only undo themselves on a timeout configured in the manager's `ossec.conf`, and an API-triggered run cannot send an explicit "delete". Isolation and forensics have no built-in at all. **Decision:** ship our own small scripts that read an `op` (`apply` / `undo`) from the Active Response payload. That gives one mechanism, explicit undo and no manager `ossec.conf` changes. They are called with the `!` prefix, which Wazuh uses for scripts that are not defined in `ossec.conf`.
- **Who calls Wazuh: n8n or the backend.** **Decision:** n8n, because it is the SOAR executor in this architecture and its run history becomes the execution record. The backend stays the policy owner and never holds Active Response permissions.

## Design

### Flow

```text
Analyst (SOAR page / case) --create--> backend: validate + policy check --> pending_approval
Analyst --approve--> backend: re-check policy --> POST n8n webhook (Bearer token)
n8n: auth -> allowlist + policy re-check -> mode?
   dry-run: build the exact Wazuh call, do not send it -> callback dry_run_completed (with the call it would have made)
   live:    PUT https://192.168.0.12:55000/active-response?agents_list=<id>  {command:"!vigilance-<action>", alert:{data:{...}}}
            -> callback succeeded (delivered to agent) | failed (with Wazuh error)
   any error -> callback failed
```

The n8n webhook answers `202` straight away and keeps working, so the backend never times out waiting on Wazuh.

### Live switch (all three must be on)

1. Backend `N8N_DRY_RUN=false`. This is stamped on each request when it is created, as today.
2. n8n env `SOAR_LIVE_ENABLED=true`. n8n refuses a live request if this is off, even if the backend says live.
3. n8n env `SOAR_LIVE_ACTIONS=block_ip,unblock_ip,...` lists the action types allowed to go live, so each one can be switched on separately.

### Policy (enforced by the backend, re-checked in n8n)

- `SOAR_ALLOWED_AGENTS`: the Wazuh agent IDs that may receive live actions. It starts with the test agent only.
- `SOAR_PROTECTED_IPS`: CIDRs that can never be blocked. Defaults: `192.168.0.0/24` (the lab LAN, so the VMs, Proxmox and router) and `100.64.0.0/10` (Tailscale), plus loopback, link-local and multicast.
- `SOAR_PROTECTED_USERS`: `root, izzat, majdi, administrator, wazuh, ossec, docker`, compared case-insensitively.
- Agent `000` (the manager) is always refused for live actions.
- An undo is only accepted for a parent request that is `succeeded`, live, of the matching type, and not already undone.

### Actions

| Request | Payload data | Linux script | Windows script | Undo |
|---|---|---|---|---|
| `block_ip` | `srcip` | iptables DROP in/out in chain `VIGILANCE` | `netsh advfirewall` rule `Vigilance-Block-<ip>` | `unblock_ip` |
| `isolate_endpoint` | – | iptables: default DROP, allow loopback, established connections and the Wazuh manager (1514/1515) | Firewall policy block in/out, with allow rules for the Wazuh manager; previous policy saved | `release_endpoint` |
| `disable_user` | `user` | `usermod -L` + `chage -E0` | `net user <u> /active:no` | `enable_user` |
| `collect_forensics` | – | Writes processes, sockets, logins, users and recent auth log to `/var/ossec/active-response/vigilance-forensics/<request_id>/` | Same via PowerShell, to `C:\Program Files (x86)\ossec-agent\active-response\vigilance-forensics\<id>\` | none (read-only) |
| `document_finding` | – | no endpoint call: n8n records the finding and calls back `succeeded` | – | none |

Each script validates its own input again (IP format, username pattern, protected lists), refuses unsafe targets, and writes one JSON line to the agent's `active-responses.log`. Wazuh already ships that log, so every run also appears as a Wazuh event.

On Windows, Wazuh 4.x runs `.exe`, `.cmd` and `.bat` files from `active-response\bin`. Each action is a `.cmd` wrapper that calls a signed-off PowerShell script. Scripts live in `infra/wazuh/active-response/{linux,windows}/` in the repo.

### Data model and API changes (backend)

- `response_requests` gains:
  - `agent_id`: required for endpoint actions; for `block_ip` it means "apply on this endpoint".
  - `parent_request_id`: used by undo requests.
  - `execution_mode`: `dry_run` or `live`. Replaces reading `dry_run` alone; `dry_run` is kept for compatibility.
  - Added with an idempotent `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` at startup, matching how the schema is created today (there is no Alembic).
- New action types `unblock_ip`, `release_endpoint`, `enable_user`.
- New `GET /api/v1/soar/policy` returns live state, allowed agents, enabled live actions and protected lists, so the UI can show them.
- The callback accepts a structured `result`: the Wazuh response summary, or the call that would have been made in dry-run.
- `succeeded` is shown in the UI as **"Delivered to agent"**, not "Done".

### Wazuh

- A dedicated Wazuh API user `vigilance-soar`, whose RBAC policy allows only `active-response:command` and `agent:read` on the allowlisted agent IDs. n8n holds these credentials as an **n8n credential** (encrypted in n8n's database), not in env vars or workflow JSON. Creating this user is a change on VM100.
- **Test agent:** a disposable `vigilance-ar-testbed` container on VM101 running a Wazuh agent 4.14 with `NET_ADMIN`, enrolled to the manager. Its firewall changes stay inside its own network namespace, so a live test cannot lock anyone out. It is in a separate compose profile (`soar-testbed`) and is not started by default.

### n8n workflow (`infra/n8n/workflows/vigilance-response.json`, id `vigilance-response-v1`, replaced)

Webhook (respond 202) → Authenticate → Validate and policy re-check → Switch on action → per-action "Build Active Response call" → IF live → HTTP Request to the Wazuh API (with the `vigilance-soar` credential, token fetched per run) → Callback. Error output on every step → Callback `failed`. Enable "available in MCP" so it can be inspected from Claude Code.

### Dashboard (`frontend/src/pages/Soar.tsx`, `IncidentDetail.tsx`)

- The create form gets an endpoint picker (from the existing agents API) and shows action-specific target fields.
- A mode badge on every request: DRY-RUN or LIVE.
- An **Undo** button on delivered live requests. It opens a new approval request linked to the original.
- A policy panel: live on/off, allowed endpoints and protected lists.
- Plain wording: "Simulated", "Delivered to agent", "Failed: <reason>".

## Testing

1. **Backend unit tests** (new `backend/tests/`, pytest, SQLite): validation per action, protected IP/user/agent refusals, live-switch logic, undo rules, callback auth and idempotency.
2. **Script tests:** Linux scripts run in a throwaway container (apply, verify iptables, undo, verify clean; refusal cases). Windows scripts are linted with PSScriptAnalyzer, and their `-WhatIf` paths are run locally on Izzat's Windows machine.
3. **n8n workflow, dry-run:** run against the deployed n8n through the webhook. Check the dry-run callback carries the exact Wazuh call.
4. **Live end-to-end on the test agent only:** block IP → check the rule exists inside the testbed → unblock → check it is removed; isolate → release; disable → enable a throwaway user; forensics → bundle exists. All through the dashboard, with the audit log checked.
5. Frontend `npm run build`, the existing `pytest agents/vigil-agents/tests`, and the integrated health check stays all `connected`.

## Deployment

Back up both databases and the n8n workflow → copy the changed files to `/home/docker/vigilance` → `up -d --build --no-deps backend`, `up -d --build frontend`, `up -d --force-recreate n8n` → create the `vigilance-soar` Wazuh user and the n8n credential → start the testbed profile and enroll it → dry-run tests → live tests on the testbed. Live mode on Bunny or any real endpoint is **not** part of this work. It would need Majdi's approval, and the Windows scripts would have to be installed on that machine.

## Left to the builder

- The exact iptables and netsh rule names and the forensics file list, within the table above.
- Whether Wazuh's API token is fetched per n8n run or cached (per run is the default).
- UI layout details, following the existing page style.

## Decisions (Izzat, 2026-12-06)

1. **Keep n8n** as the SOAR executor. The alternative was the backend calling Wazuh directly; n8n stays because the FYP architecture names it, it keeps the power to act separate from the backend, and it is easy to show and extend.
2. **Majdi's approval:** build and test everything in dry-run now. Ask Majdi to approve (a) the `vigilance-soar` Wazuh API user and (b) live mode on the test agent only. Do not switch live mode on until that approval is confirmed.
3. **Deployment:** Izzat runs the server commands, in small batches given by Claude Code, and pastes back the output. Claude Code gets no SSH key access.
4. **Bunny:** left alone this round. Windows scripts are written and linted but not installed.
5. **Notifications:** deferred. Adding one needs a channel and account (email or Telegram) chosen by Izzat.
