---
title: Operations, Backup and Updates
tags: [vigilance, operations, backup, restore, updates]
status: current
updated: 2026-11-10
---

# Operations, Backup and Updates

> [!abstract] Goal
> Run the platform safely after installation, preserve important data and update deliberately.

## Daily checks

```powershell
Set-Location 'C:\Users\majdi\vigilanceai'
docker compose ps -a
curl.exe http://127.0.0.1:8080/api/v1/health
```

Then check:

- disconnected Wazuh agents;
- investigations stuck in active states;
- cases awaiting review;
- failed n8n requests;
- disk space;
- provider budget and quota warnings.

## Start and stop

Stop processes but preserve containers and volumes:

```powershell
docker compose stop
```

Start them:

```powershell
docker compose start
```

Recreate containers while retaining volumes:

```powershell
docker compose up -d
```

## View logs

All services:

```powershell
docker compose logs --since 30m
```

Follow one service:

```powershell
docker compose logs -f --tail 100 agents-worker
```

Limit log output when troubleshooting so important errors are not buried.

## Disk usage

```powershell
docker system df
docker volume ls
```

Wazuh indices and container images can grow significantly. Define retention before disk pressure becomes an emergency.

## What must be backed up

| Item | Why |
| --- | --- |
| Repository and local code changes | Application source and configuration |
| `.env` in a secure secret backup | Required passwords and tokens |
| PostgreSQL `vigilance` database | Alerts, cases, audit, agent evidence and reports |
| PostgreSQL `n8n` database | Workflows, executions and n8n users |
| n8n named volume | Instance keys and persistent n8n state |
| Wazuh Indexer data | Source security history |
| Wazuh Manager volumes | Enrollment keys, configuration, queues and logs |
| Wazuh certificates | Internal TLS trust |

Never store an unencrypted `.env` in a public or shared backup.

## PostgreSQL logical backup

Create a protected backup folder first:

```powershell
New-Item -ItemType Directory -Force -Path 'C:\Users\majdi\vigilance-backups' | Out-Null
```

Back up both databases:

```powershell
docker compose exec -T postgres pg_dump -U vigilance -Fc vigilance > 'C:\Users\majdi\vigilance-backups\vigilance.dump'
docker compose exec -T postgres pg_dump -U vigilance -Fc n8n > 'C:\Users\majdi\vigilance-backups\n8n.dump'
```

Check that both files are non-empty:

```powershell
Get-Item 'C:\Users\majdi\vigilance-backups\*.dump' | Select-Object Name,Length,LastWriteTime
```

Test restoration on a separate disposable environment. A backup that has never been restored is not yet proven.

## Wazuh data backup

For serious deployments, use supported Wazuh/OpenSearch snapshot and restore procedures with a snapshot repository. A raw Docker-volume copy should only be taken while relevant services are stopped and should be tested before being trusted.

## Safe update process

1. Read release notes for Docker images and application dependencies.
2. Confirm the repository has no unreviewed changes.
3. Back up PostgreSQL, n8n and Wazuh data.
4. Keep the currently working image versions recorded.
5. Update one subsystem at a time when possible.
6. Pull and build:

```powershell
docker compose pull
docker compose build --pull
docker compose up -d
```

7. Run every check in [[14 - Testing and Verification]].
8. Monitor logs and restart counts.
9. Roll back to the known image/configuration if verification fails.

Do not replace pinned Wazuh component versions independently. Manager, Indexer, Dashboard and agent compatibility must be reviewed together.

## Export n8n workflow changes

If you edit the workflow in n8n:

1. Export the workflow JSON.
2. Remove secrets and local-only IDs if needed.
3. Compare it with `infra/n8n/workflows/vigilance-response.json`.
4. Review the logic and authentication boundaries.
5. Replace the repository version only after review.
6. Recreate n8n and verify the imported workflow.

## Recovery priorities

1. Preserve source evidence and databases.
2. Restore Wazuh and PostgreSQL connectivity.
3. Restore backend and website.
4. Restore agent API and worker.
5. Restore n8n last because investigation does not depend on response automation.

Next: [[16 - Troubleshooting]]

