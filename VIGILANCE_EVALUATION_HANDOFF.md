# Vigilance AI — Technical Evidence Collection Handoff (Phase A Only)

**Audit Timestamp:** `2026-12-09 19:27+08:00` (`2026-12-09T11:27–11:32Z` runtime observations)  
**Scope Executed:** **Phase A — Read-Only Missing Technical Evidence Collection ONLY**  
**Phase B & Phase C Status:** **NOT STARTED** — No evaluation harness executed, no cloud LLM API calls made, no UI walkthrough experiments run, and zero live infrastructure, config, DB, or code modifications performed.

---

## 1. Current Revision & Runtime Reconciliation

| Environment / Ref | Observed Revision | Evidence Status | Notes |
|---|---|---|---|
| **Local `feat/fyp-stabilization` (`HEAD`)** | `1338fcd` (`1338fcd3e6b5cadc69cdd55939ad82f4e13d5b8f`) | `VERIFIED` (source) | Clean against tracked files; **not pushed or merged**. |
| **Cached `origin/main`** | `a5aa90b` | `VERIFIED` (local git) | Upstream base for `feat/fyp-stabilization`. |
| **Local `main`** | `1570d19` | `VERIFIED` (local git) | Untouched. |
| **Live VM101 (`/home/docker/vigilance`)** | `32beb11` | `VERIFIED` (read-only runtime) | 8/8 containers active and healthy; no changes applied. |

---

## 2. Per-Agent Provider, Model & Runtime Configuration

### 2.1 Defaults vs. Live VM101 Effective Settings

| Agent (`agent_id`) | Source Default (`vigil/core/database.py` `get_assignment`) | Live VM101 Provider (`GET /api/v1/ai/agents`, `2026-12-09T11:28:18Z`) | Live VM101 Model ID | Stored Probe Capability | Tool Cap (`max_tool_calls`) | Status |
|---|---|---|---|---|---|---|
| `orchestrator` | `offline` / `deterministic-readonly-v1` | `nvidia` | `nvidia/nemotron-3-ultra-550b-a55b` | `None` (unverified in DB) | `3` | `VERIFIED` |
| `triage` | `offline` / `deterministic-readonly-v1` | `nvidia` | `nvidia/nemotron-3.5-lightning-30b-a3b` | `None` | `5` | `VERIFIED` |
| `malware` | `offline` / `deterministic-readonly-v1` | `nvidia` | `nvidia/nemotron-3.5-lightning-30b-a3b` | `None` | `5` | `VERIFIED` |
| `hunter` | `offline` / `deterministic-readonly-v1` | `nvidia` | `nvidia/nemotron-3.5-lightning-30b-a3b` | `None` | `5` | `VERIFIED` |

- **Provider Availability (`GET /api/v1/ai/providers` on VM101):** `nvidia`: `configured=True`; `deepseek`, `openai`, `openrouter`: `configured=False` (`VERIFIED`).
- **Evaluation Model Settings:** **Not selected yet** (awaiting Phase B operator approval for `(L, H)` candidate pair).

### 2.2 Inference, Context, Timeout, Retry & Fallback Mechanics (`VERIFIED` in source)
- **NVIDIA Adapter Settings (`vigil/llm/adapter.py` `nvidia_generation_settings()`):**
  - `stream=True` (SSE)
  - `temperature=1.0` (`VIGIL_NVIDIA_TEMPERATURE`, default `1.0`)
  - `top_p=0.95` (`VIGIL_NVIDIA_TOP_P`, default `0.95`)
  - `max_tokens=16384` (`VIGIL_NVIDIA_MAX_TOKENS`, clamped `256..65536`)
  - `chat_template_kwargs={"enable_thinking": True}` (`VIGIL_NVIDIA_THINKING`, default `True`)
