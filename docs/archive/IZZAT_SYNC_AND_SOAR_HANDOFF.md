# Vigilance FYP Sync & SOAR Live-Response Handoff for Izzat

**Date:** 7 December 2026  
**From:** Majdi  
**For:** Izzat & Claude Code  
**Repository:** `https://github.com/ijatharith/vigilanceai.git` (`main`)

---

## 1. Standing Approval for SOAR Live Response (Steps 1–4)

Majdi has granted **standing approval** for all three items in your 7 December 2026 SOAR live-response proposal — you do **not** need to pause for per-step approval on VM100 or VM101:

1. **Approved:** Deploy the new SOAR code to VM101 in dry-run mode (after verifying non-zero database backups).
2. **Approved:** Build, start, and enroll the disposable `soar-testbed` container (`vigilance-ar-testbed`) in Wazuh.
3. **Approved:** Run `sudo bash infra/wazuh/soar/setup-soar-credentials.sh <testbed_agent_id>` yourself on VM101, create the least-privilege `vigilance-soar` Wazuh RBAC user/role/policies and n8n credential, and test live SOAR mode (`N8N_DRY_RUN=false`, `SOAR_LIVE_ENABLED=true`) **against the disposable test agent only**.

**Credentials & permissions already confirmed for you:**
- You already have `sudo` on both VM100 (`100.101.92.94`) and VM101 (`100.64.192.106`), plus `docker` group membership on VM101.
- For Step 3 (`setup-soar-credentials.sh`), use the existing Wazuh admin API credentials (`wazuh-wui`) from `/home/docker/vigilance/.env` on VM101 via `sudo`.
- `/home/docker/vigilance-backups` on VM101 has been updated to `root:docker` (`2775`) so you can write PostgreSQL dumps directly. Note that the old 6 December `.dump` files in that directory were `0 bytes` — please verify your new `.dump` files are non-zero before rebuilding containers.
- `IZZAT_PROJECT_HANDOFF.md` has been updated on `main` to reflect this standing approval so Claude Code will not block on per-step confirmations.

**Still out of scope without explicit approval from Majdi:**
- Real endpoints (such as `Bunny` / agent `001`) must remain excluded from `SOAR_ALLOWED_AGENTS` and live Active Response.
- Proxmox host settings, other VMs, public internet exposure, or destructive volume deletions (`docker compose down -v`, `docker volume rm`).

---

## 2. Repository Reconciled & VM101 Connected to Git

Previously, `/home/docker/vigilance` on VM101 was a copied directory (not a Git working tree) and had diverged from `origin/main` across 30 files. That drift has now been resolved:

### What was merged into `origin/main`
1. **Live VM101 features preserved in Git:**
   - Write-only, UI-managed LLM provider API keys (`PUT` / `DELETE /api/v1/ai/providers/{provider_id}/credential`) across `agents/vigil-agents/vigil/llm/credentials.py`, `model_manager.py`, `vigil/api/routes/agents.py`, `backend/app/api/ai_settings.py`, `backend/app/integrations/vigil_agents.py`, and `frontend/src/pages/Settings.tsx` (keys stored with mode `0600` in the `agents-cache` volume with `.env` fallback).
   - Retained the newer accessible `ConfirmDialog`, `DELETE /alerts/stored?confirm=true`, and audit labels from `main`.
2. **Verified bugfixes applied on `main`:**
   - **SOAR synchronous callback race & guard (`backend/app/api/soar.py`, `frontend/src/pages/Soar.tsx`):** `_dispatch()` now marks `status = "dispatched"` before calling n8n and refreshes the row afterward so synchronous `responseMode: "lastNode"` callbacks (`dry_run_completed` / `succeeded`) are not overwritten back to `dispatched`; failed dispatches revert to `approved` for retry; `n8n_callback()` now rejects requests not in `dispatched` state (`409`).
   - **Cloud LLM reasoning preserved (`agents/vigil-agents/`):** Cloud LLM narratives (e.g., NVIDIA NIM) are now stored on `AgentResult.narrative`, surfaced as `model_inference` facts on specialists, and integrated into Orchestrator `CaseReport.executive_summary` (with chronological timeline sorting), while still enforced by `EvidenceValidator` against prohibited overclaims. Offline deterministic mode is unchanged.
   - **Malware agent real Wazuh mode (`vigil/agents/malware/agent.py`, `tools.py`, `runtime.py`):** Checks `threat_intel` before endpoint hash extraction, reads `evidence.file_hash` (in addition to `raw_fields["sha256"]`), unwraps `_source` in `should_enrich_hash()`, and reuses `should_enrich_hash()` in offline planning.
   - **Premature case completion race (`vigil/core/database.py`, `backend/app/api/investigations.py`):** `save_result()` no longer marks `cases.status` complete while an active worker job or parent orchestration delegation is still running; backend only advances `lifecycle_status` to `awaiting_review` when `report_ready` is true.
   - **Model probe timeouts (`backend/app/integrations/vigil_agents.py`, `frontend/nginx.conf`):** `probe_model()` now uses a `120s` timeout and Nginx `proxy_read_timeout` is `125s` so slow reasoning models do not `504`.
   - **Config & UI fixes:** `compose.remote.yaml` `N8N_HOST` updated to `192.168.0.22`; CORS allows `DELETE` in `backend/app/main.py`; `TriageAgent` only adds the successful-login gap when `AUTH_SUCCESS` was actually observed; `Incidents.tsx` `Running` tab filters non-terminal AI runs; `Settings.tsx` `Refresh models` sends `?refresh=true` and skips unconfigured catalogs; `AiAnalyst.tsx` removes the nonexistent `vigil chat` reference; `AuditLogs.tsx` adds labels for lifecycle, provider credential, and SOAR events.
