---
title: Testing and Verification
tags: [vigilance, testing, verification, health-check]
status: current
updated: 2026-11-10
---

# Testing and Verification

> [!abstract] Goal
> Prove that configuration, code, containers and integrations work instead of assuming that “container is running” means the project is healthy.

## Level 1 - Validate Docker configuration

```powershell
Set-Location 'C:\Users\majdi\vigilanceai'
docker compose config --quiet
```

No output means the Compose configuration can be rendered successfully.

## Level 2 - Check container state

```powershell
docker compose ps -a
```

All persistent services should be running. Application services with health checks should say `healthy`. `wazuh-certs` should say `Exited (0)`.

Check restart counts:

```powershell
docker inspect --format '{{.Name}} status={{.State.Status}} restarts={{.RestartCount}}' $(docker compose ps -aq)
```

A restart count that keeps increasing indicates a crash loop.

## Level 3 - Integrated application health

```powershell
curl.exe http://127.0.0.1:8080/api/v1/health
```

The response should report `overall` as `healthy` and each service as connected.

This check is stronger than `docker ps` because it verifies actual dependency calls.

## Level 4 - Direct service probes

```powershell
curl.exe http://127.0.0.1:8100/health
curl.exe http://127.0.0.1:8100/ready
curl.exe http://127.0.0.1:5678/healthz
curl.exe -sk -o NUL -w '%{http_code}' https://127.0.0.1:8443/
```

Expected:

- agents health: HTTP 200;
- agents ready: HTTP 200 with connector mode `wazuh`;
- n8n: `{"status":"ok"}`;
- Wazuh Dashboard: usually HTTP 302 redirect.

## Level 5 - Agent regression tests

Create a development environment only if it does not already exist:

```powershell
Set-Location 'C:\Users\majdi\vigilanceai\agents\vigil-agents'
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -e '.[dev]'
```

Run tests:

```powershell
.\.venv\Scripts\python.exe -m pytest tests -q
```

The verified current result is:

```text
45 passed
```

The tests use isolated temporary databases and synthetic fixtures rather than live endpoint changes.

## Level 6 - Frontend production build

If Node.js is installed on the host:

```powershell
Set-Location 'C:\Users\majdi\vigilanceai\frontend'
npm ci
npm run build
```

TypeScript compilation and Vite production bundling must both succeed.

The Docker image build also performs this production build.

## Level 7 - Backend syntax check

```powershell
Set-Location 'C:\Users\majdi\vigilanceai'
.\backend\.venv\Scripts\python.exe -m compileall -q backend\app
```

If the backend virtual environment does not exist, use the Docker image build and live health checks instead.

## Level 8 - Confirm the n8n workflow

```powershell
docker compose exec -T postgres psql -U vigilance -d n8n -c 'SELECT id, name, active FROM workflow_entity;'
```

Look for:

```text
vigilance-response-v1 | Vigilance Approved Response | t
```

`t` means active.

## Level 9 - Safe functional test

After enrolling a test endpoint:

1. Generate a harmless event that Wazuh is expected to observe, such as a controlled failed login in a lab.
2. Confirm Wazuh Dashboard receives it.
3. Sync alerts in Vigilance.
4. Start an investigation.
5. Confirm the case moves from queued/running to completed or partial.
6. Open the report and verify evidence links.
7. Record a review decision.
8. Create a `document_finding` response request.
9. Approve it.
10. Confirm status becomes `dry_run_completed` and no endpoint was changed.

Do not generate malware or attack a real account merely to test the UI.

## How to read failures

| Observation | Meaning |
| --- | --- |
| Container running, health degraded | Process exists but a dependency call failed |
| Investigation partial | Some evidence is useful, but a source or specialist was unavailable |
| Investigation failed | No valid report could be produced |
| Wazuh Dashboard loads, no endpoints | Central stack works but no agent has been enrolled |
| Provider configured, probe unsupported | Key works but selected model cannot reliably call tools |
| n8n healthy, request pending | Human approval has not occurred |

Next: [[15 - Operations, Backup and Updates]]