- **Non-NVIDIA Providers (`adapter.py` `complete()`):** `openai` & `openrouter` send `temperature=0`, `stream=False`; `deepseek` omits `temperature`.
- **Seed Determinism:** **Not supported** (`seed` parameter is never included in outbound requests).
- **Runtime Loop Caps (`vigil/core/runtime.py` `AgentRuntime` & `vigil/core/settings.py`):**
  - `max_rounds=6` (clamped `1..12`), `max_calls_per_round=4` (clamped `1..8`), `max_context_chars=32,000` (clamped `4,000..100,000`).
  - `_tool_message()` truncates serialized tool responses to `16,000` chars.
  - Identical `(tool_name, arguments)` calls inside a run are suppressed (`status="duplicate"`).
- **Timeouts:**
  - NVIDIA SSE streaming: `idle_timeout=120.0s` (`VIGIL_LLM_IDLE_TIMEOUT`, clamped `10..600s`), `total_timeout=600.0s` (`VIGIL_LLM_TOTAL_TIMEOUT`, clamped `30..1800s`), `connect=8s`.
  - Non-NVIDIA HTTP POST: `45s` (`connect=8s`).
  - Backend probe endpoint (`vigil_agents.py`): `120.0s`; Nginx `/api/` proxy `read_timeout=125s`.
- **Retries & Fallback:**
  - **0 automatic retries** inside `OpenAICompatibleAdapter` on `429` rate limit, `5xx`, or timeouts; failures raise `ProviderInferenceError` (`adapter.py`).
  - Only coarse job-queue retries exist at the worker level (`worker_max_attempts=3`, `worker_lease_seconds=120`).
  - Deterministic offline mode (`_execute_offline()`) runs **only** when assigned provider is `"offline"` (`adapter_for()` returns `None`). Live cloud failures surface as errors instead of silently falling back to fake/offline findings.
- **Private Reasoning Hygiene:** `assemble_stream()` discards `reasoning_content` SSE deltas (`VERIFIED` in mock capture: `reasoning_leaked=False`).

---

## 3. Outbound LLM Request Trace & Cloud Data Boundary Analysis (`VERIFIED`)

### 3.1 Exact Serialization Path & Mock-Transport Capture
Traced from `vigil/agents/prompting.py`, `vigil/core/runtime.py` (`execute`, `_task_context`, `_tool_payload`, `_tool_message`), and `vigil/llm/adapter.py`, then verified by running an isolated synthetic two-round investigation through `httpx.MockTransport` (**zero network calls, `errors=[]`, `evidence_count=1`**):

- **Round 1 Outbound Payload (`POST https://integrate.api.nvidia.com/v1/chat/completions`):**
  - **Headers:** `authorization: Bearer [REDACTED]`, `accept: text/event-stream`, `content-type: application/json`.
  - **Parameters:** `model`, `tools` (JSON schema array of registered agent tools), `tool_choice: "auto"`, `temperature: 1.0`, `top_p: 0.95`, `max_tokens: 16384`, `chat_template_kwargs: {"enable_thinking": true}`, `stream: true`.
  - **`messages[0]` (`system`, 198 chars synthetic):** `<role>`, `<objective>`, `<case>`, `<operating_rules>`, `<workflow>`, `<skills>`, plus runtime suffix enforcing untrusted telemetry handling.
  - **`messages[1]` (`user`, 1,499 chars synthetic):** JSON dump of `_task_context()` containing **11 exact keys**:
    `alert_source`, `case_id`, `category`, `description`, `normalized_alert`, `observed_at`, `original_alert_data`, `purpose`, `source_alert_id`, `trusted_authorized_scope`, `verified_case_memory`.
- **Round 2 Outbound Payload (after tool execution):**
  - Appends `messages[2]` (`assistant` with `tool_calls`) and `messages[3]` (`role: "tool"`, `1,306` chars for 1 synthetic `EvidenceRecord`), containing `{"status": "completed", "error": null, "evidence_ids": [...], "result": [<EvidenceRecord JSON including raw_fields>]}`.

