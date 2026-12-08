# Vigilance Project Handoff for Izzat and Claude Code

Last verified: 27 November 2026, Asia/Singapore

This document is the operational handoff for the Vigilance Final Year Project. Read it before changing code, containers, Wazuh, networking, or data.

## 1. Project summary

Vigilance is a local-first, AI-assisted security operations platform built around Wazuh.

The system:

1. Receives endpoint telemetry and security alerts through Wazuh.
2. Preserves alerts in PostgreSQL.
3. Lets analysts search alerts and create cases.
4. Runs evidence-grounded investigations through bounded AI agents.
5. Shows reports, evidence, recommendations, and audit history in a React dashboard.
6. Sends only approved and allowlisted response requests to n8n.

This is a university lab/FYP deployment. It is not production-ready or safe to expose directly to the public internet.

## 2. Ownership and allowed scope

Izzat is allowed to work inside these two Proxmox virtual machines:

| VM | Purpose | LAN address | Tailscale address |
| --- | --- | --- | --- |
| VM100 | Wazuh server | `192.168.0.12` | `100.101.92.94` |
| VM101 | Vigilance Docker application | `192.168.0.22` | `100.64.192.106` |

The Proxmox host is:

| System | Address |
| --- | --- |
| Proxmox host | `https://192.168.0.9:8006` |

Important boundaries:

- Normal project work should use VM100 and VM101 only.
- Do not change other Proxmox VMs, storage, networking, firewall rules, users, or cluster settings.
- Do not use the Proxmox root account for normal development.
- Do not shut down, delete, clone, resize, snapshot, or restore a VM unless Majdi explicitly approves that operation.
- Never run `docker compose down -v`, delete volumes, delete Wazuh indices, or reset the repository as a casual fix.

## 3. Access model

Izzat has an individual Linux account named `izzat` on both VMs.

VM100:

```bash
ssh izzat@100.101.92.94
```

VM101:

```bash
ssh izzat@100.64.192.106
```

When connected to the home LAN, the LAN addresses can also be used:

```bash
ssh izzat@192.168.0.12
ssh izzat@192.168.0.22
```

Access notes:

- Obtain passwords or SSH keys from Majdi through a private channel.
- Do not store passwords, tokens, API keys, or private keys in this repository.
- Do not paste secrets into Claude Code prompts, GitHub issues, commits, screenshots, or chat messages.
- The `izzat` account is a non-root login with `sudo`. Unrestricted `sudo` is effectively root-level control inside that VM.
- On VM101, `izzat` is also in the `docker` group. Docker access is effectively root-level control of VM101.
- Prefer SSH keys over passwords after initial access is confirmed.

Tailscale is installed directly on both VMs. Izzat can access them when:

- the Proxmox host is running;
- the two VMs are running;
- the home router and internet connection are running;
- both Tailscale machines are online; and
- Izzat has accepted the shares and is signed in to Tailscale.

Majdi's laptop does not need to remain powered on because Tailscale runs on the VMs themselves.

## 4. Live service addresses

Use Tailscale addresses when outside the home LAN.

| Service | LAN URL | Tailscale URL or address |
| --- | --- | --- |
| Vigilance dashboard | `http://192.168.0.22:8080` | `http://100.64.192.106:8080` |
| Vigilance health | `http://192.168.0.22:8080/api/v1/health` | `http://100.64.192.106:8080/api/v1/health` |
| n8n editor | `http://192.168.0.22:5678` | `http://100.64.192.106:5678` |
| Wazuh dashboard | `https://192.168.0.12` | `https://100.101.92.94` |
| Wazuh Manager API | `https://192.168.0.12:55000` | `https://100.101.92.94:55000` if allowed by sharing/firewall |

Wazuh uses a self-signed certificate, so a browser certificate warning is expected in this lab.

The following services are intentionally not exposed broadly:

- Backend API: bound to VM101 loopback on port `8000` and proxied by the frontend.
- Agents API: bound to VM101 loopback on port `8100`.
- PostgreSQL: bound to VM101 loopback on port `5432`.
- Wazuh Indexer: reached through an authenticated SSH tunnel, not exposed to the LAN.

