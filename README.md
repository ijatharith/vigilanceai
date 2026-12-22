# Vigilance Fortress

Vigilance Fortress is a read-only, evidence-linked SSH brute-force investigation workspace layered over an existing Wazuh SIEM deployment (FYP 1 - `BICS 4321`, Project ID `18023D`).

It separates intrusion detection (kept in Wazuh) from case investigation, context verification, and independent human review.

## Team and Course

- **Project ID:** `18023D`
- **Course:** `BICS 4321` (BCS FYP 1, Semester 1 2026/2027) - System Development
- **Members:**
  - Majdi Ahmadi Bin Mohd Zohdi (`2417185`)
  - Muhammad Izzat Harith Bin Rosli (`2411761`)
- **Supervisor:** Assoc. Prof. Ts. Dr. Hafizah Binti Mansor
- **Institution:** Department of Computer Science, Kulliyyah of Information and Communication Technology (KICT), International Islamic University Malaysia (IIUM)

## Key Capabilities (FYP 1)

- **Read-only Wazuh integration:** Polls Wazuh Manager for eligible enrolled Linux OpenSSH endpoints (up to 4 active slots) and queries Wazuh Indexer through a private SSH tunnel without altering source alerts.
- **Deduplication and case grouping:** Normalizes and deduplicates detections globally (`siege_detection_ids`) and groups related SSH brute-force records within a 15-minute overlap window using endpoint, source IP, and account identity.
- **Contextual escalation:** Preserves original Wazuh rule severity while computing a separate Fortress investigation priority. Linked authentication success after failure (including Rule `40112`, Level 12) escalates the case from High (Ogre) to Critical (Dragon).
- **Deterministic playbook with optional sanitized AI:** An offline SSH brute-force playbook produces the structured assessment, observations, evidence references, and limitations. Optional NVIDIA NIM (`nvidia/nemotron-3.5-lightning-30b-a3b`) wording and advisory disposition/hand-off suggestions run strictly outside the decision path and receive only sanitized counts, timing offsets, rule IDs, coverage state, and limitations (no IPs, usernames, hostnames, or raw logs).
- **Independent two-person review:** Enforces role and identity separation (`admin`, `analyst`, `reviewer`). Owners and draft authors cannot self-approve or resolve their own cases, and stale evidence versions block submission and approval.
- **Operational awareness and admin setup:** Supports username/password sign-in (`scrypt`), invite-only onboarding, Admin Activity Log, Known Machines (`/known`) labeling, `"Is it still happening?"` attempt-rate indicator, Rule `40112` guide, case deletion with audit trail, and an admin-configured Wazuh Dashboard shortcut link with non-secret note.
- **10-table PostgreSQL schema:** `siege_members`, `siege_tokens`, `siege_auth_events`, `siege_known_sources`, `siege_endpoints`, `siege_monitor`, `siege_cases`, `siege_evidence`, `siege_detection_ids`, and `siege_activity`.

## Deployment (`compose.siege.yaml`)

Vigilance Fortress runs as four isolated Docker Compose services on the application VM, exposed privately over Tailscale HTTPS:

- `frontend` - Nginx + React/Canvas pixel-art Fortress interface
- `backend` - FastAPI API, collector, deterministic playbook, and review workflow
- `postgres` - PostgreSQL persistent case, evidence, auth, and activity storage
- `tunnel` - Private SSH tunnel for read-only Wazuh Indexer queries

```powershell
# Validate compose configuration
docker compose -f compose.siege.yaml config

# Start or rebuild Fortress services
docker compose -f compose.siege.yaml up --build -d
docker compose -f compose.siege.yaml ps
```

Never commit `.env`, API keys, invite tokens, passwords, or private SSH keys.

## Verification

```powershell
# Backend tests (pytest)
backend\.venv\Scripts\python.exe -m pytest backend/tests -q

# Frontend unit tests (Node test runner)
node --test frontend/tests/presentation.test.mjs frontend/tests/sound.test.mjs frontend/tests/alerts.test.mjs frontend/tests/activity.test.mjs frontend/tests/ambience.test.mjs frontend/tests/rules.test.mjs

# Frontend production build
npm --prefix frontend run build
```

## Repository Layout

### Active FYP 1 (Vigilance Fortress)

```text
backend/app/siege/       FastAPI endpoints, collector, playbook, and 10-table SQLAlchemy store
backend/tests/           Backend unit, workflow, security, and regression tests
frontend/src/siege/      React + Canvas Fortress UI, rules guide, activity, alerts, audio
frontend/siege.html      Fortress entry page
frontend/tests/          Frontend unit tests and browser flow tests
compose.siege.yaml       Active 4-service Vigilance Fortress deployment
docs/                    Reference docs, screenshots, specs, plans, and archived handoffs
docs/archive/            Archived root handoff markdown files
```

### Legacy / FYP 2 Foundation

These directories are preserved in-tree for reference, regression tests, and potential FYP 2 expansion (adaptive SOAR response and multi-agent investigation), and are not part of the active FYP 1 read-only Fortress workflow:

```text
agents/vigil-agents/     Multi-agent LangGraph investigation service (future FYP 2)
backend/app/api/         Legacy REST API endpoints
frontend/src/pages/      Legacy multi-page analyst dashboard
infra/n8n/               Approval-gated response workflow (dry-run foundation)
infra/wazuh/             Wazuh TLS, Active Response, and testbed configuration
infra/postgres/          Legacy database initialization
compose.yaml             Legacy local all-in-one stack
compose.remote.yaml      Legacy remote-lab stack
docker-compose.yml       Legacy single-host Compose file
writeup/                 Historical setup guides
context.md/              Historical project notes
```

## Scope Note

FYP 1 focuses strictly on read-only SSH brute-force investigation over enrolled Linux OpenSSH endpoints. Automated endpoint containment, active SOAR execution, additional attack types, and AI agent protection are outside the current FYP 1 scope and reserved for FYP 2.