### 3.2 Fields Crossing the Cloud Boundary & Privacy Gap Assessment
| Field Class | Crosses Cloud Boundary? | Mechanism & Minimization Observation (`VERIFIED`) |
|---|---|---|
| Usernames, Hostnames, Agent IDs | **YES** | Included in `normalized_alert`, `trusted_authorized_scope`, and `EvidenceRecord` (`user`, `host`). |
| Source / Destination / Agent IPs | **YES** | Sent unmasked in `original_alert_data`, `normalized_alert`, `EvidenceRecord` (`source_ip`, `raw_fields`). |
| File Paths, File Hashes & Commands | **YES** | Sent in `normalized_alert`, `scope.indicators`, `EvidenceRecord.file_hash`, `raw_fields`. |
| Raw Telemetry / Log Lines | **YES** | Sent in `original_alert_data` (`description`, `full_log`) and `EvidenceRecord.raw_fields`. Only omitted if JSON length exceeds `max_context_chars` (`32,000`), or if tool JSON exceeds `16,000` chars. |
| Case / Alert / Evidence IDs & Memory | **YES** | Sent via `case_id`, `source_alert_id`, `evidence_id`, and `verified_case_memory[:20]`. |

- **Confirmed Privacy Finding:** Beyond size truncation (`32,000` / `16,000` chars), **there is NO PII, credential, hostname, or internal-IP redaction layer** before outbound cloud API calls. Submitting real production/endpoint telemetry to third-party hosted APIs therefore leaks raw hostnames/usernames/logs across the external boundary. For Phase B evaluation, **strictly synthetic fixtures must be used**.
- **Usage Telemetry Gap (`VERIFIED`):** Even when a provider includes SSE `usage` (`prompt_tokens`, `completion_tokens`, `total_tokens`), `assemble_stream()` ignores it (`hasattr(RuntimeResult, "usage") == False`), and `adapter.py` does not request `stream_options: {"include_usage": true}`. Exact per-call latency, HTTP request count, and token counts are **not recorded** in production outputs (`AgentResult` records only coarse `started_at`/`completed_at`, `rounds`, and `tool_calls`). Phase B will require an evaluation-only `httpx` wrapper to record exact token usage and per-call timing without changing production code.

---

## 4. NVIDIA Hosted API / Model Notices (`REPORTED` — Operator Verification Required)

- **Official Starting References Checked:** `https://build.nvidia.com/models` and `https://docs.api.nvidia.com/nim/docs/product`.
- **Reported Prototyping / Trial Tier Policies (`REPORTED` via web search):**
  - Free serverless API catalog endpoints (`integrate.api.nvidia.com`) operate under NVIDIA Technology Access / API Trial Terms of Use and NVIDIA Privacy Policy rather than enterprise zero-retention terms.
  - Default free/prototyping throughput is typically rate-limited (~40 RPM subject to shared infrastructure load, returning HTTP `429` on excess).
  - **No zero-retention / no-training guarantee applies to the free trial tier:** NVIDIA's hosted trial terms indicate user prompts and outputs may be logged/used to improve NVIDIA products and models, and explicitly prohibit submitting sensitive PII, financial, or regulated data (self-hosted NIM containers are required for zero external telemetry).
- **Unresolved Account Unknowns (`UNKNOWN`):** Exact effective policy revision date on the student's NVIDIA account, active credit/quota balance, and per-model RPM/availability for `nvidia/nemotron-3-ultra-550b-a55b` and `nvidia/nemotron-3.5-lightning-30b-a3b`. Operator must verify inside the account portal before approving Phase B cloud execution.

---

## 5. Hardware & Machine Resource Inventory (`VERIFIED` except where marked `UNKNOWN`)

