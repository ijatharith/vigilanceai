# Architecture

VIGIL is deployed as an API process and an independent worker process. Both use the same Python package and PostgreSQL `agents` schema.

```mermaid
flowchart LR
    Backend[Vigilance backend] -->|Bearer API| API[Agents API]
    API --> DB[(PostgreSQL agents schema)]
    Worker[Agents worker] -->|lease jobs| DB
    Worker --> Graph[LangGraph workflow]
    Graph --> Orchestrator
    Orchestrator --> Triage
    Orchestrator --> Malware
    Orchestrator --> Hunter
    Triage --> Wazuh[Wazuh Manager and Indexer]
    Malware --> Wazuh
    Malware --> VT[Selective cached VirusTotal hash lookup]
    Hunter --> Wazuh
    Triage --> Validator[Evidence validator]
    Malware --> Validator
    Hunter --> Validator
    Validator --> DB
```

All agent modules implement `BaseAgent`. The shared lifecycle resolves the assigned model, constructs scoped context, registers only allowlisted typed tools, runs a bounded feedback loop, persists evidence, validates claims and saves a typed `AgentResult`.

Workers use owner and expiry leases with heartbeats. PostgreSQL job claiming uses `FOR UPDATE SKIP LOCKED`, so additional workers can be added without double-claiming a job. Payload-bound idempotency keys prevent duplicate webhook submissions.

Provider HTTP, Wazuh HTTP, file analysis and threat intelligence are adapters. Domain agents do not contain credentials or raw HTTP calls. The API exposes model catalogs and assignments so the main website remains the only operator interface.
