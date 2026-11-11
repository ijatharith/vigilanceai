# Security

- The agents API requires a constant-time bearer-token comparison. Liveness and readiness are the only unauthenticated routes.
- Model credentials come only from the process environment. Catalog requests require HTTPS, reject redirects and refuse cross-origin pagination.
- Tool schemas use Pydantic validation. Tools enforce authorized hosts, users, indicators, IPs and time windows again before querying.
- Wazuh Indexer queries use fixed fields and allowlisted index patterns. No free-form query string is accepted from a model.
- Static file analysis rejects paths outside the configured root, oversized files and unsafe access. It never executes a sample.
- VirusTotal accepts only MD5, SHA-1 or SHA-256, never uploads samples, requires evidence-based justification and caches results in PostgreSQL.
- PostgreSQL workers use bounded retries, expiring leases and periodic heartbeats.
- Evidence claims are linked to stored evidence IDs and machine-checked where a typed claim is supplied.
- Agents have no response or n8n tool. `response_executed` must remain false.

Cloud model use sends bounded case context and tool results to the selected provider. Operators must choose providers and retention settings appropriate for their data policy. Docker's local port binding is not a substitute for user authentication when deploying to a shared network.
