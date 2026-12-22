# Vigilance Fortress — Complete Technical Reference

> **Snapshot date:** 22 December 2026 (MYT)  
> **Git branch & head:** `feat/fortress-cutover` @ `8fcfe84` ([github.com/ijatharith/vigilanceai](https://github.com/ijatharith/vigilanceai/tree/feat/fortress-cutover))  
> **Production URL (Tailscale Serve, tailnet only):** [https://docker.tailfec4f0.ts.net/](https://docker.tailfec4f0.ts.net/)  
> **Classification:** Sanitized engineering reference — contains **no** passwords, API keys, bootstrap/invitation tokens, private SSH keys, full `.env` values, or raw alert log payloads.

---

## 1. Executive Overview & Scope Evolution

**Vigilance Fortress** is the scoped, production-cutover version of the Vigilance FYP SOC dashboard. Earlier versions attempted to run a general-purpose multi-agent dashboard (`Orchestrator`, `Triage`, `Malware`, `Hunter`), SOAR/n8n active response, and broad attack-type support across 8 Docker containers. During FYP refinement, scope was intentionally narrowed to a single, rigorously engineered, defensible end-to-end workflow:

> **Wazuh SSH brute-force detection → Grouped case at a fortress → Single-analyst investigation with deterministic evidence-cited draft (optional Nemotron wording) → Independent peer review by a different person → Resolution & immutable case history**

### In Scope (Fortress)
- Read-only monitoring of Wazuh SSH brute-force detections across up to **4 enrolled Linux OpenSSH endpoints** (currently **1 active target**: `006 | vigilance-target`).
- Automatic deduplication, 15-minute case grouping, and `High` (Ogre) vs `Critical` (Dragon) visualization on a pixel-art lakeside castle diorama.
- Invitation-only authentication with role separation (`admin`, `analyst`, `reviewer`), optimistic locking (`version`), and evidence staleness protection (`evidence_version`).
- Deterministic SSH brute-force playbook (`ssh-bruteforce v1.0.0`) producing clickable evidence citations, plus optional bounded wording assistance via NVIDIA NIM (`nvidia/nemotron-3.5-lightning-30b-a3b`).
- Independent two-person review preventing self-approval, full activity timeline, and archived case history.

### Explicitly Out of Scope
- SOAR workflows, n8n automation, VirusTotal enrichment, multi-agent orchestration, and automated endpoint blocking/isolation (active response).
- Windows event logs (`decoder != "sshd"`), non-SSH attack types, and hard deletion of live SOC cases/evidence.
- The separate **`vigilance-plugin`** pixel aquarium repository (`C:\Users\majdi\Downloads\vigilance-plugin`), which uses SQLite + Antigravity/Claude Code plugins and is completely independent of Fortress.

---

## 2. System Architecture & Infrastructure Topology

```mermaid
flowchart LR
    subgraph Laptop["Analyst / Demo Laptop (Tailscale)"]
        UI["Browser (HTTPS)"]
        ATK["SSH Demo Client"]
    end

    subgraph Target["Target Endpoint VM — 006 vigilance-target"]
        SSHD["OpenSSH + journald"]
        AGENT["wazuh-agent 4.14.11-1"]
    end

    subgraph VM100["VM100 — Wazuh Server"]
        MGR["Wazuh Manager (1514 / 1515 / 55000)"]
        IDX["Wazuh Indexer (127.0.0.1:9200 TLS)"]
        DASH["Wazuh Dashboard (443)"]
    end

    subgraph VM101["VM101 — Vigilance Fortress (4 Containers)"]
        TS["Tailscale Serve (tailnet only)"]
        FE["vigilance-siege-frontend-1 (Nginx :8080)"]
        BE["vigilance-siege-backend-1 (FastAPI :8000)"]
        TUN["vigilance-siege-tunnel-1 (SSH reconnect loop)"]
        PG["vigilance-siege-postgres-1 (PostgreSQL 17.6)"]
    end

    NIM["NVIDIA NIM API (synthetic only by default)"]

    ATK -->|"ssh target@100.127.47.118"| SSHD
    SSHD --> AGENT
    AGENT -->|"TCP 1514"| MGR
    MGR --> IDX
    UI -->|"https://docker.tailfec4f0.ts.net/"| TS
    TS -->|"127.0.0.1:8181"| FE
    FE -->|"proxy /api/siege/ → tunnel:8000"| BE
    BE <-->|"shared netns 127.0.0.1:9200"| TUN
    TUN -->|"SSH -L 9200:127.0.0.1:9200"| IDX
    BE -->|"HTTPS 55000 (agent inventory)"| MGR
    BE <-->|"SQLAlchemy / psycopg"| PG
    BE -.->|"Optional wording (if enabled)"| NIM
```

### Hosts & Network Addressing

| Role | Hostname / Label | LAN IP | Tailscale IP / DNS | Details |
| --- | --- | --- | --- | --- |
| **Wazuh Server** | VM100 (`majdi`) | `192.168.0.12` | `100.101.92.94` / `majdi.tailfec4f0.ts.net` | Wazuh `v4.14.11` Manager, Indexer (`127.0.0.1:9200` only), Dashboard (`0.0.0.0:443`), API (`0.0.0.0:55000`). Online on Tailscale; no Tailscale Serve config. |
| **Application Server** | VM101 (`docker`) | `192.168.0.22` | `100.64.192.106` / `docker.tailfec4f0.ts.net` | Hosts Fortress 4-container stack (`/home/docker/vigilance-siege/compose.siege.yaml`) + preserved stopped legacy stack (`/home/docker/vigilance/compose.remote.yaml`). `7.3 GiB` RAM, `4.0 GiB` swap, `26G` free disk pre-cutover. |
| **Sole Monitored Target** | `006 \| vigilance-target` (`backend`) | `192.168.0.23` | `100.127.47.118` / `vigilance-backend.tailfec4f0.ts.net` | Ubuntu `26.04.1 LTS` (`x86_64`), `wazuh-agent 4.14.11-1` (`status='connected'`). Earlier `vigilance-plugin` Docker containers, images, volumes, `/opt/vigilance-*` dirs, and Tailscale Serve route were completely wiped; `23G` free disk. |

> **Why `backend` shares `tunnel`'s network namespace:** In `compose.siege.yaml`, `backend` uses `network_mode: service:tunnel`. This lets `backend` reach the Wazuh Indexer at `https://127.0.0.1:9200` directly over the SSH tunnel without exposing port `9200` to LAN or Tailscale, **and** satisfies the Wazuh Indexer server certificate's SAN (`IP Address: 127.0.0.1`). Because `backend` shares `tunnel`'s namespace, Nginx proxies `/api/siege/` to `http://tunnel:8000`.

### Active Fortress Containers on VM101 (4 Total)

| Container | Image | Image ID | Health / Ports |
| --- | --- | --- | --- |
| `vigilance-siege-frontend-1` | `vigilance-siege-frontend` | `sha256:fb769be025d80a31c9e7629724bc666bf9da0b0a32a1f1aa7bbbd22dce152324` | `healthy` · `127.0.0.1:8181->8080/tcp` |
| `vigilance-siege-backend-1` | `vigilance-siege-backend` | `sha256:ccf2e4b209649c0179cc2e8584b63b3e52ce46f0f6d6c9c11c60038f3c407333` | `healthy` · `network_mode: service:tunnel` |
| `vigilance-siege-postgres-1` | `postgres:17.6-alpine3.22` | `sha256:ef257d85f76e48da1c64832459b59fcaba1a4dac97bf5d7450c77753542eee94` | `healthy` · internal `5432/tcp` |
| `vigilance-siege-tunnel-1` | `vigilance-siege-tunnel` | `sha256:d3f3789ea434d5aa031ea7ba94d0b2191643b3c4572712d74f91bb4411739f17` | `running` · SSH `-L 127.0.0.1:9200:127.0.0.1:9200` |

### Stopped Legacy Containers on VM101 (8 Total — Preserved for Rollback)
- `vigilance-agents-api-1` (`Exited (0)`)
- `vigilance-agents-worker-1` (`Exited (137)`)
- `vigilance-backend-1` (`Exited (0)`)
- `vigilance-frontend-1` (`Exited (0)`)
- `vigilance-n8n-1` (`Exited (0)`)
- `vigilance-postgres-1` (`Exited (0)`)
- `vigilance-soar-testbed-1` (`Exited (137)` — stopped via `--profile soar-testbed stop soar-testbed`)
- `vigilance-wazuh-tunnel-1` (`Exited (0)`)

### Preserved Docker Volumes on VM101 (6/6 Intact)
- `vigilance-siege_siege-data` (active Fortress PostgreSQL data)
- `vigilance_postgres-data` (archived legacy PostgreSQL: `vigilance` + `n8n` DBs)
- `vigilance_n8n-data`
- `vigilance_agents-cache`
- `vigilance_soar-testbed-ossec`
- `vigilance_wazuh-certs`

### Wazuh Manager Enrolled Agents (Post-Cleanup)
Agents `001` (`Bunny`), `002` (`vigilance-ar-testbed`), `003` (`kali-laptop`), `004` (`endpoint-majdi`), and `005` (`dbbf9347f83c`) were removed from Wazuh Manager via `manage_agents -r`. Only two entries remain:
- `000 | majdi | active | 127.0.0.1` (Wazuh Manager — automatically filtered out of Fortress selectable inventory)
- `006 | vigilance-target | active | 192.168.0.23` (**sole active monitored endpoint in Fortress**)

---

## 3. Repository Structure & Git History

- **GitHub Repository:** `https://github.com/ijatharith/vigilanceai` (`origin`: `https://github.com/ijatharith/vigilanceai.git`)
- **Active Branch:** `feat/fortress-cutover` (branched from `feat/cloud-provider-scope` @ `6586e32`; `main` untouched)
- **Preserved Uncommitted Legacy Files (intentionally excluded from Fortress commits):**
  - 4 modified legacy agent files under `agents/vigil-agents/` (`test_cloud_privacy_gate.py`, `test_nvidia_streaming.py`, `adapter.py`, `privacy_gate.py`)
  - 2 pre-existing untracked root docs (`ANTIGRAVITY_PROJECT_HANDOFF.md`, `VIGILANCE_CLOUD_PILOT_HANDOFF.md`)

### Commit Chronology (`feat/fortress-cutover`)

| Commit | Message | Scope |
| --- | --- | --- |
| `6586e32` | `fix(settings): preserve model on key replace, surface provider errors, and clarify cloud egress policy` | Parent commit |
| `c8939a9` | `feat(fortress): commit verified Codex Fortress baseline` | 17 files (`3610` insertions, `1` deletion) |
| `baf9586` | `style(fortress): polish Fortress HUD icons, status badges, and evidence typography` | `frontend/src/siege/main.jsx`, `frontend/src/siege/siege.css` |
| `c587603` | `docs(fortress): record verified cutover handoff and rollback artifacts` | `docs/FORTRESS_CUTOVER_HANDOFF.md` |
| `8fcfe84` | `docs(fortress): clarify Tailscale Serve tailnet-only scope and VM wording` | `docs/FORTRESS_CUTOVER_HANDOFF.md` |

### Complete Fortress File Inventory (18 Files)

| Path | Lines | Size (bytes) | Responsibility |
| --- | ---: | ---: | --- |
| `backend/app/siege/api.py` | 412 | 20,143 | FastAPI app factory (`/api/siege/*`), auth, CSRF middleware, RBAC, workflows, async draft jobs |
| `backend/app/siege/store.py` | 226 | 10,100 | SQLAlchemy ORM schema (`siege_*`), normalization, deduplication, 15-min grouping, `case_view` |
| `backend/app/siege/collect.py` | 144 | 6,351 | Read-only Wazuh Indexer polling (`scroll=1m`), TLS CA setup, 5s loop, scoped evidence refresh |
| `backend/app/siege/playbook.py` | 70 | 4,073 | Deterministic `ssh-bruteforce v1.0.0` playbook + optional Nemotron Lightning wording enhancement |
| `backend/tests/test_siege_workflow.py` | 85 | 4,999 | Automated end-to-end API, concurrency, anti-self-approval, revoke/recover, and ingest tests |
| `frontend/siege.html` | 12 | 307 | Dedicated Vite HTML entry point for Vigilance Fortress |
| `frontend/src/siege/main.jsx` | 413 | 25,559 | React UI shell, HUD, SVG icons, frosted-glass panel, dialogs, clipboard copy, polling |
| `frontend/src/siege/siege.css` | 270 | 11,877 | Dark frosted-glass styling, status/role badges, monospace/tabular-nums, responsive & reduced-motion CSS |
| `frontend/src/siege/scene.js` | 2,105 | 95,790 | Canvas `1040×585` pixel-art diorama, baked sprite sheets, Selective Outline, state animations |
| `frontend/nginx.siege.conf` | 28 | 820 | Unprivileged Nginx config, CSP/security headers, `/api/siege/` proxy to `tunnel:8000` |
| `frontend/Dockerfile` | 17 | 593 | Multi-stage Node 24 build + `runtime` + `siege` Nginx target |
| `frontend/vite.config.ts` | 23 | 851 | Dual Rollup entry (`dashboard: index.html`, `siege: siege.html`) |
| `frontend/tests/siege-flow.browser.cjs` | 93 | 5,165 | Two-session Playwright E2E browser test script |
| `compose.siege.yaml` | 75 | 2,120 | 4-container Fortress Compose stack (`frontend`, `backend`, `postgres`, `tunnel`) |
| `infra/ssh-tunnel/Dockerfile` | 8 | 207 | Alpine 3.22 + `openssh-client` + `reconnect.sh` wrapper (CRLF stripped) |
| `infra/ssh-tunnel/reconnect.sh` | 22 | 444 | Keeps tunnel container network namespace alive while retrying SSH every 5s |
| `docs/FORTRESS_STAGING.md` | 36 | 2,445 | Staging first-login, endpoint selection, demo, and health check guide |
| `docs/FORTRESS_CUTOVER_HANDOFF.md` | 130 | 7,836 | Cutover record, image IDs, backup checksums, restore verification, rollback commands |

---

## 4. PostgreSQL Database Schema & ERD

All Fortress tables live in the isolated PostgreSQL 17.6 database `siege` (`vigilance-siege_siege-data`), created via `Base.metadata.create_all(engine)` on startup.

```mermaid
erDiagram
    siege_members ||--o{ siege_tokens : "holds sessions / recovery invites"
    siege_members ||--o{ siege_cases : "owns (nullable)"
    siege_endpoints ||--o{ siege_cases : "monitored host"
    siege_cases ||--o{ siege_evidence : "contains citations"
    siege_cases ||--o{ siege_activity : "records audit trail"

    siege_members {
        varchar(32) id PK
        varchar(80) name
        varchar(16) role "admin | analyst | reviewer"
        bool active "default true"
    }
    siege_tokens {
        varchar(64) hash PK "SHA-256 hex digest"
        varchar(16) kind "session | invite"
        varchar(32) expires "ISO-8601 UTC"
        varchar(16) role "nullable (invites)"
        varchar(32) member_id FK "nullable -> siege_members.id"
    }
    siege_endpoints {
        varchar(32) id PK "Wazuh agent ID or fixture-*"
        varchar(100) name
        bool active "default true"
        bool synthetic "default false"
    }
    siege_monitor {
        int id PK "singleton row id=1"
        varchar(32) cursor "ISO-8601 UTC watermark"
        varchar(32) checked "ISO-8601 UTC last poll"
        varchar(32) status "waiting | no_endpoints | connected | unavailable"
        int epoch "incremented on endpoint toggle"
    }
    siege_cases {
        varchar(32) id PK
        varchar(32) endpoint FK "-> siege_endpoints.id (indexed)"
        varchar(45) ip "IPv4/IPv6 nullable"
        varchar(128) account "nullable"
        varchar(32) first "earliest event ISO UTC"
        varchar(32) last "latest event ISO UTC"
        int level "max Wazuh rule level"
        varchar(32) status "default New"
        varchar(32) owner FK "nullable -> siege_members.id"
        int version "optimistic lock counter"
        int evidence_version "staleness lock counter"
        bool synthetic "default false"
        bool linked_success "true if 5715 after failure"
        json draft "analyst working draft"
        json submitted "frozen submitted revision"
        varchar(32) coverage "default not_checked"
        varchar(32) job "active async draft job ID"
        varchar(32) job_expires "2-min lease ISO UTC"
    }
    siege_evidence {
        varchar(32) id PK
        varchar(32) case_id FK "-> siege_cases.id (indexed)"
        varchar(255) index "UK with case_id, document"
        varchar(512) document "UK with case_id, index"
        varchar(32) at "ISO-8601 UTC"
        varchar(16) kind "detection | failure | success"
        varchar(16) rule "Wazuh rule ID"
        int level "Wazuh rule level"
    }
    siege_detection_ids {
        varchar(255) index PK
        varchar(512) document PK
    }
    siege_activity {
        varchar(32) id PK
        varchar(32) case_id FK "-> siege_cases.id (indexed)"
        varchar(32) at "ISO-8601 UTC"
        varchar(80) actor "member name or System/Playbook/Wazuh watcher"
        varchar(40) action "event type"
        json detail "reason, decision, source, revision snapshot"
    }
```

### Notable Constraints
- `siege_evidence` enforces `UniqueConstraint("case_id", "index", "document")` so re-refreshing evidence never duplicates rows.
- `siege_detection_ids` uses composite PK `(index, document)` to guarantee global idempotency across overlapping 2-minute polls.
- `siege_monitor` is a singleton row (`id = 1`) locked with `SELECT ... FOR UPDATE` on bootstrap join, demo slot allocation, and poll checkpoint updates.

---

## 5. Wazuh Ingestion, Normalization, Grouping & Evidence Refresh

Implemented in `backend/app/siege/store.py` and `backend/app/siege/collect.py`.

### Qualifying Rules & Normalization (`normalize`)
Every Indexer document must pass **all** of:
- `decoder.name == "sshd"` **AND** `"sshd" in rule.groups`
- `_index` starts with `"wazuh-alerts-4.x-"`, length `1..255`; `_id` length `1..512`
- Valid timezone-aware `timestamp` (converted to UTC millisecond ISO-8601)
- Valid IP parsed via `ipaddress.ip_address(data.srcip)` (else stored as `None`)
- Account extracted from `data.dstuser or data.srcuser` (`str`, length `1..128`, else `None`)

| Category | Rule IDs | Rule Level Filter | Opens a New Case? |
| --- | --- | --- | --- |
| **Detection (`TRIGGERS`)** | `5712`, `5719`, `5720`, `5763` | `10 <= level <= 16` | **Yes** |
| **Context — Failure (`CONTEXT`)** | `5710`, `5716`, `5718`, `5760` | Any (normalized `sshd`) | No (attached during refresh only) |
| **Context — Success (`CONTEXT`)** | `5715` | Any (normalized `sshd`) | No (attached during refresh only) |

### Extracted `_source` Fields (Least-Data Projection)
Only 9 fields are requested from OpenSearch (`FIELDS`):
`timestamp`, `agent.id`, `rule.id`, `rule.level`, `rule.groups`, `decoder.name`, `data.srcip`, `data.srcuser`, `data.dstuser`.

### Background Polling Loop (`watch` & `poll`)
- Runs every **5 seconds** (`asyncio.sleep(5)`) when `SIEGE_WATCH_ENABLED=true`.
- Queries only active, **non-synthetic** endpoints (`Endpoint.active == True AND Endpoint.synthetic == False`). If none selected, sets `status = "no_endpoints"`.
- Initial cursor: `now() - 15 minutes`. Subsequent polls query `[cursor - 2 minutes, now()]` (**2-minute overlap**) to catch delayed indexing.
- Uses OpenSearch `POST /wazuh-alerts-4.x-*/_search?scroll=1m` (`size=100`, ascending `timestamp`), paging via `POST /_search/scroll`.
- Aborts and marks `status = "unavailable"` if `timed_out`, `_shards.failed > 0`, missing `_scroll_id`, HTTP error, or DB error.
- Checks `mon.epoch == epoch` under `FOR UPDATE` before committing hits and advancing `cursor`, preventing stale polls from overwriting state after an admin toggles an endpoint.
- Attempts `DELETE /_search/scroll` in `finally`; catches `httpx.HTTPError` silently (accepted least-privilege `403`, scroll expires automatically in 1 minute).

### Deduplication & 15-Minute Grouping (`ingest`)
1. Only `kind == "detection"` documents are processed.
2. Skips inactive endpoints, synthetic endpoints, or any `(index, document)` already present in `siege_detection_ids`.
3. If **both** `ip` and `account` are present, searches for an existing case matching:
   - Same `endpoint`, `ip`, `account`
   - `status NOT IN ("Approved", "Resolved")`
   - Overlapping time window: `last >= at - 15 min AND first <= at + 15 min`
   - If found: expands `[first, last]`, takes `max(level)`, increments `version` and `evidence_version`.
4. If either `ip` or `account` is missing, **conservatively opens a new case** rather than risk merging unrelated incidents.
5. Inserts `(index, document)` into `siege_detection_ids` and attaches evidence row.

### Scoped Context Refresh (`context_for` & `refresh`)
- Queries `CONTEXT` rules (`5715`, `40112`, `5710`, `5716`, `5718`, `5760`) on `[first - 15 min, last + 15 min]`, extended up to now while the case is not Approved or Resolved, newest first (`size=200`, `track_total_hits=True`) filtered strictly by `agent.id`, `data.srcip`, and `(data.dstuser OR data.srcuser)`.
- **Coverage states (`case.coverage`):**
  - `not_checked` — default on new live case
  - `indexed_window` — complete Indexer response within window (`total <= len(hits)`)
  - `partial` — `timed_out`, `_shards.failed`, or `total > 200`
  - `unavailable` — Indexer/network/parse error
  - `identity_missing` — `case.ip` or `case.account` is `None`
  - `fixture` — synthetic demo case
- Recomputes `linked_success` after refresh (`linked_access`): `True` **if and only if** at least one `failure` record exists **and** a `success` (`5715`) record has `e.at > first_failure.at`.
- If new evidence was added **or** coverage changed, increments both `version` and `evidence_version` (which automatically blocks submitting/approving any stale draft generated against the old evidence).

### Severity vs Priority Model
| Field | Calculation | Example (VM100 ruleset) |
| --- | --- | --- |
| `wazuh_severity` | `"Critical"` if `level >= 13`, else `"High"` | Always `"High"` (`L10`) for rules `5712/5719/5720/5763` |
| `priority` | `"Critical"` if `linked_success == True`, else `wazuh_severity` | Escalates to `"Critical"` (Dragon) when `5715` succeeds after failure — **without mutating original `wazuh_severity`** |

---

## 6. Deterministic Playbook & Bounded AI Drafting (`playbook.py`)

- **Playbook ID / Version:** `ssh-bruteforce` / `1.0.0`
- **Backend decides everything security-critical BEFORE calling any LLM:**

| Condition | Assessment | Recommendation | Citations |
| --- | --- | --- | --- |
| `failure` exists AND `success` (`5715`) after first failure | **`Possible successful access`** | Verify the session with the account owner. Escalate for a post-login review if the session is unrecognized. | `[first_failure.id, success.id]` |
| `failure` exists, NO subsequent `success` | **`Suspected SSH brute force`** | Check whether the attempts are ongoing and whether the source has a known explanation. | `[trigger.id, first_failure.id]` |
| No `failure` records found | **`Insufficient context`** | Obtain the matching SSH authentication records before assessing session outcome. | `[trigger.id]` |

- **Standard Limitations appended automatically:**
  - Always: `"Post-login activity was not checked."`
  - Plus either `"The successful session could be legitimate."` or `"No matching success was verified."`
  - If `coverage in {"partial", "unavailable", "identity_missing", "not_checked"}`: `"Authentication evidence coverage is incomplete."`
- **Optional NVIDIA NIM Enhancement (`enhance`):**
  - Model: `nvidia/nemotron-3.5-lightning-30b-a3b`
  - Endpoint: `https://integrate.api.nvidia.com/v1/chat/completions` (`timeout=30s`)
  - Parameters: `temperature=0.1`, `max_tokens=400`, `chat_template_kwargs={"enable_thinking": False}`
  - **Strict privacy gate:** Skipped unless `SIEGE_NVIDIA_API_KEY` is set; for **live cases**, also requires `SIEGE_CLOUD_LIVE == "true"` (default is **not set → offline deterministic playbook for real data**).
  - **Bounded input:** Sends only `{assessment, observations, recommendations, limitations}` (no raw log payloads, no IPs/usernames, no tool-calling capability).
  - **Validation & fallback:** Rejects responses where `finish_reason != "stop"`, length is not `1..1000`, contains illegal control characters (`ord < 32` except `\n`/`\t`), or raises any HTTP/JSON error — cleanly falls back to `source: "offline"`. On success, sets `source: "nemotron"` and stores `ai_summary` separately from the playbook fields.

---

## 7. Complete Backend REST API Specification (`/api/siege/*`)

OpenAPI/Swagger docs are intentionally disabled in production (`docs_url=None, redoc_url=None, openapi_url=None`). All responses include `Cache-Control: no-store`.

| Method | Path | Auth / Role | Key Inputs & Limits | Success | Key Error Codes |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/siege/health` | Public | — | `200` `{status, monitor, checked}` | — |
| `POST` | `/api/siege/invite/check` | Public (rate-limited) | `token` | `200` `{role, invited_by, expires, recovery, name, username}`; does not use the invite | `403` invalid/expired/used, `429` |
| `POST` | `/api/siege/join` | Public (invite / bootstrap, rate-limited) | `token`, `password` (12–128, not the username); new members also `name` (1–80) and `username` (3–32, `[a-z0-9._-]`, lowercased, unique). Recovery keeps name and username | `200` member + sets `vigil_siege` cookie | `403` invalid/expired/used, `409` username taken, `422`, `429` |
| `POST` | `/api/siege/login` | Public (5 failures / 15 min per IP+username) | `username`, `password` | `200` member + sets `vigil_siege` cookie | `401` wrong or revoked, `429` |
| `POST` | `/api/siege/account/credentials` | Signed-in member with no password yet | `username`, `password` | `200` member | `409` already set or username taken, `422` |
| `GET` | `/api/siege/me` | Any signed-in | Cookie `vigil_siege` | `200` `{id, name, role, username, needs_credentials}` | `401` |
| `POST` | `/api/siege/logout` | Any signed-in | `{}` | `200` deletes session token & cookie | `401` |
| `POST` | `/api/siege/invites` | `admin` | `role` (`admin`/`analyst`/`reviewer`), `hours` (1–168, default 24), optional `member_id` (32 hex) for recovery | `200` `{token, expires}` (one-time) | `401`, `403`, `409` invalid recovery target, `422` |
| `GET` | `/api/siege/invites` | `admin` | — | `200` unexpired invites `{id, role, expires, created, created_by, recovery_for}` (never the token) | `401`, `403` |
| `POST` | `/api/siege/invites/{id}/revoke` | `admin` | Path `id` from the list | `200` deletes the invite | `401`, `403`, `404` |
| `GET` | `/api/siege/audit` | `admin` | — | `200` last 100 sign-in and team events `{at, actor, action, detail}` | `401`, `403` |
| `GET` | `/api/siege/known` | `admin` | — | `200` known machines `{id, address, name, note, added_by, added}` | `401`, `403` |
| `POST` | `/api/siege/known` | `admin` | `address` (IP, or range no wider than /16 IPv4 or /48 IPv6), `name`, optional `note` | `200` the new entry; audit "Known machine added" | `401`, `403`, `409` already listed, `422` bad or too-wide address, empty name |
| `POST` | `/api/siege/known/{known_id}/delete` | `admin` | Path `known_id` | `200`; audit "Known machine removed" | `401`, `403`, `404` |
| `GET` | `/api/siege/team` | `admin` | — | `200` list of `{id, name, role, username, needs_credentials, active}` | `401`, `403` |
| `POST` | `/api/siege/team/{member_id}/revoke` | `admin` | Path `member_id`; admins can revoke other admins, never themselves or the last active admin | `200` sets `active=false` & deletes all tokens | `401`, `403`, `404`, `409` self or last admin |
| `GET` | `/api/siege/agents` | `admin` | — | `200` non-`000` Wazuh agents `{id, name, status}` | `401`, `403`, `503` Manager unreachable |
| `POST` | `/api/siege/endpoints` | `admin` | `id` (`^[0-9]{3,12}$`), `active` (`bool`) | `200` updates endpoint & increments `mon.epoch` | `401`, `403`, `404` missing in Wazuh, `409` >4 active |
| `GET` | `/api/siege/cases` | Any signed-in | `history` (`bool`), `offset` (`int`, page size `100`) | `200` `{cases, next_offset, endpoints}` | `401` |
| `GET` | `/api/siege/cases/{case_id}` | Any signed-in | Path `case_id` | `200` full detail + `evidence` + last `100` `activity` | `401`, `404` |
| `POST` | `/api/siege/cases/{case_id}/investigate` | Owner (`In Investigation` / `Needs Revision`) | `version` (`>=1`) | `202` `{job}` (2-min lease, async task) | `403`, `404`, `409` version mismatch or job running |
| `POST` | `/api/siege/cases/{case_id}/refresh` | Owner (`In Investigation` / `Needs Revision`) | `version` (`>=1`) | `200` updated case detail | `403`, `404`, `409` stale version |
| `POST` | `/api/siege/cases/{case_id}/{action}` | Role-scoped per action | `action`: `claim`, `save`, `submit`, `review`, `resolve`, `comment`; `version`, `reason` (≤1200), `decision` (`approve`/`revise`), edited draft fields | `200` updated case detail | `403`, `404`, `409` stale version/evidence, `422` invalid edit/missing reason |
| `POST` | `/api/siege/demo` | `admin` (if `!live` or `SIEGE_ALLOW_FIXTURES=true`) | `scenario`: `possible_access` (Critical/Dragon) or `failed_only` (High/Ogre) | `200` synthetic case (`fixture-a` / `fixture-b`, `192.0.2.10`, `demo-operator`, 12 failures + 1 detection + optional `5715`) | `401`, `403`, `404` disabled, `409` >4 slots |

### Sign-in model
- Invites are single-use links (`/#<token>`). The joiner sees the role, inviter and expiry, then picks a username and password. After that they sign in with those.
- Passwords are hashed with scrypt (`n=2^14, r=8, p=1`, 16-byte salt). Invite and session tokens are stored only as SHA-256 hashes. Sessions last 7 days.
- Failed invites are rate-limited to 20 per 10 min per client IP (nginx passes `X-Real-IP`). Limits are in memory and reset on restart.
- Expired tokens are purged at startup and on each join or sign-in. Members created before passwords existed are asked to set a username and password once.
- `siege_auth_events` records joins, sign-ins, failed sign-ins (the username only when the account exists), invites, revokes and sign-outs. It never stores tokens or passwords.

### Edit & Restart Semantics
- **`save`:** Preserves every observation/recommendation citation ID from the generated draft — changing the count of items or submitting empty/`>1200`-char text returns `422`.
- **`submit` / `review`:** Refuses (`409`) if `draft.evidence_version != case.evidence_version` (when new evidence arrived after drafting).
- **Restart recovery (lifespan):** On startup, any interrupted `case.job` is cleared, `case.version` is incremented, and a `"Draft interrupted"` activity entry is recorded so the owner can retry cleanly. Note: the async task set `jobs` is in-memory, so backend must remain **single-process**.

---

## 8. Case Lifecycle, Two-Person Governance & CRUD Model

```mermaid
stateDiagram-v2
    [*] --> New : Wazuh detection (5712/5719/5720/5763) or Demo fixture
    New --> In_Investigation : Claim (admin / analyst)
    In_Investigation --> In_Investigation : Refresh evidence / Investigate with AI / Save draft
    In_Investigation --> Awaiting_Review : Submit (owner, fresh evidence_version)
    Awaiting_Review --> Approved : Approve (reviewer/admin != owner & author)
    Awaiting_Review --> Needs_Revision : Request changes with reason
    Needs_Revision --> In_Investigation : Regenerate / Edit draft (active owner)
    Needs_Revision --> New : Automatic release if owner was revoked
    Approved --> Resolved : Close & resolve with reason (reviewer/admin != owner & author)
    Resolved --> [*] : Archived to Case history
```

### Anti-Self-Approval Rule (`api.py:344-347`)
```python
author = case.submitted.get("author_id") if case.submitted else None
if member.role not in ("reviewer", "admin") or member.id in (case.owner, author):
    raise HTTPException(403, "A different reviewer must make this decision.")
```
Even an `admin` **cannot** approve or resolve their own drafted/owned case. A second signed-in identity is strictly required.

### Role Permission Matrix

| Capability | `admin` | `analyst` | `reviewer` |
| --- | :---: | :---: | :---: |
| View map, cases, evidence, timeline, history | Yes | Yes | Yes |
| Comment on active case | Yes | Yes | Yes |
| Claim `New` case | Yes | Yes | No (`403`) |
| Investigate / Refresh / Edit / Submit owned case | Yes | Yes | — |
| Approve / Request changes / Resolve (different person's case) | Yes | No (`403`) | Yes |
| Invite / Revoke / Recover members | Yes | No (`403`) | No (`403`) |
| View Wazuh inventory & select monitored endpoints (max 4) | Yes | No (`403`) | No (`403`) |
| Create synthetic Demo cases | Yes | No (`403`) | No (`403`) |

### SOC-Grade CRUD Model (No Hard Delete of Evidence)
- **Create:** Invitations, team members, monitored endpoints, investigation drafts, comments, demo cases.
- **Read:** Fortress diorama, active cases, Review queue, Case history, Evidence & Timeline tabs, team & Wazuh inventory.
- **Update:** Claim, draft edits/save, evidence refresh, submit, approve/revise, resolve, account recovery.
- **Delete (Safe Soft-Delete / Revocation):** `Revoke` member (sets `active=false` + deletes all tokens), `Stop monitoring` endpoint, `Sign out` (deletes session token), and **Resolve → Case history** for cases (preserving SOC audit trail integrity).

---

## 9. Security Controls & Hardening Boundaries

1. **Authentication & Token Hashing:** One-time bootstrap token (usable only when zero `admin` rows exist) and 24-hour one-time invite/recovery tokens. All tokens are stored strictly as SHA-256 hex digests in `siege_tokens`; raw secrets never persist in PostgreSQL. `secrets.compare_digest` guards bootstrap comparison.
2. **Session Cookies:** `vigil_siege` (`max_age=604800` / 7 days, `HttpOnly`, `Secure`, `SameSite=Strict`). Invitation links use URL hash fragments (`#<token>`) so tokens are never sent in HTTP `Referer` or server access logs, and `main.jsx` immediately strips the hash via `history.replaceState`.
3. **CSRF & Cache Boundary:** Non-GET requests fail `403` if `Origin != SIEGE_ORIGIN` or `Sec-Fetch-Site == "cross-site"`. Every API response sets `Cache-Control: no-store`.
4. **Nginx Hardening (`nginx.siege.conf`):** Unprivileged container (`nginxinc/nginx-unprivileged:1.29.3-alpine`, uid `101`), `server_tokens off`, `client_max_body_size 32k`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, and strict CSP (`default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'`).
5. **Private Transport & TLS:** Tailscale Serve exposes HTTPS strictly within the tailnet (`tailnet only`). Tunnel container enforces `StrictHostKeyChecking=yes` with pinned `wazuh_known_hosts` and read-only mounted key (`wazuh_tunnel_key`). Indexer TLS verifies the mounted `wazuh-root-ca.pem` chain and `127.0.0.1` SAN (`VERIFY_X509_STRICT` cleared solely because the lab Wazuh root CA omits the `keyUsage` extension, gated by `SIEGE_LEGACY_WAZUH_CA=true`).
6. **Target VM (`006 | vigilance-target`) SSH Hardening:** Demo account `target` (`uid=1001`) has **no** `sudo` or `docker` rights. In `/etc/ssh/sshd_config` (backup: `/etc/ssh/sshd_config.bak-pre-target`):
   ```sshdconfig
   Match LocalAddress 100.64.0.0/10,fd7a:115c:a1e0::/48 User *,!target
       PasswordAuthentication no
       KbdInteractiveAuthentication no
       PermitRootLogin no
       PubkeyAuthentication yes
   ```
   Verified live: `majdi@100.127.47.118` password login is **blocked (`publickey` only)** while `target@100.127.47.118` password login succeeds for brute-force demos from any Tailscale network.

---

## 10. Frontend, Pixel Fortress Canvas & UI/UX Polish

### Canvas Diorama (`frontend/src/siege/scene.js`)
- **World space:** `1040 × 585` pixel-art highland lakeside scene rendered with `image-rendering: pixelated`, `ResizeObserver` viewport sync, cozy cottages, drifting smoke, animated lanterns, and **Night** / **Dusk** lighting themes.
- **4 Castle Slots:** Assigned in `slotOrder = [1, 3, 2, 0]` (`prod-ssh-01`, `bastion-kict-03`, `db-gateway-02`, `web-edge-04` coordinates) for up to 4 active endpoints.
- **Pre-baked Sprite Sheets (with Directional Selective Outline Pass — colored sel-out + broken rim light, never pure `#000000`):**
  - `dragon`: `156 × 124` (`fly`, `inhale`, `fire`, `roar`, `net`, `caged`)
  - `ogre`: `108 × 108` (`march`, `idle`, `windup`, `smash`, `roar`, `net`, `caged`)
  - `caged dragon`: `56 × 42` (zero-clipping compact sprite)
  - `caged ogre`: `44 × 44` (zero-clipping compact sprite)
- **3D Spire Occlusion:** Dragons orbiting behind a tower are drawn first, the castle sprite is re-blitted, then foreground entities are drawn in front.
- **State-Driven Transitions:**
  - `New` → swooping dragon orbit / marching ogre arrival (click hitbox radius `49px`)
  - `In Investigation` → ballista fires capture net (`netProjectile`)
  - `Awaiting Review` → review cage drops (`cageDropping`)
  - `Approved` → emerald/gold particle burst (`24` particles)
  - `Needs Revision` → cage rattle (`rattleTimer = 36`)
  - `Resolved` → dissolve animation (`1400ms` exit timer in `main.jsx`)
  - **High → Critical in-place escalation:** Never spawns two monsters for the same case — when `linked_success` flips `priority` to `"Critical"`, the existing case's `attackerType` switches in-place from `'ogre'` to `'dragon'` (e.g., `ogre.net` → `dragon.net` → `dragon.caged`), while `wazuh_severity` remains `"High · L10"`.

### React Shell & `/ui-ux-pro-max` Polish (`main.jsx` & `siege.css`)
- **Adaptive Polling:** Case list + health refresh every `5s`; open case detail refreshes every `5s`, accelerating to **`850ms`** while `draft_pending == true` (pauses polling while user has unsaved `edited` text or `busy` mutation).
- **Keyboard & Motion Accessibility:** `Escape` closes dialogs/panels; `prefers-reduced-motion: reduce` auto-pauses animation and disables CSS transitions; all decorative `<svg>` icons carry `aria-hidden="true"` while buttons keep exact `aria-label` and `aria-pressed` attributes.
- **Targeted Polish Applied (`baf9586`):**
  1. Replaced raw Unicode glyphs (`⬡`, `▶`/`Ⅱ`, `☾`/`☀`, `↺`, `×`) with uniform inline `<svg viewBox="0 0 24 24">` icons (stroke `1.8`, round caps/joins).
  2. Added semantic status badges (`New`, `In Investigation`, `Awaiting Review`, `Approved`, `Needs Revision`, `Resolved`) combining **color + border + distinct geometric marker (`::before`) + text**.
  3. Applied `--font-mono: ui-monospace, "Cascadia Code", Consolas, monospace` + `font-variant-numeric: tabular-nums` to case IDs, evidence IDs, rule IDs, document paths, IPs, severity levels, playbook versions, counts, and timestamps.
  4. Enlarged `.icon` target (`min-width: 40px; min-height: 38px`) and `.cites button` hit area (`padding: 0.25rem 0.5rem; min-height: 28px`) with `150ms ease` transitions.
  5. Added `Copy link` button with `Copied` feedback beside `One-time invitation link` (`htmlFor="invite-link-input"` + `navigator.clipboard` with `execCommand` fallback).
  6. Styled `Team & setup` member and endpoint lists as `.member-row` cards with role (`admin`/`analyst`/`reviewer`) and `Active`/`Revoked` badges.
  7. Responsive breakpoints at `max-width: 899px` (bottom sheet panel `64dvh`) and `max-width: 480px`.

---

## 11. Configuration & Deployment Reference

### Environment Variable Names (`/home/docker/vigilance-siege/.env` — Values Never Committed)

| Variable | Purpose | Current Value / Policy |
| --- | --- | --- |
| `SIEGE_DB_PASSWORD` | PostgreSQL `siege` role password | Secret (VM101 `.env` only) |
| `SIEGE_BOOTSTRAP_TOKEN` | One-time first-admin join token (54 chars) | Secret (used once by `majdi` admin) |
| `SIEGE_ORIGIN` | Allowed CSRF origin. Required in live mode: the backend refuses to start without it, and every non-GET request must send this exact `Origin` | `https://docker.tailfec4f0.ts.net` |
| `SIEGE_SECURE_COOKIES` | Cookie `Secure` flag | `true` |
| `SIEGE_WATCH_ENABLED` | Enable 5s Indexer poller | `true` |
| `SIEGE_ALLOW_FIXTURES` | Allow admin Demo cases in live mode | `true` |
| `SIEGE_LEGACY_WAZUH_CA` | Clear `VERIFY_X509_STRICT` for lab Wazuh CA | `true` |
| `SIEGE_WAZUH_SSH_TARGET` | SSH tunnel target (VM100) | Secret/private host config |
| `SIEGE_NVIDIA_API_KEY` | NVIDIA NIM API key | Secret (VM101 `.env` only) |
| `SIEGE_CLOUD_LIVE` | Allow live cases to call Nemotron | **Unset (offline deterministic for live cases)** |
| `WAZUH_API_URL` | Wazuh Manager API URL | `https://192.168.0.12:55000` |
| `WAZUH_API_USERNAME` / `WAZUH_API_PASSWORD` | Wazuh Manager API credentials | Secret (VM101 `.env` only) |
| `WAZUH_INDEXER_USERNAME` / `WAZUH_INDEXER_PASSWORD` | Wazuh Indexer read-only credentials | Secret (VM101 `.env` only) |

### Mounted Secrets/Trust Files (`/home/docker/vigilance-siege/.deploy/`, `drwx------`)
- `wazuh-root-ca.pem` (`0644`, `1204` bytes) → mounted read-only at `/run/wazuh-ca.pem`
- `wazuh_known_hosts` (`0600`, `1273` bytes) → mounted read-only at `/run/ssh/known_hosts`
- `wazuh_tunnel_key` (`0600`, `419` bytes) → mounted read-only at `/run/ssh/key`

### Docker Build Targets
- **`frontend/Dockerfile`:** `node:24.11.0-alpine3.22` (`npm ci` + `npm run build`) → `nginxinc/nginx-unprivileged:1.29.3-alpine` (`target: siege` copies `nginx.siege.conf`).
- **`backend/Dockerfile`:** `python:3.13.9-slim-bookworm` venv builder → non-root `vigilance` runtime (overridden in `compose.siege.yaml` to run `uvicorn app.siege.api:application --factory --host 0.0.0.0 --port 8000 --no-server-header`).
- **`infra/ssh-tunnel/Dockerfile`:** `alpine:3.22` + `openssh-client` + `reconnect.sh` (loops SSH with `ConnectTimeout=10`, `ServerAliveInterval=20`, `ServerAliveCountMax=2`, `ExitOnForwardFailure=yes`, retries after `5s`).

---

## 12. Verification, Testing, Backups & Live Proof

### Automated Test Commands & Verified Results
```powershell
# Backend (71 passed, 1 warning in 4.47s — StarletteDeprecationWarning httpx/httpx2)
backend\.venv\Scripts\python.exe -m pytest backend/tests -q

# Frontend presentation unit tests (5 passed, 0 failed in 202.66ms)
node --test frontend/tests/presentation.test.mjs

# Production dual-entry build (46 modules, 346ms)
npm --prefix frontend run build
```
*(Outputs: `dist/siege.html 0.48 kB`, `dist/assets/siege-DJWasI-I.css 11.49 kB`, `dist/assets/siege-CNmsT2ZI.js 65.69 kB`.)*

### Live End-to-End Proofs Completed
1. **Live HTTPS Two-Session Playwright E2E (`https://docker.tailfec4f0.ts.net`):** **PASS**, `pageerrors=0`. Verified bootstrap admin join, `.member-row` cards, reviewer invite + `Copy link` / `Copied` feedback, separate reviewer context, Critical demo case (`priority=Critical`, `wazuh_severity=High`, `synthetic=true`), `5` inline `aria-hidden` SVGs, `90` distinct canvas pixels, `Claim case`, `Investigate with AI` (`Possible successful access` + `Nemotron assisted`), draft edit/save/submit, `Awaiting Review` badge, reviewer approve & resolve, `Case history`, and API confirmation `status == "Resolved"`.
2. **Verified Screenshot:** `C:\Users\majdi\.gemini\antigravity\brain\e0e7f41a-f27b-44ca-b402-313ce23102c4\scratch\fortress-cutover-verified.png` (sanitized, zero tokens).
3. **Live Wazuh Detection → Fortress Case Proof:** Controlled SSH failures against `004 endpoint-majdi` (`192.168.0.19`) generated rule **`5712 L10`** (`sshd: brute force trying to get access to the system. Non existent user.`), automatically creating **1 live High (Ogre) case** (`3` detection IDs) in Fortress DB (subsequently cleaned when retiring `004`).
4. **Sole Target `006 | vigilance-target` Proof (`192.168.0.23` / `100.127.47.118`):**
   - `wazuh-agent 4.14.11-1` `status='connected'`, `last_keepalive` advancing, `journald` delivering `sshd` events.
   - Confirmed Indexer hits: `rule: 5715 L3 | dec: sshd | dstuser: target` (and `5740 L4`).
   - Fortress health: `{"status":"ok","monitor":"connected"}`.
   - `majdi@100.127.47.118` password auth blocked; `target@100.127.47.118` password auth working.
5. **Post-Cutover Endpoint Checks:**
   - `GET https://docker.tailfec4f0.ts.net/api/siege/health` → `HTTP 200` (`status: ok`, `monitor: connected`)
   - `GET https://docker.tailfec4f0.ts.net/api/siege/cases` → `HTTP 401` (unauthenticated)
   - `GET http://100.64.192.106:8080/api/v1/health` → unreachable (legacy stopped)

### Verified VM101 Backups (`/home/docker/backups/fortress-cutover-20261222/`, `chmod 700/600`)

| File | Size | SHA-256 | Restore Verification (`ON_ERROR_STOP=1`, temp DB dropped) |
| --- | ---: | --- | --- |
| `vigilance.sql` | `2,787,012` B | `4213e6dd22a2c54b77b97598a0c91ad7bd511cbf1792dfca34983f7cc18c2404` | `public.alerts=767`, `public.investigation_cases=3`, `public.response_requests=2`, `agents.cases=3` |
| `n8n.sql` | `854,692` B | `f6cd5d45164d32a353341a6000c1bb0cae88f0c9728ebc24a01e4fef1f419f3f` | Clean dump trailer verified (`15,374` lines) |
| `siege-staging.sql` | `39,678` B | `d616c99b15887f4d22db5937791a27245e7e671a8554c2882f72414584314fee` | `siege_cases=4`, `siege_evidence=56`, `siege_activity=26`, `siege_members=8` |
| `SHA256SUMS.txt` | `238` B | Checksum manifest | — |
| `inventory.txt` | `9,536` B | Containers, images, volumes, networks, ports, routes (no `.env` values) | — |

---

## 13. Live FYP Demo Guide & Rollback Procedures

### Live Demo Walkthrough (Works on Home WiFi OR Campus WiFi via Tailscale)
1. **Open Fortress:** [https://docker.tailfec4f0.ts.net/](https://docker.tailfec4f0.ts.net/) (admin `majdi` signed in; Izzat joins via **Team & setup → Invite reviewer → Copy link** in a separate browser/device).
2. **Trigger High (Ogre) live:** From PowerShell, run `ssh target@100.127.47.118` and enter a **wrong password** ~8–10 times across 3–4 sessions within 1–2 minutes. Within `5–15s`, an **Ogre (`High · L10`)** appears attacking **`vigilance-target`**.
3. **Investigate:** Click the Ogre → **Claim case** (net animation fires) → inspect **Overview / Evidence / Timeline** → click **Investigate with AI** (offline playbook drafts citations; live cases stay offline by default for privacy).
4. **Escalate to Critical (Dragon) live:** Run `ssh target@100.127.47.118` **once with the valid demo password** for `target` (triggers Wazuh rule `5715` after failure). Click **Refresh evidence** (or **Investigate with AI**) → Ogre transforms **in-place** into a **Dragon (`Critical`)** while `Wazuh severity` stays `High · L10`!
5. **Submit & Peer Review:** Save any edits → **Submit for review** (review cage drops). In Izzat's session: **Review queue** → verify evidence citations → enter reason → **Approve draft** → enter reason → **Close & resolve** (case dissolves and moves to **Case history**).
6. **Emergency Backup Demo:** If venue network blocks SSH, admin can click **Team & setup → Add High demo case** / **Add Critical demo case** (labeled `Demo`, uses Nemotron-assisted wording).
7. **Wazuh Dashboard (optional panel cross-check):** `https://100.101.92.94/` (or `https://majdi.tailfec4f0.ts.net/` — self-signed TLS over Tailscale).

### Rollback Commands (Zero Data Loss)
```sh
# Restore legacy Vigilance stack on VM101 (all volumes intact)
cd /home/docker/vigilance
docker compose -f compose.remote.yaml start

# Optional: restart profiled SOAR testbed container
docker compose -f compose.remote.yaml --profile soar-testbed start soar-testbed

# Stop Fortress independently (keeps siege-data volume)
cd /home/docker/vigilance-siege
docker compose -f compose.siege.yaml stop
```

---

## 14. Known Limitations, Trade-offs & Viva Q&A Notes

| Topic | Behavior / Trade-off | Viva Defense Note |
| --- | --- | --- |
| **Single-process backend** | Async draft jobs live in an in-memory `jobs` set (`api.py`). | Restarting clears interrupted jobs cleanly (`Draft interrupted`) for retry; scaling to multiple replicas would require a distributed queue. |
| **Indexer `DELETE /_search/scroll` `403`** | Least-privilege reader account cannot explicitly delete OpenSearch scroll contexts. | Safe and handled (`except httpx.HTTPError: pass`); scrolls auto-expire in 1 minute. Avoids granting excessive write permissions. |
| **4-container vs 2-container topology** | Fortress runs 4 containers (`frontend`, `backend`, `postgres`, `tunnel`) instead of 2. | Eliminated 8→4 containers (50% reduction) while keeping DB isolation and matching the Wazuh Indexer cert SAN (`IP:127.0.0.1`) without risky host-level PostgreSQL/systemd reconfiguration. |
| **`SIEGE_LEGACY_WAZUH_CA=true`** | Clears `ssl.VERIFY_X509_STRICT` flag only. | Lab Wazuh CA omits `keyUsage`; CA anchor, certificate chain, and `127.0.0.1` hostname verification remain fully enforced. |
| **Live cases default to offline playbook** | `SIEGE_CLOUD_LIVE` is unset. | Prevents transmitting real Wazuh telemetry to external cloud LLM APIs without explicit policy approval; Nemotron is active on synthetic demo fixtures. |
| **100-case pagination & `Draft summary` label** | `/cases` returns 100 rows per page (`next_offset`). In Playwright, `<label>` wraps `<textarea>`. | UI tests must call `getByLabel("Draft summary")` without `{ exact: true }` when textarea has content (matching `siege-flow.browser.cjs`). |
| **Target `target` password auth on Tailscale** | Enabled strictly via `User *,!target` on `100.127.47.118`. | Admin `majdi` and `root` remain key-only over Tailscale; `target` has no `sudo`/`docker` privileges. Revert from `/etc/ssh/sshd_config.bak-pre-target` after FYP defense if desired. |
| **Docs note (`FORTRESS_CUTOVER_HANDOFF.md`)** | Pre-dates agent `006` enrollment. | `006 | vigilance-target` setup, `001–005` removal, and `target` user hardening were completed right after cutover and are fully captured in this reference document. |

---

## 15. Feature Update — SOC Investigation Improvements (`feat/fortress-soc-improvements`)

Pushed to GitHub (`origin/feat/fortress-soc-improvements`, `6497042`) and **deployed/verified on VM101** (`https://docker.tailfec4f0.ts.net/`, pre-deploy DB & file backups in `/home/docker/backups/fortress-soc-20261222/`). Full details, SQL migration/rollback, backup SHA-256, screenshots, and Section 8 matrix live in [FORTRESS_SOC_IMPROVEMENTS_HANDOFF.md](FORTRESS_SOC_IMPROVEMENTS_HANDOFF.md).

- **P0-1 Automatic Preliminary Context (`collect.py`, `store.py`, `api.py`):** Bounded, coalesced, offline-only `ContextCoordinator` enriches active non-synthetic cases after detections (`context_attempted` and `context_checked` columns added idempotently via `ensure_schema(engine)`). Stale background results are discarded on version mismatch; no-change repeats never bump `evidence_version`.
- **P0-2 Investigation Snapshot (`store.py`, `playbook.py`, `main.jsx`, `siege.css`):** Unclaimed Overview panel shows `priority_reason`, separate `Wazuh severity` vs `Fortress priority`, coverage label, observed counts (never misleading zeros when unchecked), `Post-login activity: Not checked`, stale-draft notices, and a read-only preliminary assessment with clickable citations.
- **P0-3 Structured Case Disposition (`playbook.py`, `api.py`, `main.jsx`, `siege.css`):** Five structured dispositions (`suspected_attempt`, `possible_compromise`, `benign_activity`, `false_positive`, `insufficient_evidence`) stored inside `draft`/`submitted` JSON with server-side `422` validation, required escalation `handoff_note` on `possible_compromise`, and `Not recorded (legacy case)` for older rows.
- **P1 Professional Case Queue (`api.py`, `main.jsx`, `siege.css`):** Backend SQL filtering (`priority`, `status`, `endpoint`, `ownership`), sorting (`recent`, `priority`), and `25`/page pagination with `total`/`next_offset` in the `Cases` dialog.
- **Local Verification Results:** `pytest backend/tests -q` → `80 passed, 5 warnings`; `node --test frontend/tests/presentation.test.mjs` → `5 pass, 0 fail`; `npm --prefix frontend run build` → `built in 406ms`; both Playwright E2E scripts passed with `0` page errors (`docs/screenshots/01..05-*.png`).
- **Scope Preserved:** FYP 1 remains strictly scoped to read-only SSH brute-force investigation (no SOAR, no endpoint blocking, no extra agents, no cloud AI during background context retrieval).

## Attack status and known machines

Every case view carries three extra fields:

- `last_attempt`: the newest evidence record (failure, success or alarm) Fortress holds for the case.
- `attempts_per_minute`: login attempts (failures and successes) in the 10 minutes before `last_attempt`, divided by the minutes they span (at least 1). `null` with fewer than two attempts.
- `known_source`: the most specific known-machine entry whose address or range contains the case IP, or `null`.

The UI labels a case **Still active** when the last attempt is at most 5 minutes old, **Quiet for N min** up to 30 minutes, and **Stopped** after that, and says how long ago Wazuh was last checked. A check older than 5 minutes is flagged, because newer attempts may not have been collected yet. Known machines are named on the case, but the analyst still picks the outcome: a known machine is a lead, not a verdict.
