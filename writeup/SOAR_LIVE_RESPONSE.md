# SOAR live response: operator runbook

How Vigilance turns an approved response request into a real, reversible action on a Wazuh endpoint, and how to keep that safe.

Design: `docs/superpowers/specs/2026-12-06-soar-live-response-design.md`.

## How it works

```text
Analyst creates request (SOAR page) -> backend policy check -> pending_approval
Analyst approves -> backend re-checks policy -> n8n webhook (202)
n8n re-checks policy
  dry-run: records the exact Wazuh call it would make        -> "Dry run completed"
  live:    Wazuh API PUT /active-response -> script on agent -> "Accepted by Wazuh — endpoint execution not verified"
  error:   any failed step                                    -> "Failed: <reason>"
```

AI agents cannot create, approve or dispatch requests.

"Accepted by Wazuh — endpoint execution not verified" (including for undo actions) means Wazuh accepted the command for delivery to the agent. It does not prove the agent finished or reversed the action. The script writes one JSON line per run to the agent's `active-responses.log`, which Wazuh ships to the manager. Check that line, or the endpoint itself, for the outcome.

## Actions

| Action | Endpoint script | Undo action |
|---|---|---|
| Block IP | `vigilance-block-ip` (iptables chain `VIGILANCE` / firewall rules `Vigilance-Block-<ip>`) | Unblock IP |
| Isolate endpoint | `vigilance-isolate` (only the Wazuh manager stays reachable) | Release endpoint |
| Disable user | `vigilance-user` (`usermod -L` + expiry / `net user /active:no`) | Re-enable user |
| Collect forensics | `vigilance-forensics` (read-only bundle on the endpoint) | none |
| Document finding | no endpoint call | none |

Undo actions need their own approval. They are only offered for a completed request in the current mode that has not already been undone.

## Live switch: all four must be set

| Where | Setting |
|---|---|
| VM101 `.env` (backend) | `N8N_DRY_RUN=false` |
| VM101 `.env` (n8n) | `SOAR_LIVE_ENABLED=true` |
| VM101 `.env` (n8n) | `SOAR_LIVE_ACTIONS=` the action types allowed live, comma-separated |
| VM101 `.env` (backend and n8n) | `SOAR_ALLOWED_AGENTS=` the Wazuh agent IDs allowed live |

After any change, recreate both services: `docker compose -f compose.remote.yaml up -d --no-deps --force-recreate backend n8n`.

To return to dry-run, set `N8N_DRY_RUN=true` and `SOAR_LIVE_ENABLED=false`, then recreate. Requests created in one mode cannot be approved in the other; create them again.

## Protections that cannot be switched off from the dashboard

- IPs in `SOAR_PROTECTED_IPS` (default: the lab LAN `192.168.0.0/24` and Tailscale `100.64.0.0/10`), plus loopback, link-local and multicast, are never blocked.
- Accounts in `SOAR_PROTECTED_USERS` (default: `root, izzat, majdi, administrator, wazuh, ossec, docker`) are never disabled.
- Agent `000`, the Wazuh manager, never receives live actions.
- Isolation always keeps the manager addresses in `SOAR_MANAGER_IPS` reachable. On Windows it also keeps `tailscaled.exe` reachable.

These are checked three times: by the backend, by n8n, and by the script on the endpoint.

**Known gap:** isolating a *Linux* endpoint that reaches the manager over Tailscale would cut its tunnel. Do not allowlist such an endpoint for isolation.

## Credentials

n8n talks to Wazuh as the API user `vigilance-soar`. Its RBAC policy allows only `active-response:command` and `agent:read`, and only on the allowlisted agent IDs. The password is stored only as the n8n credential `vigilance-soar-wazuh` (encrypted in n8n's database). It is never stored in `.env`, Git or the workflow JSON.

## Adding an endpoint to live response

1. Majdi approves that endpoint.
2. Install the scripts on the endpoint:
   - Linux: `sh infra/wazuh/active-response/install-linux.sh` as root
   - Windows: see `infra/wazuh/active-response/windows/README.md`
3. Add the agent ID to the `vigilance-soar` Wazuh RBAC policy resources (`agent:id:<id>`).
4. Add the agent ID to `SOAR_ALLOWED_AGENTS` and recreate the backend and n8n.
5. Test with Block IP `203.0.113.7` (a documentation address), check it on the endpoint, then undo it.

## Test agent

`soar-testbed` is a disposable Wazuh agent container on VM101 (compose profile `soar-testbed`). Its firewall and account changes stay inside the container, so it is the safe target for proving live actions.

```bash
docker compose -f compose.remote.yaml --profile soar-testbed up -d --build soar-testbed
docker compose -f compose.remote.yaml exec soar-testbed iptables -S VIGILANCE
docker compose -f compose.remote.yaml exec soar-testbed tail -n 5 /var/ossec/logs/active-responses.log
```

To remove it: stop the container, delete its agent in Wazuh, then remove the `soar-testbed-ossec` volume.

## Troubleshooting

| Symptom | Check |
|---|---|
| Approval returns `POLICY_CHANGED` | The mode or allowlist changed since the request was created. Create a new request. |
| `Failed: live mode disabled in n8n` | The backend is live but n8n is not: `SOAR_LIVE_ENABLED` |
| `Failed: agent ... is not on the n8n live allowlist` | `SOAR_ALLOWED_AGENTS` differs between backend and n8n, or n8n was not recreated |
| `Failed: ... status code 401` at Wazuh authenticate | The `vigilance-soar-wazuh` credential is wrong or missing |
| `Failed: ... 403` at Run Active Response | The RBAC policy does not include that agent ID |
| `Failed: agent ... is disconnected` | The agent is offline in Wazuh |
| Delivered, but nothing changed | Read the agent's `active-responses.log`: `refused` (policy) or `error` (missing tool, for example no python3) |
| Stuck in "Sent to n8n" | n8n could not call back: check `docker compose logs --tail 100 n8n` |

## Tests

```bash
backend/venv/Scripts/python -m pytest backend/tests                            # backend policy + API
python -m pytest infra/wazuh/active-response/tests                              # Linux script logic
node infra/n8n/tests/policy.test.mjs                                            # n8n workflow JavaScript
powershell -File infra/wazuh/active-response/windows/tests/run-whatif.ps1       # Windows script, no changes made
# on a Docker host, real iptables:
docker run --rm --cap-add NET_ADMIN -v "$PWD/infra/wazuh/active-response:/ar:ro" ubuntu:24.04 \
  sh -c "apt-get update -qq && apt-get install -y -qq iptables python3 >/dev/null && sh /ar/tests/smoke-linux.sh"
```
