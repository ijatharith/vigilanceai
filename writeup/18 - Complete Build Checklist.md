---
title: Complete Build Checklist
tags: [vigilance, checklist, setup, verification]
status: current
updated: 2026-11-10
---

# Complete Build Checklist

> [!abstract] Purpose
> Use this as the one-page checklist when building Vigilance from a clean Windows computer.

## A. Prepare Windows

- [ ] Enable hardware virtualization in BIOS/UEFI.
- [ ] Install/update WSL2.
- [ ] Install Docker Desktop with Linux containers.
- [ ] Give Docker enough memory and disk.
- [ ] Set `vm.max_map_count=262144`.
- [ ] Install Git.
- [ ] Check required ports.

See [[03 - Preparation and Requirements]].

## B. Get the project

```powershell
Set-Location 'C:\Users\majdi'
git clone https://github.com/ijatharith/vigilanceai.git
Set-Location 'C:\Users\majdi\vigilanceai'
```

- [ ] Confirm `compose.yaml` exists.
- [ ] Read `README.md`.
- [ ] Check `git status`.

## C. Configure secrets

```powershell
Copy-Item '.env.example' '.env'
notepad.exe .env
```

- [ ] Generate five unique random required secrets.
- [ ] Keep `N8N_DRY_RUN=true`.
- [ ] Leave cloud keys empty if not ready.
- [ ] Leave VirusTotal empty if not ready.
- [ ] Confirm `.env` is ignored by Git.

See [[05 - Environment Variables and Secrets]].

## D. Validate and start

```powershell
docker compose config --quiet
docker compose up --build -d
docker compose ps -a
```

- [ ] Wait for application health checks.
- [ ] Confirm `wazuh-certs` exited with code 0.
- [ ] Confirm no persistent service is crash-looping.

## E. Verify health

```powershell
curl.exe http://127.0.0.1:8080/api/v1/health
```

- [ ] Overall health is healthy.
- [ ] Database connected.
- [ ] Wazuh Manager connected.
- [ ] Wazuh Indexer connected.
- [ ] Agent service connected.
- [ ] n8n connected and dry-run true.

## F. Complete first-run UI setup

- [ ] Open `http://localhost:8080`.
- [ ] Open `https://localhost:8443` and sign into Wazuh.
- [ ] Open `http://localhost:5678` and create the n8n owner.
- [ ] Confirm the n8n workflow is active.
- [ ] Open Settings in Vigilance and check integrations.

## G. Enroll endpoint devices

- [ ] Determine the server's LAN IP or DNS name.
- [ ] Permit trusted endpoint traffic on TCP 1514 and 1515.
- [ ] Use Wazuh Dashboard **Deploy new agent**.
- [ ] Install the agent as Administrator/root.
- [ ] Start the agent service.
- [ ] Confirm it is active in Wazuh and visible in Vigilance.

See [[08 - Wazuh and Endpoint Enrollment]].

## H. Configure optional cloud intelligence

- [ ] Create a provider key with a budget limit.
- [ ] Put the key in `.env`, not the browser.
- [ ] Recreate agent API and worker.
- [ ] Select a model for each agent in Settings.
- [ ] Run the tool-calling capability probe.
- [ ] Test on controlled alerts.
- [ ] Optionally add a VirusTotal key after reviewing license and quota rules.

## I. Test the full safe workflow

- [ ] Sync a harmless lab alert.
- [ ] Start an investigation.
- [ ] Confirm report evidence links.
- [ ] Record analyst review.
- [ ] Resolve with a disposition and explanation.
- [ ] Create a response request.
- [ ] Approve it.
- [ ] Confirm `dry_run_completed`.
- [ ] Confirm no endpoint was changed.
- [ ] Review the audit trail.

## J. Establish operations

- [ ] Create encrypted secret backup.
- [ ] Back up PostgreSQL databases.
- [ ] Plan Wazuh snapshots and retention.
- [ ] Record working image versions.
- [ ] Schedule health and disk checks.
- [ ] Test restoration.
- [ ] Read [[17 - Production Hardening]] before network exposure.

## Final definition of done

The project is complete for a local lab when:

- every persistent container runs;
- integrated health is healthy;
- at least one endpoint is enrolled;
- Wazuh alerts can be synced;
- an investigation finishes with evidence;
- the website supports review and lifecycle handling;
- n8n completes an approved dry run;
- backups and recovery steps are understood;
- cloud keys remain optional and protected.

Return to [[00 - START HERE - Current Vigilance System]].

