---
title: Docker Build and First Start
tags: [vigilance, docker, installation, startup]
status: current
updated: 2026-11-10
---

# Docker Build and First Start

> [!abstract] Goal
> Build and start every service, understand first-start behavior, and recognize a healthy stack.

## Before starting

Confirm:

- Docker Desktop is running;
- `.env` exists and contains the five required random secrets;
- `vm.max_map_count` is at least `262144`;
- you are in the repository root.

```powershell
Set-Location 'C:\Users\majdi\vigilanceai'
docker version
docker compose config --quiet
```

`docker compose config --quiet` prints nothing when the configuration is valid.

## Build and start

```powershell
docker compose up --build -d
```

The first run can take several minutes because it must:

- download PostgreSQL, n8n and large Wazuh images;
- build the frontend, backend and agent images;
- create the Docker network;
- create persistent volumes;
- initialize the two PostgreSQL databases;
- generate Wazuh TLS certificates;
- initialize Wazuh Indexer security;
- run n8n migrations and import its workflow.

`-d` means detached mode, so the services continue running after the command returns.

## Watch startup

```powershell
docker compose ps -a
docker compose logs -f --tail 100
```

Press `Ctrl+C` to stop following logs. This does not stop the containers.

## Expected services

| Service | Expected steady state |
| --- | --- |
| `postgres` | Up, healthy |
| `backend` | Up, healthy |
| `frontend` | Up, healthy |
| `agents-api` | Up, healthy |
| `agents-worker` | Up, healthy |
| `n8n` | Up, healthy |
| `wazuh.manager` | Up |
| `wazuh.indexer` | Up |
| `wazuh.dashboard` | Up |
| `wazuh-certs` | Exited (0) |

> [!important] `wazuh-certs` is supposed to exit
> It is an initialization job, not a web server. `Exited (0)` means it generated or validated the certificate set successfully.

## Integrated health check

```powershell
curl.exe http://127.0.0.1:8080/api/v1/health
```

Look for:

```json
"overall":"healthy"
```

The response separately checks:

- database;
- Wazuh Manager;
- Wazuh Indexer;
- agent service;
- n8n.

## Useful per-service logs

```powershell
docker compose logs --tail 100 backend
docker compose logs --tail 100 agents-api
docker compose logs --tail 100 agents-worker
docker compose logs --tail 100 n8n
docker compose logs --tail 100 wazuh.indexer
docker compose logs --tail 100 wazuh.manager
docker compose logs --tail 100 wazuh.dashboard
```

## Rebuild after code changes

Rebuild everything:

```powershell
docker compose up --build -d
```

Rebuild one application service:

```powershell
docker compose up --build -d backend
```

## Stop without losing data

```powershell
docker compose stop
```

Start again:

```powershell
docker compose start
```

## Remove containers without removing volumes

```powershell
docker compose down
```

The next `up -d` recreates containers and reuses data volumes.

> [!danger] Data deletion command
> `docker compose down -v` deletes the project volumes, including databases, Wazuh indices, certificates and n8n state. Do not run it unless you intentionally want a clean destructive reset and have a verified backup.

## Current workstation port note

Wazuh Manager's internal API is port `55000`, but Windows reserves that host port on this workstation. The compose file maps it to:

```text
https://localhost:55200
```

Containers continue using `https://wazuh.manager:55000` internally.

Next: [[07 - First Login and Service URLs]]

