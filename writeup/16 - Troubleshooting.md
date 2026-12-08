---
title: Troubleshooting
tags: [vigilance, troubleshooting, docker, wazuh, n8n]
status: current
updated: 2026-11-10
---

# Troubleshooting

> [!abstract] Goal
> Diagnose failures in a consistent order without deleting data or randomly changing configuration.

## The diagnostic order

1. Read the integrated health endpoint.
2. Check container state and restart counts.
3. Read the affected service's recent logs.
4. Check its direct dependency.
5. Verify configuration without printing secrets.
6. Make one controlled change.
7. Recreate only the affected service.
8. Test again.

## Basic evidence commands

```powershell
Set-Location 'C:\Users\majdi\vigilanceai'
docker compose ps -a
curl.exe http://127.0.0.1:8080/api/v1/health
docker compose logs --since 15m
docker system df
```

## Docker engine is unavailable

Symptoms:

- `docker version` shows only a client;
- “cannot connect to Docker daemon”;
- no containers appear.

Fix:

1. Start Docker Desktop.
2. Wait until the engine reports running.
3. Run `wsl --status`.
4. Restart Docker Desktop if WSL integration is stuck.
5. Retry `docker version` and `docker compose up -d`.

## Wazuh Indexer keeps restarting

Check:

```powershell
wsl -d docker-desktop sysctl vm.max_map_count
docker compose logs --tail 200 wazuh.indexer
```

Common causes:

- `vm.max_map_count` below `262144`;
- insufficient Docker memory;
- unreadable or mismatched certificates;
- incorrect certificate key path;
- damaged index data after an unsafe shutdown;
- wrong Wazuh password/hash pairing.

Do not delete the indexer volume as a first response.

## Wazuh Dashboard returns 502 or does not load

The Dashboard depends on Manager and Indexer. Check them first:

```powershell
docker compose ps wazuh.manager wazuh.indexer wazuh.dashboard
docker compose logs --tail 200 wazuh.dashboard
docker compose logs --tail 200 wazuh.indexer
```

On first start, migrations and index initialization can take several minutes.

## `wazuh-certs` is Exited

`Exited (0)` is success. Investigate only a non-zero exit code:

```powershell
docker compose logs wazuh-certs
```

The job is idempotent and preserves an existing certificate set.

## Port 55000 fails on Windows

Windows may reserve a Hyper-V/WSL port range containing 55000. This project exposes the host Manager API on 55200 instead.

Check reserved ranges:

```powershell
netsh interface ipv4 show excludedportrange protocol=tcp
```

Do not change the internal container URL. Only the host mapping uses 55200.

## Website loads but health is degraded

Open Settings or inspect:

```powershell
curl.exe http://127.0.0.1:8000/api/v1/health
```

The response identifies the failing dependency. Then read only that service's logs.

## Agent worker is unhealthy

```powershell
docker compose logs --tail 200 agents-worker
docker compose exec -T postgres pg_isready -U vigilance -d vigilance
curl.exe http://127.0.0.1:8100/ready
```

The worker health check verifies PostgreSQL because the worker intentionally does not serve HTTP.

## Investigation remains queued

Possible causes:

- worker is stopped;
- database connection failed;
- another job owns a valid lease;
- worker is repeatedly crashing;
- source request did not pass validation.

Check the worker logs and database health. Do not submit the same alert repeatedly; idempotency may correctly return the existing case.

## Provider does not appear configured

1. Check that the correct `.env` variable is non-empty.
2. Recreate `agents-api` and `agents-worker`.
3. Check agent API logs for credential or catalog errors.
4. Confirm the key is valid in the provider console.

Never print the key into the terminal merely to test it.

## VirusTotal is skipped

This can be correct. The lookup is skipped when:

- no valid file hash exists;
- evidence does not justify malware enrichment;
- a cached result exists;
- the key is missing;
- the tool budget was used elsewhere.

Skipped is not the same as failed.

## n8n health is good but workflow does not execute

Check:

- request status is approved;
- workflow is active;
- dry-run is true;
- webhook and callback tokens match their directions;
- backend can reach `http://n8n:5678`;
- n8n can reach `http://backend:8000`.

```powershell
docker compose logs --tail 200 n8n
docker compose logs --tail 200 backend
```

## n8n login does not persist on localhost

The local HTTP deployment requires:

```yaml
N8N_SECURE_COOKIE: "false"
```

This is already present in `compose.yaml`. Recreate n8n if the setting was added later:

```powershell
docker compose up -d --force-recreate n8n
```

## Endpoint does not enroll

From the endpoint:

```powershell
Test-NetConnection <VIGILANCE_HOST_IP> -Port 1515
Test-NetConnection <VIGILANCE_HOST_IP> -Port 1514
```

Use the server's LAN IP, not `localhost`, and inspect the endpoint's Wazuh agent log.

## Do not use these as casual fixes

- `docker compose down -v`
- deleting Docker volumes
- deleting Wazuh certificates
- `git reset --hard`
- disabling TLS validation on external traffic
- replacing all passwords without updating dependent hashes/configuration

These actions can destroy evidence or create a larger outage.

Next: [[17 - Production Hardening]]