## 5. Repository and deployment locations

Git repository:

```text
https://github.com/ijatharith/vigilanceai.git
```

Majdi's Windows working copy:

```text
C:\Users\majdi\vigilanceai
```

Live VM101 deployment directory:

```text
/home/docker/vigilance
```

Important: the current live VM101 deployment directory is a copied deployment tree, not a Git working tree. Do not assume `git pull` will work there. Check before using Git:

```bash
cd /home/docker/vigilance
git status
```

If it reports that the directory is not a Git repository, make reviewed changes in a real clone, then copy only the required files into the live deployment and rebuild only the affected services.

## 6. Repository structure

```text
vigilanceai/
|-- backend/                 FastAPI policy and integration API
|   |-- app/api/             HTTP routes
|   |-- app/integrations/    Wazuh, Indexer, agents and n8n clients
|   `-- Dockerfile
|-- frontend/                React, TypeScript and Tailwind dashboard
|   |-- src/pages/           Dashboard pages
|   |-- src/components/      Shared UI components
|   |-- nginx.conf           Static hosting and /api proxy
|   `-- Dockerfile
|-- agents/vigil-agents/     LangGraph investigation system
|   |-- vigil/agents/        Orchestrator and specialist agents
|   |-- vigil/api/           Internal agents API
|   |-- vigil/workers/       Durable investigation worker
|   |-- tests/               Regression and integration tests
|   `-- docs/                Detailed agent documentation
|-- infra/n8n/               Versioned n8n workflow
|-- infra/postgres/          Database initialization
|-- infra/ssh-tunnel/        Wazuh Indexer SSH tunnel image
|-- infra/wazuh/             Wazuh configuration for local all-in-one mode
|-- compose.yaml             Complete local development deployment
|-- compose.remote.yaml      Current two-VM deployment
|-- .env.example             Safe variable template
|-- README.md                Current technical overview
|-- writeup/                 Full setup and operating documentation
`-- context.md/              Historical notes; verify against code
```

Use the code, `README.md`, `compose.remote.yaml`, and live health endpoint as the current source of truth. Some files in `context.md/` describe older project stages.

## 7. Current two-VM architecture

```text
Windows/Linux endpoints
        |
        | Wazuh agent traffic and enrollment
        v
VM100: Wazuh
  - Manager and Manager API
  - Indexer
  - Wazuh Dashboard
        ^
        | Manager HTTPS plus SSH tunnel to Indexer
        |
VM101: Vigilance Docker Compose
  - frontend
  - backend
  - PostgreSQL
  - agents-api
  - agents-worker
  - n8n
  - wazuh-tunnel
```

VM101 uses `compose.remote.yaml`. The `wazuh-tunnel` container establishes this forwarding path:

```text
VM101 container 127.0.0.1:9200
    -> SSH to VM100
    -> VM100 127.0.0.1:9200 Wazuh Indexer
```

The backend talks to the Wazuh Manager API at:

```text
https://192.168.0.12:55000
```

The backend, agents API, and agents worker share the `wazuh-tunnel` container's network namespace. This is why their internal addresses use `127.0.0.1` for the Indexer and agent API.

## 8. Docker services on VM101

| Compose service | Role | Public exposure |
| --- | --- | --- |
| `frontend` | React dashboard served through Nginx; proxies `/api` | `0.0.0.0:8080` |
| `backend` | FastAPI integration, policy, cases, audit and SOAR API | loopback port `8000` through tunnel namespace |
| `postgres` | Vigilance and n8n databases | `127.0.0.1:5432` |
| `agents-api` | Authenticated investigation and model API | loopback port `8100` through tunnel namespace |
| `agents-worker` | Durable investigation worker | no public port |
| `n8n` | Approved response workflow | `0.0.0.0:5678` |
| `wazuh-tunnel` | Secure Indexer forwarding and shared network namespace | loopback ports `8000` and `8100` |

Named volumes preserve data:

- `postgres-data`
- `agents-cache`
- `n8n-data`

Do not delete these volumes.

## 9. Frontend pages

The main routes are:

