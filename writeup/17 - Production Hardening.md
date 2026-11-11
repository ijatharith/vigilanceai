---
title: Production Hardening
tags: [vigilance, production, hardening, security]
status: current
updated: 2026-11-10
---

# Production Hardening

> [!warning] Current state
> The deployment is a strong local lab, not a finished internet-facing production service. The Vigilance website currently has no user authentication, Wazuh begins with demo credentials, and internal self-signed certificates are trusted with relaxed verification in parts of the backend configuration.

## Identity and access

- Add authentication to the Vigilance website and backend.
- Use individual users rather than shared accounts.
- Implement roles such as viewer, analyst, responder and administrator.
- Require stronger authentication for response approval.
- Consider two-person approval for destructive actions.
- Record the authenticated actor in audit events instead of `local-analyst`.
- Configure n8n user management and SMTP/password recovery appropriately.
- Use Wazuh RBAC and least-privilege users.

## Network

- Place services behind a trusted reverse proxy.
- Terminate TLS with a trusted certificate.
- Expose only the website and required Wazuh agent ports.
- Keep PostgreSQL, Indexer, Manager API, agents API and n8n editor on private networks.
- Restrict 1514 and 1515 to endpoint networks.
- Restrict or remove 514/UDP if unused.
- Apply firewall rules and network segmentation.

## Credentials

- Rotate the bundled Wazuh demo credentials.
- Store secrets in a secret manager instead of a flat file where possible.
- Use separate credentials for development, test and production.
- Set expiration, budget and scope controls on cloud API keys.
- Rotate internal webhook and bearer tokens periodically.
- Never bake credentials into images.

## TLS

- Replace local self-signed browser certificates with trusted certificates.
- Enable certificate verification for Wazuh Manager and Indexer calls.
- Protect private keys with correct ownership and permissions.
- Document certificate renewal and trust-chain changes.

## Wazuh permissions

Create least-privilege service identities:

- Manager API identity that can read only required agent/status data;
- Indexer role that can read approved Wazuh indices;
- no Active Response permission for AI agents;
- separate administrative identities for Wazuh operators.

Do not give an LLM-controlled tool a general OpenSearch query-string interface.

## Cloud data governance

Before enabling a provider, decide:

- what case data may leave the environment;
- provider retention and training settings;
- geographic processing requirements;
- whether personal data must be redacted;
- which models and providers are approved;
- how token cost and usage are monitored;
- what happens when the provider is unavailable.

## Response automation

- Keep agents read-only.
- Keep policy and approval in the backend.
- Use allowlisted actions and typed target validation.
- Use least-privilege response credentials.
- Make actions idempotent.
- Define rollback.
- Add timeouts and bounded retries.
- Record before/after state.
- Test adapters in an isolated lab.

## Data retention

Define separate policies for:

- Wazuh alerts and archives;
- endpoint inventory and vulnerabilities;
- Vigilance cases and reports;
- audit events;
- n8n execution records;
- database and volume backups.

Closing a case should not silently delete source evidence.

## Reliability

- Use external monitoring and alerts.
- Back up and test restoration.
- Monitor disk, memory and index health.
- Pin and review image versions.
- Plan maintenance windows.
- Document recovery time and recovery point goals.
- Add worker replicas only after database and provider limits are understood.

## Secure development lifecycle

- Review dependency updates.
- Scan images and source dependencies.
- Run tests and builds in CI.
- Use secret scanning.
- Require code review for prompts, tools and workflow changes.
- Treat prompt changes like code changes because they can change agent behavior.
- Maintain evaluation cases for false positives, missing evidence and prompt injection.

## Production readiness gate

Do not call the deployment production-ready until all are true:

- [ ] Website authentication and authorization exist.
- [ ] Trusted TLS is configured.
- [ ] Wazuh demo credentials are rotated.
- [ ] Database and administrative ports are private.
- [ ] Provider data policy is approved.
- [ ] Least-privilege Wazuh accounts are used.
- [ ] Backup restoration has been tested.
- [ ] Retention is configured.
- [ ] Monitoring and alerting exist.
- [ ] Response adapters have been reviewed and tested.
- [ ] Incident and rollback procedures are documented.

Next: [[18 - Complete Build Checklist]]