| Machine / Node | CPU / OS | RAM (Total / Used / Free) | Disk / Storage Allocation vs. Actual | Notes & Headroom Assessment |
|---|---|---|---|---|
| **Developer Laptop** (read-only, Docker Desktop daemon **stopped**) | AMD Ryzen 7 7730U (8C / 16T), Windows 11 Home (`10.0.26300`) | `15.40 GB` total / `4.86 GB` free at snapshot | `C:`: `475.24 GB` total / `374.00 GB` used / `101.25 GB` free. WSL `Ubuntu` `ext4.vhdx`: `3.57 GB` actual size; `docker-desktop` VHDX actual/max cap: **`UNKNOWN`** without starting daemon (`Docker v29.9.3`). | Current `101.25 GB` free disk reflects current state only and does **not** prove historical disk pressure. |
| **VM101 — Vigilance Host** (`2026-12-09T11:27:43Z`, idle) | `2 vCPU` (Ubuntu Linux, up `12d 14h`, load `0.26, 0.21, 0.18`) | `7.3 GiB` total / `1.5 GiB` used / `5.8 GiB` available (`4.0 GiB` swap unused) | Root LV `/`: `48 GB` total / `19 GB` used / `27 GB` free (`41%`). Docker `system df`: Images `3.761 GB`, Containers `50.55 MB`, Volumes `89.3 MB`, Build Cache `2.943 GB`. | All 8 idle containers consume ~`775 MiB` combined (`n8n` `396.6 MiB`, `postgres` `96.6 MiB`, `agents-worker` `85.6 MiB`, `backend` `84.4 MiB`, `agents-api` `76.2 MiB`, `soar-testbed` `30.7 MiB`, `frontend` `3.4 MiB`, `wazuh-tunnel` `1.7 MiB`). Adequate capacity for scratch evaluation on laptop or VM101. |
| **VM100 — Wazuh Host** (`2026-12-09T11:27:47Z`, idle) | `2 vCPU` (Ubuntu Linux, up `12d 14h`, load `0.08, 0.10, 0.09`) | `15 GiB` total / `2.6 GiB` used / `12 GiB` available (`4.0 GiB` swap) | Root LV `/`: `48 GB` total / `27 GB` used / `20 GB` free (`58%`). | Stable idle baseline; healthy headroom. |
| **Proxmox Host Totals** | **`UNKNOWN`** | **`UNKNOWN`** | **`UNKNOWN`** | Proxmox host is explicitly out of authorized audit scope unless separately approved. |

*(Note: Observations reflect idle snapshots only; no claim is made that VM/Docker execution is universally faster than native local execution.)*

---

## 6. Access Boundary, TLS & Live SOAR Mode Snapshot (`2026-12-09T11:28:18Z`, Read-Only)

- **Network Bindings & Auth:** PostgreSQL (`:5432`), Backend (`:8000`), and `agents-api` (`:8100`) bind strictly to `127.0.0.1`; Frontend (`:8080`), n8n (`:5678`), and SSH (`:22`) bind to `0.0.0.0`. Vigilance app authentication is disabled (`auth.enabled=False`). Host `ufw` state and Tailscale ACLs remain **`UNKNOWN`** (require elevated host privileges / Tailscale console access).
- **TLS:** Manager and Indexer `verify_tls` remain `false` (Wazuh Manager cert `CN=wazuh.com, SAN=DNS:localhost` mismatches private LAN connection IP; `.deploy/wazuh-root-ca.pem` exists on VM101).
- **Current SOAR Mode:** **`LIVE`** (`dry_run=False`, `live_allowed_agents=1`, allowlist `["002"]` disposable testbed only; manager `000` and real endpoint `001` excluded). Release blockers remain active as documented in `VIGILANCE_FINAL_PREFLIGHT_HANDOFF.md`.

---

## 7. UI Screenshot Inventory, Copy Capability & Spare Demo VM Advisory