| Route | Purpose |
| --- | --- |
| `/dashboard` | Platform summary, alert counts, cases and integration state |
| `/alerts` | Live/stored alerts, search, alert detail and investigation launch |
| `/incidents` | Case list and lifecycle state |
| `/incidents/:caseId` | Full evidence-grounded case report and review |
| `/ai-analyst` | Investigation agents and routing information |
| `/soar` | Response requests, approval and dispatch state |
| `/endpoints` | Wazuh endpoint inventory and connection status |
| `/audit-logs` | Immutable application audit events |
| `/settings` | Integration health and AI model assignments |

On 27 November 2026, all routes, mobile navigation, alert search, alert detail, case detail, endpoint display, Wazuh synchronization, and unknown-route handling were tested successfully. The browser console had no errors.

## 10. Wazuh concepts

Wazuh has three main central components:

- Manager: receives endpoint events, applies rules, manages agents, and provides the Manager API.
- Indexer: stores searchable alerts, inventory, vulnerabilities, and related evidence.
- Dashboard: Wazuh's native browser interface.

An endpoint runs a Wazuh agent. The agent sends data to the Wazuh Manager. Vigilance does not replace Wazuh; it adds case management, AI-assisted investigation, approval, and audit workflows.

Current enrolled endpoints verified on 27 November 2026:

| Agent ID | Name | State | Platform |
| --- | --- | --- | --- |
| `000` | `majdi` | Active | Wazuh server/local agent |
| `001` | `Bunny` | Active | Windows 11 |

The Bunny endpoint is configured to reach the Wazuh Manager through its Tailscale address, so it can remain connected outside the home LAN when Tailscale is online.

Common Wazuh ports:

| Port | Purpose |
| --- | --- |
| `1514/TCP` | Agent event communication |
| `1515/TCP` | Agent enrollment |
| `55000/TCP` | Manager REST API |
| `443/TCP` | Wazuh Dashboard HTTPS |
| `9200/TCP` | Indexer API, kept private in this deployment |

## 11. AI investigation design

The AI subsystem is deliberately bounded. It is not an unrestricted shell agent.

| Agent | Responsibility |
| --- | --- |
| Orchestrator | Chooses only the specialists needed and synthesizes results |
| Triage | Validates alerts and nearby authentication/session behavior |
| Malware | Investigates hashes, indicators, static file facts and vulnerability context without executing samples |
| Hunter | Tests a bounded cross-host hypothesis and builds timelines |

Safety properties:

- Agents use typed, allowlisted tools.
- Agents retrieve evidence read-only.
- Claims must reference stored evidence.
- Alert text is untrusted data, not an instruction.
- Agents cannot call n8n or execute response actions.
- VirusTotal is hash lookup only; files are never uploaded.
- Offline deterministic mode remains available when no cloud provider is configured.

Supported model providers are NVIDIA NIM, DeepSeek, OpenAI, and OpenRouter. API keys belong only in `.env` and must never reach the browser or Git.

## 12. Case and response lifecycle

Human case lifecycle:

```text
New -> Triage -> Investigating -> Awaiting review -> Resolved -> Closed
```

AI job status and human case status are separate. Closing a case does not delete its source Wazuh alert.

n8n response lifecycle:

```text
pending_approval
  -> rejected
  -> approved -> dispatched -> dry_run_completed
                            -> succeeded
                            -> failed
```

Supported response request types:

- `document_finding`
- `isolate_endpoint`
- `block_ip`
- `disable_user`
- `collect_forensics`

The default deployment is dry-run mode. As of 7 December 2026, Majdi has granted **standing approval** for Izzat to deploy Vigilance updates to VM101, run and enroll disposable test agents (`soar-testbed`), create/manage Wazuh RBAC users/roles/policies (such as `vigilance-soar`) and n8n credentials via `setup-soar-credentials.sh`, and enable/test live SOAR responses (`N8N_DRY_RUN=false`, `SOAR_LIVE_ENABLED=true`) against disposable test agents without asking Majdi for per-step approval. Real endpoints (such as `Bunny`) still require explicit approval before being allowlisted for live response.

## 13. Secrets and configuration

The live `.env` file is stored only on VM101 and is not committed.

