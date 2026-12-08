# VIGIL Agents

VIGIL Agents is the evidence-grounded investigation subsystem used by Vigilance. It is an API and worker service, not an interactive CLI.

## Runtime

- FastAPI accepts authenticated investigation jobs and model-setting requests.
- PostgreSQL stores jobs, leases, cases, evidence, results, reports, model assignments and threat-intelligence cache entries in the `agents` schema.
- A LangGraph worker validates the job and runs the Orchestrator.
- The Orchestrator selectively delegates to Triage, Malware and Hunter agents.
- Every agent uses the same bounded tool runtime, scope enforcement, evidence validator and typed output contracts.

The API and worker are launched by the root `compose.yaml`. Provider credentials are environment-only. Model assignments are changed through the Vigilance website and stored without credentials.

## Safety boundary

- Wazuh queries are read-only and field-scoped.
- Alert and log text is treated as untrusted data.
- File analysis is static and restricted to an allowlisted directory.
- VirusTotal is hash-only, policy-gated and cached. Files are never uploaded.
- Agent reports always require analyst review and always record `response_executed: false`.
- Agents cannot call n8n or remediation APIs.

## Local tests

```powershell
python -m venv .venv
.\.venv\Scripts\python -m pip install -e ".[dev]"
.\.venv\Scripts\python -m pytest
```

Tests use temporary SQLite databases. Deployed API and worker processes use `VIGIL_DATABASE_URL` and must share PostgreSQL.

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [API reference](docs/API_REFERENCE.md)
- [Security](docs/SECURITY.md)
- [Wazuh integration](docs/WAZUH_INTEGRATION.md)
- [n8n boundary](docs/N8N_INTEGRATION.md)
- [Plugin contract](docs/PLUGINS.md)