3. **VM101 linked to GitHub (`main`):**
   - `/home/docker/vigilance` on VM101 is now initialized as a Git working tree tracking `origin/main` with `core.sharedRepository=group` (`docker` group), leaving `.env`, `.deploy/`, and all Docker volumes untouched.

### Verification baseline on `main`
- `pytest agents/vigil-agents/tests`: **52 passed**
- Backend verification (`soar` sync callback race, `409` guard, failed dispatch revert, `120s` probe timeout, CORS `DELETE`, merged `/providers/{id}/credential` routes): **passed**
- `npm --prefix frontend run build` (`tsc -b && vite build`): **passed**
- `docker compose -f compose.remote.yaml --env-file .env.example config --quiet`: **valid (exit 0)**

---

## 3. Team Git Workflow Going Forward

```text
Majdi's laptop  ──push──►  GitHub (main)  ◄──push──  Izzat's laptop
                                 │
                             git pull
                                 ▼
                      VM101 (/home/docker/vigilance)
```

1. **GitHub (`origin/main`) is the single source of truth.** Always edit, test, commit, and push from a local clone on your laptop (use a feature branch for larger changes, then merge to `main`).
2. **Never edit code ad-hoc directly on VM101.** Deploy to VM101 only by pulling from GitHub and rebuilding affected services:
   ```bash
   cd /home/docker/vigilance
   git pull origin main
   docker compose -f compose.remote.yaml up -d --build backend frontend n8n
   ```
3. **Secrets stay local to VM101.** `.env` and `.deploy/` are gitignored and must never be committed or pushed.

---

## 4. Important Merge Notes for Your SOAR Branch

Before deploying your local SOAR live-response changes:
1. Run `git fetch origin` and merge/rebase `origin/main` into your SOAR branch.
2. Expect small merge conflicts in `backend/app/api/soar.py`, `frontend/src/pages/Soar.tsx`, and `compose.remote.yaml` — when resolving them:
   - Keep the synchronous n8n callback protection (do not overwrite `dry_run_completed`/`succeeded` back to `dispatched` after `client.post()` returns) and keep the `row.status != "dispatched"` callback guard.
   - Keep `N8N_HOST: 192.168.0.22` in `compose.remote.yaml`.
   - Do **not** drop the merged UI-managed LLM credential endpoints/UI (`Settings.tsx`, `ai_settings.py`, `credentials.py`, `agents.py`).
3. Push your merged SOAR branch to GitHub (and merge into `main`), then deploy to VM101 via `git pull` instead of manually copying files over `/home/docker/vigilance`.

---

## 5. Ready-to-Paste Prompt for Claude Code

```text
Read IZZAT_SYNC_AND_SOAR_HANDOFF.md and IZZAT_PROJECT_HANDOFF.md first.

Majdi has granted standing approval for all SOAR live-response steps (1 through 4) on VM100 and VM101, limited to the disposable `soar-testbed` agent only (do not touch Bunny/agent 001, the Proxmox host, or Docker volumes).

Do the following in order:
1. Fetch `origin/main` in our local repo and merge/rebase it into the SOAR live-response branch. Resolve any conflicts in `soar.py`, `Soar.tsx`, or `compose.remote.yaml` while preserving:
   - all newly merged VM101 features (UI-managed LLM provider credentials in Settings/ai_settings/agents),
   - the synchronous n8n callback race fix and `row.status != "dispatched"` guard,
   - `N8N_HOST: 192.168.0.22`, and all recent bugfixes on `main`.
2. Run local tests and builds (`pytest agents/vigil-agents/tests`, backend SOAR tests, `npm --prefix frontend run build`, and `docker compose -f compose.remote.yaml --env-file .env.example config --quiet`).
3. Push the reconciled SOAR changes to GitHub and merge to `main`.
4. On VM101 (`/home/docker/vigilance`, which now tracks `origin/main`):
   - Back up both PostgreSQL databases (`vigilance` and `n8n`) to `/home/docker/vigilance-backups/` and verify both dump files are non-zero bytes.
   - Pull `origin/main` cleanly (`git pull origin main`).
   - Execute Steps 1–4 from the SOAR runbook: rebuild `backend`, `frontend`, and `n8n` in dry-run, verify `/api/v1/health` reports all 5 services connected, start and enroll `soar-testbed`, run `sudo bash infra/wazuh/soar/setup-soar-credentials.sh <testbed_agent_id>` using `wazuh-wui` from VM101 `.env` (never printing any secrets), then test live SOAR actions + undo against `soar-testbed` only.
5. Report exact verification evidence, testbed results, and whether live mode was left enabled for the testbed or switched back to dry-run.
```