Important variable groups include:

- PostgreSQL password
- internal agents API bearer token
- Wazuh Manager and Indexer credentials
- n8n encryption, webhook, and callback tokens
- optional cloud provider keys
- optional VirusTotal key

Rules:

- Never display `.env` in full.
- Never ask Claude Code to print secrets.
- Never commit `.env`, `.deploy/`, tunnel private keys, database dumps, certificates, or provider keys.
- Validate presence by variable name only.
- Rotate any secret immediately if it appears in a prompt, terminal transcript, commit, screenshot, or shared document.

Safe validation example:

```bash
cd /home/docker/vigilance
grep -E '^[A-Z0-9_]+=' .env | cut -d= -f1 | sort
```

This prints names only, not values.

## 14. Normal operating commands

Run these on VM101:

```bash
cd /home/docker/vigilance
docker compose -f compose.remote.yaml ps -a
curl -fsS http://127.0.0.1:8000/api/v1/health
docker system df
```

Through the public frontend proxy:

```bash
curl -fsS http://192.168.0.22:8080/api/v1/health
```

Start existing containers:

```bash
docker compose -f compose.remote.yaml start
```

Stop containers without deleting data:

```bash
docker compose -f compose.remote.yaml stop
```

Validate Compose before applying changes:

```bash
docker compose -f compose.remote.yaml config --quiet
```

Recent logs:

```bash
docker compose -f compose.remote.yaml logs --since 15m
```

One service:

```bash
docker compose -f compose.remote.yaml logs --tail 200 backend
docker compose -f compose.remote.yaml logs --tail 200 agents-worker
docker compose -f compose.remote.yaml logs --tail 200 wazuh-tunnel
```

## 15. Safe deployment workflow

Before making changes:

1. Read this file and `README.md`.
2. Run `git status --short` in the real Git clone.
3. Preserve existing uncommitted work.
4. Identify the smallest affected subsystem.
5. Run its tests/build before deployment.
6. Back up data before schema, workflow, Wazuh, or major dependency changes.
7. Validate `compose.remote.yaml`.
8. Rebuild only the affected services.
9. Verify health, logs, and the affected browser flow.

Service rebuild examples on VM101:

Frontend only:

```bash
docker compose -f compose.remote.yaml up -d --build frontend
```

Backend only:

```bash
docker compose -f compose.remote.yaml up -d --build --no-deps backend
```

AI agents:

```bash
docker compose -f compose.remote.yaml up -d --build agents-api agents-worker
```

n8n after a reviewed workflow/configuration update:

```bash
docker compose -f compose.remote.yaml up -d --force-recreate n8n
```

Do not rebuild everything when only one service changed unless dependency changes require it.

## 16. Required verification after a change

Repository checks from the appropriate development machine:

```powershell
docker compose --env-file .env.example config
python -m pytest agents/vigil-agents/tests
npm --prefix frontend run build
```

Live VM101 checks:

```bash
cd /home/docker/vigilance
docker compose -f compose.remote.yaml ps -a
curl -fsS http://127.0.0.1:8000/api/v1/health
curl -fsS http://127.0.0.1:8100/ready
curl -fsS http://127.0.0.1:5678/healthz
```

The integrated health response must report:

- overall: `healthy`
- database: `connected`
- wazuh_manager: `connected`
- wazuh_indexer: `connected`
- vigil_agents: `connected`
- n8n: `connected`

Then manually test the exact frontend flow affected by the change. A successful container start is not enough.

Current verification baseline from 27 November 2026:

- frontend production build passed;
- all seven VM101 containers were healthy;
- all five integrated dependencies were connected;
- 16 safe GET API routes passed;
- four record-specific routes were skipped because they require IDs;
- all main frontend pages passed live browser testing;
- Wazuh alert sync completed successfully and was recorded in the audit log.

The frontend currently has no automated browser/component test suite. Browser regression testing is therefore required after frontend changes.

## 17. Troubleshooting order

Use this order instead of changing random settings:

1. Read the integrated health endpoint.
2. Check container status and restart counts.
3. Read recent logs for the affected service.
4. Test its direct dependency.
5. Validate configuration without printing secrets.
6. Make one controlled change.
7. Recreate only the affected service.
8. Test the user-visible flow again.