### 7.1 Sanitized Isolated Screenshot Inventory (`1338fcd`, Local Mocked `127.0.0.1` API, `2026-12-09`)
Located at `<local-artifact-dir>\scratch\preflight-screenshots\`:
- **Alerts & Drawer (`#alerts`, desktop `1440×900` & mobile `390×844`):** `alerts-desktop.png`, `alerts-drawer-desktop.png`, `alerts-mobile.png` — shows category filter pills, readable alert summaries, `"Not available"` fallback, and collapsible `Technical Details` with original rule ID & raw JSON.
- **Incident Detail (`#incidents`, `1440×900` & `390×844`):** `incident-desktop.png`, `incident-mobile.png` — shows 4-section summary, prominent `Uncertainty & limitations`, clickable evidence link `#ev-001` auto-expanding `Evidence & Timeline`, and Analyst review controls.
- **SOAR (`#soar`, `1440×900` & `390×844`):** `soar-desktop.png`, `soar-undo-invalid-desktop.png`, `soar-mobile.png` — shows `Dry run completed`, `Recorded`, `Accepted by Wazuh — endpoint execution not verified`, and disabled Undo button with inline `role="alert"` validation. *(Caveat: `soar-desktop.png` uses a mocked `live: true` banner alongside a `Dry run completed` history row; a dedicated pure-dry-run banner screenshot can be captured during Phase C if desired.)*

### 7.2 Raw-Event Copy Capability (`VERIFIED` in source)
- Raw JSON (`JsonBlock` in `frontend/src/components/ui.tsx#L297` and `Alerts.tsx#L178,261`) renders inside selectable `<pre>` blocks (manual browser highlight + `Ctrl+C` works), **but there is no dedicated one-click "Copy" button** anywhere in the frontend (`git grep clipboard` in `frontend/src/` returned zero matches).

### 7.3 Spare Demo VM Enrollment Assessment (**Advisory Only — NOT Enrolled**)
- **Policy Isolation:** Enrolling a new spare Wazuh agent (`agent-auth`, yielding a new agent ID such as `003`) **does NOT alter live SOAR policy**, because `SOAR_ALLOWED_AGENTS` (`["002"]`) and Wazuh RBAC policies for user `vigilance-soar` (`agent:id:002` only in `setup-soar-credentials.sh`) are explicit allowlists. A newly enrolled agent remains read-only for telemetry until explicitly allowlisted.
- **Need & Resources:** VM100 (`20 GB` free, `12 GiB` available RAM) and VM101 (`27 GB` free, `5.8 GiB` available RAM) have ample headroom. However, **enrolling a spare VM is unnecessary for Phase B** (which uses 100% synthetic offline/mock fixtures) and `soar-testbed` (`002`, `30.7 MiB` RAM) already functions as the safe containment fallback.

---

## 8. Remaining Unknowns & Phase B / C Stop-Gate

| Item | Current Status | Resolution Needed Before Phase B / Release |
|---|---|---|
| Proxmox physical host totals | `UNKNOWN` | Only if supervisor/operator requests host-level hypervisor metrics. |
| Laptop Docker Desktop `.vhdx` max cap | `UNKNOWN` | Inspect inside Docker Desktop settings UI or when Docker Desktop is running. |
| VM101 `ufw` rules & Tailscale ACLs | `UNKNOWN` | Operator review with `sudo ufw status` and Tailscale admin console before non-lab release. |
| NVIDIA account exact policy date & per-model quota/tier | `UNKNOWN` | Operator verification in `build.nvidia.com` account settings before cloud inference runs. |
| Cloud LLM token usage & per-call timing | Not emitted by `adapter.py` | Build Phase B isolated evaluation transport wrapper (`stream_options` / chunk usage + timer) after operator approval. |

**Phase A Stop-Gate Reached:** Please review this evidence and explicitly confirm:
1. Approved provider and candidate `(L, H)` model pair for Phase B (e.g., whether both `nvidia/nemotron-3.5-lightning-30b-a3b` and `nvidia/nemotron-3-ultra-550b-a55b` remain available under your account terms, or whether a different provider/pair is preferred),
2. Review of the synthetic outbound payload boundary and acceptance of NVIDIA hosted trial terms for purely synthetic fixtures, and
3. Approved request/token/spend ceiling before Phase B harness/pilot execution begins.
