---
title: Vigilance Glossary
tags: [vigilance, glossary, beginner]
status: current
updated: 2026-11-10
---

# Vigilance Glossary

| Term | Meaning in this project |
| --- | --- |
| Agent | A bounded AI reasoning component with a specific purpose and allowlisted tools. |
| Alert | A Wazuh event that matched a rule and was assigned a level. |
| API | A structured way for software services to communicate. |
| API key | A secret credential used to call an external provider. |
| Audit event | Append-only record of an important application action. |
| Backend | FastAPI service that enforces application policy and connects integrations. |
| Bearer token | Secret sent in an HTTP Authorization header. |
| Case | Human-trackable investigation record associated with an alert or manual event. |
| CLI | Command-line interface. The old per-agent CLIs were removed from the current system. |
| Cloud LLM | Externally hosted language model used for optional agent reasoning. |
| Compose | Docker feature that defines and runs a group of related containers. |
| Container | Isolated process created from an image. |
| Correlation | Connecting events across time, users, hosts or indicators. |
| Dry run | Validation and simulation that makes no endpoint change. |
| Endpoint | A monitored workstation, server or other device. |
| Evidence record | Normalized, stored result from a trusted tool query. |
| False positive | Alert or detection that does not represent the suspected malicious activity. |
| FastAPI | Python web framework used by the backend and agents API. |
| FIM | File Integrity Monitoring, which detects selected file changes. |
| Frontend | React website presented to the analyst. |
| Hash | Fixed-length fingerprint such as SHA-256 used to identify file content. |
| Health check | A probe that confirms a process or dependency is usable. |
| Hypothesis | A possible explanation tested against evidence. |
| IOC | Indicator of compromise, such as a suspicious hash, IP or domain. |
| Idempotency | Guarantee that retrying the same logical request does not create duplicate effects. |
| Indexer | Wazuh/OpenSearch service that stores and searches security data. |
| Investigation job | Durable unit of work accepted by the agents API and claimed by the worker. |
| LangGraph | Workflow library used for the explicit prepare and investigate stages. |
| Lease | Time-limited worker ownership of a queued job. |
| LLM | Large language model. |
| Manager | Wazuh server component for enrollment, agent connections, analysis and API. |
| n8n | Workflow automation platform used after human response approval. |
| OpenAI-compatible | API shape modeled after common OpenAI chat, model and tool endpoints. |
| Orchestrator | Agent that selects specialists and synthesizes their evidence-grounded results. |
| PostgreSQL | Relational database used for durable application, agent and n8n data. |
| Prompt injection | Untrusted text attempting to alter an AI system's instructions or behavior. |
| Pydantic | Python validation library used for typed requests, tool inputs and results. |
| RBAC | Role-Based Access Control. |
| Retention | Policy defining how long data is stored. |
| SOC | Security Operations Center. |
| SOAR | Security Orchestration, Automation and Response. n8n provides the limited workflow layer here. |
| Specialist | Triage, Malware or Hunter agent delegated a focused task. |
| Structured tool call | Model output selecting an allowlisted function with validated arguments. |
| Triage | Initial validation and prioritization of an alert or case. |
| VirusTotal | External reputation service optionally queried by file hash. |
| Volume | Docker-managed persistent storage that survives container recreation. |
| Wazuh agent | Software installed on a monitored endpoint. |
| Wazuh Dashboard | Native Wazuh web interface. |
| Worker | Background service that leases and executes investigation jobs. |
| WSL2 | Windows Subsystem for Linux version 2, used by Docker Desktop's Linux backend. |

Return to [[00 - START HERE - Current Vigilance System]].

