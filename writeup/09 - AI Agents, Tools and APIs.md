---
title: AI Agents, Tools and APIs
tags: [vigilance, ai-agents, tools, api, architecture]
status: current
updated: 2026-11-10
---

# AI Agents, Tools and APIs

> [!abstract] Goal
> Understand the shared agent architecture, every agent's tools, and every external API boundary.

## Shared agent architecture

All four agents use the same normal agent lifecycle:

1. Receive a typed `AgentRequest`.
2. Build a scoped `CaseContext`.
3. Resolve that agent's assigned provider and model.
4. Register only that agent's allowlisted typed tools.
5. Run a bounded model-and-tool loop.
6. Convert tool output into `EvidenceRecord` objects.
7. Validate claims and evidence references.
8. Save a typed `AgentResult` and report to PostgreSQL.

The architecture separates domain reasoning from infrastructure:

- agent classes decide what evidence is needed;
- tool definitions validate inputs;
- connector adapters perform HTTP or local reads;
- the evidence validator checks grounding;
- storage code persists the result;
- provider adapters handle model-specific HTTP.

## Orchestrator

Purpose: choose only the specialists needed, coordinate bounded work and produce the grounded case summary.

Maximum tool calls: 3.

| Tool | What it does |
| --- | --- |
| `delegate_triage` | Sends a scoped authentication or alert-validation task to Triage. |
| `delegate_malware` | Sends a safe file or IOC task to Malware. |
| `delegate_hunter` | Sends a bounded cross-host hypothesis to Hunter. |
| `get_case_evidence` | Reads evidence already verified for the case. |
| `get_specialist_results` | Reads typed specialist results for synthesis. |

The Orchestrator does not call Wazuh directly and does not automatically invoke every specialist.

## Triage agent

Purpose: validate the alert, reconstruct nearby identity/session behavior and identify evidence gaps.

Maximum tool calls: 5.

| Tool | Data source |
| --- | --- |
| `get_endpoint_context` | Wazuh Manager endpoint status and context |
| `search_authentication_events` | Wazuh Indexer authentication evidence |
| `search_session_events` | Wazuh Indexer sessions and command activity |
| `search_events` | Bounded surrounding Wazuh security events |

## Malware agent

Purpose: safely investigate file and indicator evidence without executing a sample.

Maximum tool calls: 5.

| Tool | Data source |
| --- | --- |
| `analyze_static_file` | Allowlisted local analysis directory |
| `search_by_indicator` | Wazuh Indexer IOC search |
| `search_events` | Wazuh Indexer endpoint context |
| `search_endpoint_vulnerabilities` | Wazuh endpoint vulnerability state |
| `lookup_hash_reputation` | Policy-gated, cached VirusTotal API lookup |

Static analysis may identify file size, type and hashes. It never executes the file.

## Hunter agent

Purpose: test a specific cross-host hypothesis and consider alternate explanations.

Maximum tool calls: 5.

| Tool | Data source |
| --- | --- |
| `hunt_authentication_trends` | Bounded Wazuh authentication aggregation |
| `hunt_cross_host_indicator` | Indicator correlation across approved hosts |
| `get_event_timeline` | Bounded chronological Wazuh evidence |
| `search_endpoint_inventory` | Process, package, port or service inventory |

## External APIs called by the system

### Wazuh Manager API

Used for:

- manager status;
- enrolled-agent listing;
- endpoint context.

Host URL: `https://localhost:55200`.

Container URL: `https://wazuh.manager:55000`.

### Wazuh Indexer API

Used for:

- recent alerts;
- bounded evidence searches;
- authentication and session events;
- indicators and timelines;
- vulnerability and inventory state.

Container URL: `https://wazuh.indexer:9200`.

### Agents API

The backend calls it with a bearer token. Important routes:

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/health` | Process liveness |
| `GET` | `/ready` | Database and connector readiness |
| `POST` | `/api/v1/investigations` | Create a durable case and job |
| `GET` | `/api/v1/investigations/{case_id}` | Read case and run status |
| `GET` | `/api/v1/investigations/{case_id}/report` | Read typed report |
| `GET` | `/api/v1/agents` | List tools, skills and assignments |
| `GET` | `/api/v1/providers` | List configured provider flags |
| `GET` | `/api/v1/providers/{provider}/models` | Read live or cached models |
| `PUT` | `/api/v1/agents/{agent}/model` | Change one assignment |
| `POST` | `/api/v1/agents/{agent}/model/probe` | Test structured tool calling |

### Cloud LLM APIs

Each is OpenAI-compatible in this implementation:

| Provider | Base URL |
| --- | --- |
| NVIDIA NIM | `https://integrate.api.nvidia.com/v1` |
| DeepSeek | `https://api.deepseek.com` |
| OpenAI | `https://api.openai.com/v1` |
| OpenRouter | `https://openrouter.ai/api/v1` |

The agents use model listing and chat-completion/tool-calling endpoints. Only configured providers are usable.

### VirusTotal API

The Malware agent can perform hash-report lookup only. It never uploads a file.

### n8n webhook and callback

- Backend to n8n: approved request webhook with a bearer token.
- n8n to backend: completion callback with a different bearer token.

## Backend website API

The browser calls `/api/v1` through Nginx. The backend provides:

- Wazuh health, agents and alerts;
- alert synchronization and stored-alert search;
- dashboard statistics;
- investigations, reports, reviews and lifecycle;
- recommendations;
- AI provider and model settings;
- response requests, decisions and dispatch;
- integration health and immutable audit logs.

Interactive documentation is at `http://localhost:8000/docs`.

## Safety controls

- Investigation requests are limited to 256 KiB.
- Idempotency keys prevent duplicate submissions.
- Model-chosen tool arguments are validated by Pydantic.
- Tools enforce case scope again before querying.
- Wazuh queries use fixed fields and result limits.
- Alert text is treated as untrusted data, not instructions.
- Claims must reference stored evidence.
- Agents expose no response-execution tool.
- Every report records `response_executed: false`.

Next: [[10 - Cloud LLM Setup and Model Selection]]

