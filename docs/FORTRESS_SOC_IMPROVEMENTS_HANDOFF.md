# Vigilance Fortress — SOC Investigation Improvements Handoff

- **Branch:** `feat/fortress-soc-improvements` (branched from `feat/fortress-cutover` @ `8f297a7`, pushed to `origin`)
- **Scope:** FYP 1 SSH brute-force investigation only (Wazuh strictly read-only, deterministic playbook, optional wording-only AI, human ownership & independent reviewer workflow)
- **Deployment Status:** **Pushed to GitHub (`6497042`) and deployed/verified on VM101 (`100.64.192.106`, [https://docker.tailfec4f0.ts.net/](https://docker.tailfec4f0.ts.net/)).**

---

## 1. Baseline Audit, Implemented Changes & Deferred Items

### Baseline on `8f297a7` (before edits)
- `backend\.venv\Scripts\python.exe -m pytest backend/tests -q` → `73 passed, 3 warnings in 7.03s`
- `node --test frontend/tests/presentation.test.mjs` → `5 pass, 0 fail`
- `npm --prefix frontend run build` → `built in 488ms` (`dist/assets/siege-qEt0kDr8.js 67.99 kB`, `siege-BGRRUdFs.css 11.62 kB`)
- Existing `backend/app/siege/` already had read-only Wazuh polling, `linked_access`, deterministic `draft_for()`, optimistic concurrency (`version`/`evidence_version`), ownership & independent reviewer checks, and demo fixtures. Gaps were: no automatic background context retrieval before claim, no Snapshot summary/preliminary assessment before claim, no structured disposition separate from workflow status, and client-side-only active/review filtering without backend sort/pagination/filters.

### Implemented Changes
1. **P0-1 — Automatic preliminary context retrieval (`collect.py`, `store.py`, `api.py`)**
   - Added `ContextCoordinator` (coalesced per `case_id`, `max_concurrent=2`, exponential backoff from `15s` capped at `120s`, `max_retries=3`, backoff reset when a fresh detection touches a case).
   - Wired `poll(sessions, coordinator)` to schedule newly touched active cases and bounded retries for `coverage == "not_checked"` active non-synthetic cases.
   - Strictly offline background preparation: never invokes `playbook.enhance`, never assigns ownership, never changes status, never creates a human-owned draft.
   - Revalidates `case.version` under lock before applying results; discards stale results and skips `Approved`/`Resolved` and synthetic cases in background mode.
   - Tracks `context_attempted` separately from `context_checked` (`indexed_window`, `partial`, `fixture` only). Transient `unavailable` errors do not wipe prior `context_checked` and do not bump `evidence_version`.
   - No-change repeat refreshes do not increment `version` or `evidence_version` (drafts remain valid).
2. **P0-2 — Evidence-driven Investigation Snapshot (`store.py`, `playbook.py`, `main.jsx`, `siege.css`)**
   - Extended `case_view()` with `successes`, `coverage`, `context_state`, `context_checked`, `context_attempted`, `priority_reason`, `draft_stale`, `preliminary_assessment`, and (detail view) `preliminary`, `disposition_reason`, `handoff_note`, `reviewer`.
   - Guarded `draft_for()` against missing `detection` records (avoids `StopIteration`).
   - Extended the Overview panel (`Why this case opened`) with separate `Wazuh severity` vs `Fortress priority`, `priority_reason`, `Owner`, `Observed window`, `Correlation alerts`, `Auth context` (showing `Not checked` / `Identity missing` rather than misleading zeros), `Coverage`, `Post-login activity: Not checked`, separate `Last context check` / `Last attempt`, and explicit coverage/stale badges & notices.
   - Displays the read-only **Preliminary assessment** card (with clickable citation chips to the `Evidence` tab) even before `Claim case`. Replaced by the single working/submitted draft card once drafted to avoid duplicate assessment headings.
3. **P0-3 — Structured case disposition & review (`playbook.py`, `store.py`, `api.py`, `main.jsx`, `siege.css`)**
   - Added `DISPOSITIONS` enum map: `suspected_attempt`, `possible_compromise`, `benign_activity`, `false_positive`, `insufficient_evidence`.
   - Stored inside the existing `draft`/`submitted` JSON objects (no new table required).
   - Analyst must explicitly select a disposition and provide a non-empty justification before submission; `possible_compromise` additionally requires an escalation `handoff_note` and displays a non-containment notice.
   - Enforced server-side on `POST /cases/{case_id}/submit` (`422` on missing/invalid fields); logs `disposition` and `disposition_label` in `Activity.detail`.
   - Preserves analyst-entered disposition fields if a draft is regenerated after refresh/revision; never auto-selects on fresh drafts.
   - Legacy records without a recorded disposition remain readable and display `Not recorded (legacy case)` without backfilling fabricated values.
   - Added `Investigation outcome` card in Reviewer and Resolved detail views showing disposition badge, justification, hand-off note, non-containment warning (when `possible_compromise`), owner, and reviewer.
4. **P1 — Professional case queue (`api.py`, `main.jsx`, `siege.css`)**
   - Extended `GET /api/siege/cases` with backend SQL filters (`priority`, `status`, `endpoint`, `ownership=assigned|unassigned|mine`), `sort=recent|priority`, and `limit`/`offset` pagination returning `total`, `offset`, `next_offset`, `cases`, `endpoints`.
   - Upgraded the `Cases` dialog with filter/sort bar, `Reset`, `Previous`/`Next` pagination (`25` per page), owner name, coverage pill, disposition badge in Case history, and explicit loading/empty/error states (with `Retry`).
   - Added `htmlFor`/`id` label associations on disposition and queue `<select>` controls for screen-reader and Playwright exact-label accessibility.

### Explicitly Deferred (FYP 2 Backlog)
- Report export, asset criticality scoring, cross-use-case historical correlation, additional attack types, SOAR/autonomous blocking, extra agents, and any cloud LLM invocation from background context refresh.

---

## 2. Changed Files & Schema Migration

### Modified / Added Files
- Backend: `backend/app/siege/playbook.py`, `backend/app/siege/store.py`, `backend/app/siege/collect.py`, `backend/app/siege/api.py`
- Frontend: `frontend/src/siege/main.jsx`, `frontend/src/siege/siege.css` (`scene.js` untouched)
- Tests: `backend/tests/test_siege_workflow.py`, `frontend/tests/siege-flow.browser.cjs`
- Docs & Screenshots: `docs/FORTRESS_SOC_IMPROVEMENTS_HANDOFF.md`, `docs/VIGILANCE_FORTRESS_COMPLETE_REFERENCE.md`, `docs/screenshots/01..05-*.png`
- Preserved untouched: 4 pre-existing modified `agents/vigil-agents/...` files and 2 pre-existing untracked root handoff markdown files.

### Schema Change (Additive & Nullable)
Only two nullable columns were added to `siege_cases`, applied idempotently at startup via `ensure_schema(engine)`:
- `context_checked VARCHAR(32) NULL`
- `context_attempted VARCHAR(32) NULL`

Structured disposition (`disposition`, `disposition_label`, `disposition_reason`, `handoff_note`) lives in the existing JSON columns `siege_cases.draft` and `siege_cases.submitted` (zero migration).

#### Upgrade SQL (PostgreSQL / SQLite)
```sql
ALTER TABLE siege_cases ADD COLUMN context_checked VARCHAR(32);
ALTER TABLE siege_cases ADD COLUMN context_attempted VARCHAR(32);
```

#### Rollback SQL (PostgreSQL 14+ / SQLite 3.35+)
```sql
ALTER TABLE siege_cases DROP COLUMN context_checked;
ALTER TABLE siege_cases DROP COLUMN context_attempted;
```
*(No existing rows, tables, or volumes are dropped or rewritten.)*

---

## 3. Executed Verification & Build Results

All checks below were **executed locally** against disposable SQLite databases and mocked read-only Wazuh context fixtures (no real SSH attacks, no VM101 changes, no cloud LLM calls):

| Command | Result |
| --- | --- |
| `backend\.venv\Scripts\python.exe -m pytest backend/tests -q` | **80 passed, 5 warnings in 7.09s** (up from 73 baseline) |
| `node --test frontend/tests/presentation.test.mjs` | **5 pass, 0 fail** |
| `npm --prefix frontend run build` | **Built in 406ms** (`dist/siege.html 0.48 kB`, `siege-B54AzKp5.css 13.04 kB`, `siege-fN9T5-Ne.js 78.65 kB`) |
| `capture_soc_demo.cjs` (Playwright, `chromium-1255`, two contexts, desktop + mobile resize + Escape) | **PASS — 5 screenshots captured, 0 page errors** |
| `frontend/tests/siege-flow.browser.cjs` (Playwright, `chromium-1255`, full analyst → reviewer → history + Priority filter) | **PASS — `Fortress rendered, edited draft persisted, two-person review completed and case archived.`** |

### Section 8 Matrix Coverage
| Test Requirement | Status | Evidence |
| --- | --- | --- |
| New case with sufficient context → preliminary assessment without claim | Executed (PASS) | `test_automatic_context_preliminary_assessment_and_deduplication`, `01-auto-context-snapshot.png` |
| Repeated/duplicate evidence | Executed (PASS) | `test_ingest_deduplicates_and_keeps_context_separate`, `test_automatic_context_preliminary_assessment_and_deduplication` |
| Linked successful login fixture | Executed (PASS) | `test_automatic_context_preliminary_assessment_and_deduplication`, `01-auto-context-snapshot.png`, `02-evidence-priority-reason.png` |
| Missing identity or partial context | Executed (PASS) | `test_context_states_backoff_stale_discard_and_resolved_protection`, `test_draft_for_handles_missing_detection_record` |
| Unavailable source / bounded retry & cooldown | Executed (PASS) | `test_context_states_backoff_stale_discard_and_resolved_protection` |
| Concurrent update / stale background discard & resolved protection | Executed (PASS) | `test_context_states_backoff_stale_discard_and_resolved_protection` |
| Freshness (material change invalidates; no-change repeat does not) | Executed (PASS) | `test_automatic_context_preliminary_assessment_and_deduplication`, `test_stale_draft_blocked_and_disposition_validation_and_legacy` |
| Invalid / absent disposition (`422`) | Executed (PASS) | `test_stale_draft_blocked_and_disposition_validation_and_legacy` |
| Independent review & self-approval rejection (`403`) | Executed (PASS) | `test_two_person_case_workflow`, `test_admin_can_invite_second_admin_and_cross_review`, `siege-flow.browser.cjs` |
| Legacy cases (`Not recorded (legacy case)`) | Executed (PASS) | `test_stale_draft_blocked_and_disposition_validation_and_legacy`, `05-resolved-history-queue.png` |
| Privacy (no cloud AI from background context retrieval) | Executed (PASS) | `test_automatic_context_preliminary_assessment_and_deduplication`, `test_poll_schedules_context_coordinator_without_cloud_ai` |
| Frontend workflow + Queue filter/sort/pagination | Executed (PASS) | `test_case_queue_filters_sorts_and_paginates_on_backend`, `siege-flow.browser.cjs`, `capture_soc_demo.cjs` |
| Build, responsive viewport, keyboard Escape, reduced motion | Executed (PASS) | `npm --prefix frontend run build`, `capture_soc_demo.cjs` (`390x844` + `Escape`, `reducedMotion: "reduce"`) |
| Live VM101 PostgreSQL migration & HTTPS health check | **Executed (PASS)** | `context_checked` & `context_attempted` (`varchar(32)`) added; zero row loss; `backend` & `frontend` `healthy`; `https://docker.tailfec4f0.ts.net/` serves `siege-fN9T5-Ne.js` & `siege-B54AzKp5.css` |
| Live Wazuh delayed-index / real-host SSH test after deploy | Not executed | Verified via mocked unit/integration tests only; avoid real attacks during automated checks |

### Verified VM101 Deployment Record (2026-12-22)
- **GitHub push:** `origin/feat/fortress-soc-improvements` verified at `6497042fcb3eadc71129b79243ae9a346d1cd57d` (`main` and `feat/fortress-cutover` untouched).
- **Pre-deploy backups (`/home/docker/backups/fortress-soc-20261222/`, `chmod 700/600`):**
  - `siege-pre-soc.sql` (`16,519` bytes, SHA-256 `9f41177fce8d23607422682601c82a891cf9a23ed2e1a70609575c5bd5a92de5`)
  - `files-8f297a7/` containing copies of all 6 previous remote files for instant rollback.
- **Deployed files (6 files, LF normalized, SHA-256 matched):**
  - `backend/app/siege/playbook.py` (`93e4416e44e9`), `store.py` (`b8ee450ee943`), `collect.py` (`cad9777487f6`), `api.py` (`a759dc218178`)
  - `frontend/src/siege/main.jsx` (`5416f1fe425d`), `siege.css` (`b6d8bc3f75da`)
- **Containers (only `backend` and `frontend` rebuilt, `BUILD_RC: 0`):**
  - `vigilance-siege-backend-1`: `healthy` (4s, clean startup logs, zero tracebacks)
  - `vigilance-siege-frontend-1`: `healthy` (0s)
  - `vigilance-siege-postgres-1`: `healthy` (untouched, up 17h)
  - `vigilance-siege-tunnel-1`: running (untouched, up 17h)
- **PostgreSQL verification:**
  - Columns added: `context_attempted character varying(32)`, `context_checked character varying(32)`.
  - Row counts pre == post (zero loss): `siege_members=3`, `siege_endpoints=3`, `siege_cases=1`, `siege_evidence=12`, `siege_activity=5`.
- **HTTPS checks via Tailscale Serve:**
  - `GET https://docker.tailfec4f0.ts.net/api/siege/health` → `HTTP 200` (`{"status":"ok","monitor":"connected",...}`)
  - `GET https://docker.tailfec4f0.ts.net/api/siege/cases` → `HTTP 401`
  - `GET https://docker.tailfec4f0.ts.net/` → `HTTP 200` (`assets/siege-fN9T5-Ne.js`, `assets/siege-B54AzKp5.css`)

### Known Limitations & Warnings
- Pytest emits 1 pre-existing `StarletteDeprecationWarning` (`httpx` vs `httpx2`) and 4 `SADeprecationWarning`s from `mode=memory&cache=shared&uri=true` SQLite test URLs.
- `ContextCoordinator` runs in-memory inside the single backend process; pending retries reset on container restart (acceptable for single-replica FYP 1 deployment).
- Post-login activity remains explicitly `Not checked` (FYP 1 scope boundary).
- Visual screenshot `04-independent-review.png` is scrolled to the `Reviewer decision` panel; the `Investigation outcome` card renders at the top of the same panel and was verified by Playwright assertions (`getByText("Investigation outcome").waitFor()` and `getByText("Possible compromise — escalate")`).

---

## 4. Sanitized Local Synthetic Screenshots

All screenshots use RFC 5737 documentation IPs (`192.0.2.x`), synthetic endpoint names (`lab-gateway-01`, `lab-legacy-01`), synthetic accounts (`ops-lab`, `legacy-ops`), and disposable member names (`Analyst A`, `Reviewer B`):

1. [01-auto-context-snapshot.png](screenshots/01-auto-context-snapshot.png) — Unclaimed case with automatic `Indexed window checked` context, Investigation Snapshot (`Wazuh severity` vs `Fortress priority`, `Post-login activity: Not checked`), and read-only `Possible successful access` preliminary assessment.
2. [02-evidence-priority-reason.png](screenshots/02-evidence-priority-reason.png) — Clicking a preliminary citation chip navigates straight to `Evidence` and highlights `success · 22f28d65` (`Rule 5715 · L3`).
3. [03-structured-disposition-draft.png](screenshots/03-structured-disposition-draft.png) — Analyst working draft with `Possible compromise — escalate`, justification, non-containment warning, and escalation hand-off note.
4. [04-independent-review.png](screenshots/04-independent-review.png) — Separate Reviewer session (`Awaiting Review`, caged dragon) viewing cited draft and `Reviewer decision` panel.
5. [05-resolved-history-queue.png](screenshots/05-resolved-history-queue.png) — `Case history` queue with filter/sort bar, pagination footer (`1–2 of 2`), resolved `Possible compromise — escalate` outcome, and legacy `Not recorded (legacy case)` badge.

---

## 5. Measured Interaction Count (Before vs After on Same Synthetic Scenario)

Scenario: **Unclaimed SSH brute-force case with linked authentication success** (`lab-gateway-01`, 1 detection + 6 failures + 1 success). Metric: user clicks/actions required to obtain **both** the preliminary assessment and evidence-based priority reason from the Fortress map.

| Version | Steps Required | Actions (Clicks) | Mutates Ownership? |
| --- | --- | ---: | --- |
| **Before (`8f297a7`)** | (1) Open case → (2) `Claim case` → (3) `Investigate with AI` (wait for async job) → (4) Switch to `Evidence` tab to verify linked success | **4 clicks** (+ async wait) | Yes (must claim before drafting/refreshing) |
| **After (`feat/fortress-soc-improvements`)** | (1) Open case (Overview immediately displays `priority_reason`, `Wazuh severity` vs `Fortress priority`, coverage, counts, `Post-login activity: Not checked`, preliminary assessment & citations) | **1 click** (0 waits) | No (read-only triage) |

*(Note: This counts UI interactions on one controlled synthetic scenario only; it does not claim measured effectiveness with real SOC analysts.)*

---

## 6. Two-Member Synthetic Demonstration Sequence

1. **Analyst session (Browser 1, Admin/Analyst):** Open Fortress → **Team & setup** → **Invite reviewer** → copy link privately to Member 2.
2. **Reviewer session (Browser 2, Reviewer):** Open invite link and join as separate reviewer.
3. **Triage before claiming (Analyst):** Click **Team & setup → Add Critical demo case** (or open a mocked qualifying case). Point out `Wazuh severity: High · L10` vs `Fortress priority: Critical`, `priority_reason`, `Post-login activity: Not checked`, and the read-only **Preliminary assessment** with clickable citation chips — all before claiming.
4. **Investigate & dispose (Analyst):** Click **Claim case** → **Investigate with AI** → edit summary if needed → select **Possible compromise — escalate**, enter justification & escalation hand-off note → **Save draft** → **Submit for review**.
5. **Independent review (Reviewer):** Click **Review queue** → open the `Awaiting Review` case → inspect **Investigation outcome**, cited observations, and limits → enter **Reason** → **Approve draft** → enter closing **Reason** → **Close & resolve**.
6. **History & queue (Either member):** Open **Cases → Case history** → filter by **Priority: Critical** and note the recorded disposition (and `Not recorded (legacy case)` for older rows).

---

## 7. Rollback Path

- **Local Git rollback:** `git checkout feat/fortress-cutover` (returns immediately to `8f297a7`).
- **If later deployed to VM101:** Back up PostgreSQL first, apply additive `ensure_schema` columns automatically on boot. To roll back, switch image/compose back to `8f297a7` (existing nullable columns are ignored safely) and optionally run the Rollback SQL in Section 2.
