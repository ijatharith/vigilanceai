---
title: n8n Response Automation
tags: [vigilance, n8n, soar, response, approval]
status: current
updated: 2026-11-10
---

# n8n Response Automation

> [!abstract] Goal
> Understand why n8n is included, how the safe workflow operates, and what is required before any live response.

## Is n8n required?

n8n is not required for evidence collection or AI investigation. Wazuh, PostgreSQL, the backend and the agent services can investigate without it.

n8n is useful when you want an explicit, visible workflow for approved response actions, callbacks, integrations and future expansion.

Its boundary is intentionally narrow:

- Vigilance backend owns policy and approval.
- n8n executes an already-approved allowlisted request.
- AI agents cannot call n8n.

## Current workflow

The file is:

```text
infra/n8n/workflows/vigilance-response.json
```

Docker imports and publishes **Vigilance Approved Response** automatically.

The workflow has three main nodes:

1. **Approved response webhook** receives a backend request.
2. **Validate and execute allowlisted action** checks authentication, identity, allowlist and dry-run policy.
3. **Record completion in Vigilance** calls the authenticated backend callback.

## Allowlisted action types

- `document_finding`
- `isolate_endpoint`
- `block_ip`
- `disable_user`
- `collect_forensics`

In the current deployment, dry-run mode rejects live execution. It validates the request and returns a message that no endpoint change was made.

## Human approval flow

1. An analyst opens an existing Vigilance case.
2. The analyst creates a response request with action, target and reason.
3. The backend validates target format and computes an idempotency key.
4. The request is stored as `pending_approval`.
5. A human approves or rejects it in the website.
6. Only an approved request is sent to n8n.
7. n8n validates the backend bearer token and action allowlist.
8. n8n completes the dry run.
9. n8n calls the backend using a separate callback token.
10. The backend records completion and an audit event.

## Request states

```text
pending_approval
  |-- reject --> rejected
  `-- approve --> approved --> dispatched --> dry_run_completed
                                      |----> succeeded (future live adapter)
                                      `----> failed
```

## First n8n login

Open `http://localhost:5678` and create the required owner account. The project uses PostgreSQL for n8n data and a named volume for its persistent instance state.

Verify the workflow is active:

1. Open **Workflows**.
2. Open **Vigilance Approved Response**.
3. Confirm it is published/active.
4. Do not edit the production copy without exporting and versioning the change.

## Authentication tokens

| Token | Direction |
| --- | --- |
| `N8N_WEBHOOK_TOKEN` | Vigilance backend to n8n |
| `N8N_CALLBACK_TOKEN` | n8n to Vigilance backend |

Using two tokens prevents one compromised direction from automatically authorizing the other.

## Idempotency

The backend hashes either a supplied idempotency key or the request material. Repeating the same request returns the existing record instead of creating a second action.

This is essential for endpoint isolation, account disabling and other actions that must not be duplicated by a retry.

## Before enabling a live action

Do not merely change `N8N_DRY_RUN=false`. Complete all of these first:

- [ ] Implement the environment-specific adapter.
- [ ] Use a least-privilege service credential.
- [ ] Restrict valid targets.
- [ ] Require an authenticated analyst identity.
- [ ] Require an appropriate role for approval.
- [ ] Prevent the requester from approving their own high-risk action where required.
- [ ] Define timeout and retry behavior.
- [ ] Make the action idempotent.
- [ ] Define rollback or recovery.
- [ ] Record before and after state.
- [ ] Test in a disposable lab.
- [ ] Obtain organizational authorization.

## Troubleshooting n8n

```powershell
docker compose ps n8n
docker compose logs --tail 200 n8n
curl.exe http://127.0.0.1:5678/healthz
```

Check active workflow state in the n8n database:

```powershell
docker compose exec -T postgres psql -U vigilance -d n8n -c 'SELECT id, name, active FROM workflow_entity;'
```

## Official reference

- [n8n Docker installation](https://docs.n8n.io/deploy/host-n8n/install-options/install-with-docker/)
- [n8n self-hosted user management](https://docs.n8n.io/deploy/host-n8n/configure-n8n/user-management/)

Next: [[13 - Using the Website and Handling Cases]]