### Website returns 502

Check:

```bash
docker compose -f compose.remote.yaml ps -a
docker compose -f compose.remote.yaml logs --tail 200 frontend backend wazuh-tunnel
curl -v http://127.0.0.1:8000/api/v1/health
```

Known deployment behavior: `backend`, `agents-api`, and `agents-worker` share the `wazuh-tunnel` network namespace. If the tunnel container is recreated or restarted independently, another service can remain attached to the old namespace.

After confirming this condition, restart the dependent services:

```bash
docker compose -f compose.remote.yaml restart backend agents-api agents-worker
```

Then repeat the health check. Do not delete volumes.

### Wazuh Manager works but Indexer fails

Check the tunnel first:

```bash
docker compose -f compose.remote.yaml ps wazuh-tunnel
docker compose -f compose.remote.yaml logs --tail 200 wazuh-tunnel
```

On VM100, verify local Indexer availability without exposing credentials:

```bash
sudo ss -lntp | grep 9200
sudo systemctl --failed
```

### Endpoint is not connecting

From a Windows endpoint:

```powershell
Test-NetConnection 100.101.92.94 -Port 1514
Test-NetConnection 100.101.92.94 -Port 1515
Get-Service WazuhSvc
Get-Content 'C:\Program Files (x86)\ossec-agent\ossec.log' -Tail 100
```

Use the VM100 Tailscale address for endpoints that must connect away from the home LAN.

### Investigation remains queued

Check:

```bash
docker compose -f compose.remote.yaml logs --tail 200 agents-worker
curl -fsS http://127.0.0.1:8100/ready
```

Likely causes include a stopped worker, database failure, connector failure, provider error, or an existing idempotent case.

### n8n is healthy but nothing executes

Confirm:

- the request was approved;
- the workflow is active;
- backend-to-n8n and callback tokens match;
- `N8N_DRY_RUN=true` is expected;
- backend and n8n can reach each other.

Read only relevant logs:

```bash
docker compose -f compose.remote.yaml logs --tail 200 n8n backend
```

## 18. Backups

Back up before schema changes, major upgrades, Wazuh changes, or n8n workflow changes.

At minimum preserve:

- the Git repository and uncommitted changes;
- `.env` in a secure encrypted location;
- PostgreSQL `vigilance` database;
- PostgreSQL `n8n` database;
- n8n persistent volume;
- Wazuh Indexer data;
- Wazuh Manager configuration and enrollment state;
- Wazuh certificates;
- tunnel key and known-host data.

Example PostgreSQL logical backups on VM101:

```bash
mkdir -p /home/docker/vigilance-backups
docker compose -f compose.remote.yaml exec -T postgres \
  pg_dump -U vigilance -Fc vigilance \
  > /home/docker/vigilance-backups/vigilance.dump
docker compose -f compose.remote.yaml exec -T postgres \
  pg_dump -U vigilance -Fc n8n \
  > /home/docker/vigilance-backups/n8n.dump
ls -lh /home/docker/vigilance-backups
```

Database dumps may contain sensitive security data. Do not commit or casually share them.

## 19. Git and collaboration rules

- Inspect `git status --short` before editing.
- Do not overwrite another person's uncommitted changes.
- Use a feature branch for non-trivial work.
- Keep commits small and focused.
- Do not commit generated secrets or private deployment material.
- Run tests/builds before pushing.
- Explain migrations and deployment steps in the pull request or handoff.
- Never use `git reset --hard`, `git clean -fd`, force-push, or destructive checkout without explicit approval.
- Do not claim a fix is complete until it is tested against the live flow it affects.

## 20. Current security limitations

Treat these as known lab limitations, not completed production controls:

- Vigilance website authentication and role-based access are not implemented.
- The dashboard is plain HTTP.
- Wazuh uses self-signed TLS and some integrations disable strict verification.
- Wazuh credentials must be reviewed and rotated before broader exposure.
- The two VM users have broad sudo access.
- n8n is available on a network port and must remain private/Tailscale-only.
- Response execution remains dry-run.
- There is no automated frontend test suite.
- Backup restoration has not been documented as proven.
- Monitoring and retention require further production hardening.

