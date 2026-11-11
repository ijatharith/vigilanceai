---
title: Architecture and Data Flow
tags: [vigilance, architecture, data-flow, docker]
status: current
updated: 2026-11-10
---

# Architecture and Data Flow

> [!abstract] Goal
> See how every service communicates and where decisions, data and credentials belong.

## Container architecture

```mermaid
flowchart LR
    Endpoint[Monitored endpoint] -->|1514 telemetry\n1515 enrollment| WM[Wazuh Manager]
    WM --> WI[Wazuh Indexer]
    WI --> WD[Wazuh Dashboard]
    Browser[Browser] -->|8080| FE[Vigilance Frontend]
    FE -->|/api/v1| BE[Vigilance Backend]
    BE --> PG[(PostgreSQL)]
    BE --> WM
    BE --> WI
    BE -->|Bearer token| API[Agents API]
    API --> PG
    Worker[Agents Worker] -->|lease jobs| PG
    Worker --> WM
    Worker --> WI
    Worker -. optional .-> LLM[Cloud LLM]
    Worker -. gated hash only .-> VT[VirusTotal]
    BE -->|approved request| N8N[n8n]
    N8N -->|authenticated callback| BE
```

## Why there are two agent containers

The `agents-api` container accepts requests quickly and persists a job. The `agents-worker` container performs the slower investigation separately.

This is a normal service-and-worker architecture:

1. The API validates the request.
2. The API creates a case and queued job in PostgreSQL.
3. The worker claims the job using a lease.
4. The worker sends heartbeats while processing it.
5. Results and evidence are saved to PostgreSQL.
6. The website polls for status and then displays the report.

If the worker stops during a job, the expiring lease allows recovery instead of silently losing the investigation.

## Investigation flow

```mermaid
sequenceDiagram
    participant U as Analyst
    participant F as Website
    participant B as Backend
    participant A as Agents API
    participant D as PostgreSQL
    participant W as Worker
    participant Z as Wazuh
    U->>F: Investigate alert
    F->>B: POST investigation
    B->>A: Authenticated job submission
    A->>D: Save case and queued job
    A-->>B: case ID and status
    W->>D: Lease queued job
    W->>Z: Bounded evidence queries
    W->>D: Save evidence and agent results
    F->>B: Poll status/report
    B->>A: Read case/report
    A-->>F: Structured report
    U->>F: Review and update case lifecycle
```

## Response flow

Investigation and response are deliberately separated.

```mermaid
sequenceDiagram
    participant U as Analyst
    participant B as Backend
    participant N as n8n
    participant D as PostgreSQL
    U->>B: Create response request from case
    B->>D: Save pending approval
    U->>B: Approve or reject
    alt Approved and allowlisted
        B->>N: Signed webhook payload
        N->>N: Validate action and dry-run policy
        N->>B: Authenticated completion callback
        B->>D: Save result and audit event
    else Rejected
        B->>D: Save rejection and audit event
    end
```

An LLM is never on this execution path.

## Storage ownership

| Data | Owner |
| --- | --- |
| Raw Wazuh alerts and Wazuh security state | Wazuh Indexer volume |
| Wazuh manager configuration, logs and queues | Wazuh Manager volumes |
| Synced alert summaries | Vigilance PostgreSQL tables |
| Analyst cases and lifecycle | Vigilance backend tables |
| Immutable application audit events | Vigilance backend tables |
| Agent jobs, leases, evidence and reports | PostgreSQL `agents` schema |
| Per-agent model assignments | PostgreSQL `agents` schema |
| VirusTotal reputation cache | PostgreSQL `agents` schema |
| n8n workflows and executions | n8n PostgreSQL database and n8n volume |

## Network boundaries

The Docker network is named `vigilance`. Containers use service names such as `postgres`, `wazuh.manager`, `wazuh.indexer`, `agents-api` and `n8n`.

Host ports are for your browser or endpoint agents:

| Host port | Service | Exposure |
| --- | --- | --- |
| 8080 | Vigilance website | localhost only |
| 8000 | Backend API | localhost only |
| 8100 | Agents API | localhost only |
| 5678 | n8n editor | localhost only |
| 8443 | Wazuh Dashboard | localhost only |
| 9200 | Wazuh Indexer API | localhost only |
| 55200 | Wazuh Manager API | localhost only |
| 5432 | PostgreSQL | localhost only |
| 1514/TCP | Wazuh agent events | network reachable |
| 1515/TCP | Wazuh enrollment | network reachable |
| 514/UDP | Optional syslog input | network reachable |

Wazuh normally uses internal Manager API port `55000`. This workstation maps it to host port `55200` because Windows reserves a range containing 55000.

## Trust model

- The browser trusts only the Vigilance backend API.
- The browser never receives database, Wazuh, n8n or provider credentials.
- The backend authenticates to the agents API using a bearer token.
- The backend and n8n use different webhook and callback tokens.
- The worker receives provider keys from environment variables.
- Agent tools revalidate host, user, indicator, IP and time-window scope.
- Tool results become evidence records before claims are accepted.

Next: [[03 - Preparation and Requirements]]

