# Vigilance Fortress Cutover Handoff

Cutover completed on **2026-12-21 UTC** on VM101 (`100.64.192.106`). VM100 (`100.101.92.94`), `vigilance-wazuh`, and `vigilance-backend` were not modified.

- **Canonical URL**: [https://docker.tailfec4f0.ts.net/](https://docker.tailfec4f0.ts.net/) (Tailscale Serve, tailnet only)
- **Git branch**: `feat/fortress-cutover`
  - `c8939a9` — `feat(fortress): commit verified Codex Fortress baseline`
  - `baf9586` — `style(fortress): polish Fortress HUD icons, status badges, and evidence typography`
- **Deployed Fortress stack path on VM101**: `/home/docker/vigilance-siege/compose.siege.yaml`
- **Legacy stack path on VM101**: `/home/docker/vigilance/compose.remote.yaml` (stopped with `docker compose -f compose.remote.yaml stop` and `docker compose -f compose.remote.yaml --profile soar-testbed stop soar-testbed`; no volumes or images removed)

## Running Fortress Containers & Image IDs

| Container | Config Image | Image ID | Status |
| --- | --- | --- | --- |
| `vigilance-siege-frontend-1` | `vigilance-siege-frontend` | `sha256:fb769be025d80a31c9e7629724bc666bf9da0b0a32a1f1aa7bbbd22dce152324` | `running` (`healthy`) |
| `vigilance-siege-backend-1` | `vigilance-siege-backend` | `sha256:ccf2e4b209649c0179cc2e8584b63b3e52ce46f0f6d6c9c11c60038f3c407333` | `running` (`healthy`) |
| `vigilance-siege-postgres-1` | `postgres:17.6-alpine3.22` | `sha256:ef257d85f76e48da1c64832459b59fcaba1a4dac97bf5d7450c77753542eee94` | `running` (`healthy`) |
| `vigilance-siege-tunnel-1` | `vigilance-siege-tunnel` | `sha256:d3f3789ea434d5aa031ea7ba94d0b2191643b3c4572712d74f91bb4411739f17` | `running` |

### Stopped Legacy Containers (Preserved, 8 Total)

- `vigilance-agents-api-1` (`Exited (0)`)
- `vigilance-agents-worker-1` (`Exited (137)`)
- `vigilance-backend-1` (`Exited (0)`)
- `vigilance-frontend-1` (`Exited (0)`)
- `vigilance-n8n-1` (`Exited (0)`)
- `vigilance-postgres-1` (`Exited (0)`)
- `vigilance-soar-testbed-1` (`Exited (137)` — optional profiled Wazuh testbed agent stopped via `--profile soar-testbed stop soar-testbed`; volume `vigilance_soar-testbed-ossec` preserved)
- `vigilance-wazuh-tunnel-1` (`Exited (0)`)

### Preserved Docker Volumes (6/6 Intact)

- `vigilance_agents-cache`
- `vigilance_n8n-data`
- `vigilance_postgres-data`
- `vigilance-siege_siege-data`
- `vigilance_soar-testbed-ossec`
- `vigilance_wazuh-certs`

## Verified Backups & Restore Test

Stored on VM101 under `/home/docker/backups/fortress-cutover-20261222/` (`chmod 700` directory, `chmod 600` files):

| File | Size | SHA-256 |
| --- | --- | --- |
| `vigilance.sql` | `2,787,012` bytes | `4213e6dd22a2c54b77b97598a0c91ad7bd511cbf1792dfca34983f7cc18c2404` |
| `n8n.sql` | `854,692` bytes | `f6cd5d45164d32a353341a6000c1bb0cae88f0c9728ebc24a01e4fef1f419f3f` |
| `siege-staging.sql` | `39,678` bytes | `d616c99b15887f4d22db5937791a27245e7e671a8554c2882f72414584314fee` |
| `SHA256SUMS.txt` | `238` bytes | Checksum manifest for the 3 SQL dumps |
| `inventory.txt` | `9,536` bytes | Containers, images, volumes, networks, mounts, ports, routes (no `.env` values) |

Restore verification (`psql -v ON_ERROR_STOP=1` into temporary databases, dropped immediately afterward):

- **`vigilance.sql` → `restore_test_vigilance`** (live == restored):
  - `public.alerts`: `767`
  - `public.investigation_cases`: `3`
  - `public.response_requests`: `2`
  - `agents.cases`: `3`
- **`siege-staging.sql` → `restore_test_siege`** (live == restored):
  - `siege_cases`: `4`
  - `siege_evidence`: `56`
  - `siege_activity`: `26`
  - `siege_members`: `8`

## Cutover & E2E Verification Summary

- **Live HTTPS two-session Playwright E2E** (executed against `https://docker.tailfec4f0.ts.net` using cached Node Playwright & Chromium before DB cleanup):
  - Admin joined with one-time bootstrap token; opened **Team & setup**, verified `.member-row` cards, generated reviewer invite, verified **Copy link** button alignment and **Copied** feedback.
  - Reviewer joined in a separate browser context.
  - Created Critical demo case (`Demo Gateway`, `priority=Critical`, `wazuh_severity=High`, `synthetic=true`); verified `Why this case opened`, `.fortress-label`, inline `aria-hidden="true"` SVG icons (`5`), and canvas rendering (`90` distinct sampled pixels).
  - Analyst claimed case and ran **Investigate with AI**; verified **Possible successful access** and **Nemotron assisted** wording.
  - Edited **Draft summary**, saved, submitted for review; verified **Awaiting Review** badge and zero **Approve draft** buttons for analyst.
  - Reviewer opened case from **Review queue**, verified edited summary, approved draft, closed & resolved, confirmed **Resolved** in **Case history** and `GET /api/siege/cases/<id>`, zero `pageerror`s.
- **Staging DB cleaned after E2E**: truncated `siege_activity`, `siege_evidence`, `siege_detection_ids`, `siege_cases`, `siege_tokens`, `siege_members`, `siege_endpoints` (`0` rows each) and reset `siege_monitor` to `status='no_endpoints'`, `cursor=NULL`, `checked=NULL`, `epoch=epoch+1`.
- **Post-cutover endpoint checks**:
  - `https://docker.tailfec4f0.ts.net/api/siege/health` → `HTTP 200` (`{"status":"ok","monitor":"no_endpoints",...}`)
  - `https://docker.tailfec4f0.ts.net/api/siege/cases` → `HTTP 401` (auth enforced)
  - `http://100.64.192.106:8080/api/v1/health` → unreachable (`HTTP 000` / connection refused)

## Demo SSH Readiness (`004 endpoint-majdi`)

Checked read-only from VM101:

- Target: `192.168.0.19:22` (`004 endpoint-majdi`)
- Result: **REACHABLE** (`6.5 ms`, banner `SSH-2.0-OpenSSH_10.2p1 Ubuntu-2ubuntu3.8`)

## First-Login Instructions (Private)

1. Connect to VM101 over SSH in a private terminal and read the one-time bootstrap invitation without sharing or pasting it into logs/chat:

   ```sh
   cd /home/docker/vigilance-siege
   sed -n 's/^SIEGE_BOOTSTRAP_TOKEN=//p' .env
   ```

2. Open [https://docker.tailfec4f0.ts.net/](https://docker.tailfec4f0.ts.net/) while connected to Tailscale.
3. Enter your name and paste the bootstrap invitation into **Invitation**, then click **Join workspace**. The first member becomes **admin** (the bootstrap token works only once).
4. Open **Team & setup**:
   - Click **Invite reviewer** and use **Copy link** to send Izzat a one-time reviewer invitation via a private channel.
   - Under **Monitored endpoints**, click **Monitor** next to **`004 endpoint-majdi`** to begin live Wazuh Indexer polling.
5. From your laptop, run a controlled SSH brute-force demo against `004 endpoint-majdi` (`192.168.0.19:22`) to generate live Wazuh detections for the fortress diorama, then complete the two-person review with Izzat.

## Rollback

To restore the legacy Vigilance dashboard stack without losing any data or volumes:

```sh
cd /home/docker/vigilance
docker compose -f compose.remote.yaml start
```

Optional — also restart the profiled SOAR testbed agent if needed:

```sh
cd /home/docker/vigilance
docker compose -f compose.remote.yaml --profile soar-testbed start soar-testbed
```

The Fortress stack can be stopped independently while keeping its database volume intact:

```sh
cd /home/docker/vigilance-siege
docker compose -f compose.siege.yaml stop
```

## Accepted Limitations

- **`403` scroll-cleanup least-privilege behavior**: Because the Wazuh Indexer reader account uses least-privilege permissions, closing an OpenSearch scroll context during polling cleanup may return `403`. This is expected and accepted—it does not affect alert polling or case creation, and scroll contexts expire automatically server-side.
- **Playwright exact label caveat**: `Draft summary` wraps its `<textarea>` inside `<label>`, so Playwright tests must use `getByLabel("Draft summary")` (as `frontend/tests/siege-flow.browser.cjs` already does) rather than `{ exact: true }` when the textarea has content.