Do not port-forward these services on the home router or expose them publicly.

## 21. Claude Code operating brief

Give Claude Code the repository plus this prompt at the beginning of a task:

```text
You are working on the Vigilance FYP repository.

Read IZZAT_PROJECT_HANDOFF.md and README.md before taking action. Inspect the current code and git status; do not rely on historical context files when they conflict with code or live configuration.

Allowed infrastructure scope is Proxmox VM100 (Wazuh) and VM101 (Vigilance Docker) only. Do not modify the Proxmox host, other VMs, router, Tailscale ownership, or external accounts unless Majdi explicitly authorizes it.

Never print, store, commit, or request passwords, tokens, API keys, private keys, .env contents, database dumps, or sensitive alert data. Do not run destructive commands such as docker compose down -v, docker volume rm, git reset --hard, git clean -fd, or deletion of Wazuh data.

Before editing:
1. State your understanding of the requested outcome.
2. Run git status --short and preserve existing work.
3. Inspect the smallest relevant files.
4. Propose the smallest safe change.

After editing:
1. Run relevant unit tests and the frontend production build when applicable.
2. Validate compose.remote.yaml if deployment configuration changed.
3. Rebuild only affected services.
4. Verify the integrated health endpoint and affected browser flow.
5. Report files changed, tests run, deployment actions, and remaining risks.

AI investigation tools must remain read-only. n8n actions must remain allowlisted and human-approved. Majdi has granted standing approval for Izzat to deploy updates to VM101, run/enroll `soar-testbed`, create/manage Wazuh RBAC (`vigilance-soar`) and n8n credentials, and test live SOAR on disposable test agents without per-step approval (real endpoints such as `Bunny` still require explicit approval).
```

Then append the specific task, for example:

```text
Task: Fix the alert filter without changing case lifecycle behavior. Test the frontend build and verify the live Alerts page. Do not deploy until the diff and test results have been reviewed.
```

Claude Code can modify files and run commands as Izzat. Because Izzat has `sudo` and Docker access, every proposed privileged or destructive command must be reviewed before approval.

## 22. First-session checklist for Izzat

1. Install Tailscale and sign in with the email that received the shares.
2. Confirm both shared machines appear online.
3. SSH to VM100 and VM101 using the `izzat` account.
4. Change any temporary password immediately.
5. Add an SSH public key and verify key login.
6. Confirm `sudo -v` works on both VMs.
7. On VM101, run `docker ps` and the integrated health check.
8. Open the Vigilance and Wazuh dashboards through Tailscale.
9. Clone the Git repository into a personal development folder if needed.
10. Read `README.md`, this handoff, and the relevant file under `writeup/` before changing a subsystem.
11. Within VM100 and VM101, Izzat has standing approval from Majdi to deploy Vigilance, run/enroll `soar-testbed`, create/manage Wazuh RBAC (`vigilance-soar`) and n8n credentials, and test live SOAR on disposable test agents without asking first. Still ask Majdi before any Proxmox host action, real-endpoint live SOAR (`Bunny`), destructive volume/data deletion, or public internet exposure.

## 23. Useful detailed documentation

For deeper information, read:

- `README.md`
- `writeup/02 - Architecture and Data Flow.md`
- `writeup/05 - Environment Variables and Secrets.md`
- `writeup/08 - Wazuh and Endpoint Enrollment.md`
- `writeup/09 - AI Agents, Tools and APIs.md`
- `writeup/12 - n8n Response Automation.md`
- `writeup/14 - Testing and Verification.md`
- `writeup/15 - Operations, Backup and Updates.md`
- `writeup/16 - Troubleshooting.md`
- `writeup/17 - Production Hardening.md`
- `agents/vigil-agents/docs/ARCHITECTURE.md`
- `agents/vigil-agents/docs/SECURITY.md`
- `agents/vigil-agents/docs/WAZUH_INTEGRATION.md`

When uncertain, stop before making an irreversible change and ask Majdi for the exact intended outcome.
