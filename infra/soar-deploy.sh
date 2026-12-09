#!/usr/bin/env bash
# SOAR deployment helper for VM101. Needs sudo because compose reads .env.
# Never prints secrets.
#
#   sudo bash infra/soar-deploy.sh setup    # rebuild in dry-run, start + enroll test agent, create Wazuh SOAR user
#   sudo bash infra/soar-deploy.sh live     # live mode for the test agent ONLY
#   sudo bash infra/soar-deploy.sh dryrun   # back to dry-run (live switches off)
#   sudo bash infra/soar-deploy.sh status   # show mode switches (names and safe values only)
set -euo pipefail
cd "$(dirname "$0")/.."
DC="docker compose -f compose.remote.yaml"
TESTBED=vigilance-soar-testbed-1
LIVE_ACTIONS=block_ip,unblock_ip,isolate_endpoint,release_endpoint,disable_user,enable_user,collect_forensics

env_get() { grep -m1 "^$1=" .env | cut -d= -f2- | sed -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'$/\1/"; }
env_set() {
  if grep -q "^$1=" .env; then sed -i "s|^$1=.*|$1=$2|" .env; else printf '%s=%s\n' "$1" "$2" >> .env; fi
}
backup_env() {
  local dest=/home/docker/vigilance-backups/env-$(date +%Y%m%d-%H%M%S)
  install -m 600 -o root -g root .env "$dest"; echo "Saved .env copy to $dest (root-only)"
}
wait_healthy() {
  for _ in $(seq 1 40); do
    if curl -fsS http://127.0.0.1:8000/api/v1/health 2>/dev/null | python3 -c 'import sys,json
d=json.load(sys.stdin)["data"]; s=d["services"]
print(d["overall"], " ".join(k+"="+str(v["status"]) for k,v in s.items())); sys.exit(0 if d["overall"]=="healthy" else 1)' 2>/dev/null; then return 0; fi
    sleep 5
  done
  echo "Health did not become healthy in time" >&2; return 1
}
testbed_id() { docker exec "$TESTBED" sh -c 'cut -d" " -f1 /var/ossec/etc/client.keys | head -1' 2>/dev/null; }
recreate() { $DC up -d --no-deps --force-recreate backend n8n; wait_healthy; }
status() {
  for k in VIGIL_CLOUD_EGRESS_MODE FRONTEND_BIND_IP N8N_BIND_IP N8N_DRY_RUN SOAR_LIVE_ENABLED SOAR_LIVE_ACTIONS SOAR_ALLOWED_AGENTS SOAR_MANAGER_IPS; do
    printf '%s=%s\n' "$k" "$(env_get "$k" || true)"
  done
}

case "${1:-}" in
  setup)
    $DC config --quiet
    backup_env
    env_set N8N_DRY_RUN true
    env_set SOAR_LIVE_ENABLED false
    echo "== Rebuilding backend and frontend, recreating n8n (dry-run)"
    $DC up -d --build --no-deps backend frontend
    $DC up -d --no-deps --force-recreate n8n
    wait_healthy
    echo "== Building and starting the test agent"
    $DC --profile soar-testbed up -d --build soar-testbed
    for _ in $(seq 1 30); do ID=$(testbed_id); [ -n "$ID" ] && break; sleep 3; done
    [ -n "${ID:-}" ] || { echo "Test agent did not enroll; check: $DC logs --tail 50 soar-testbed" >&2; exit 1; }
    [ "$ID" != "000" ] && [ "$ID" != "001" ] || { echo "Refusing: test agent got ID $ID" >&2; exit 1; }
    echo "Test agent enrolled with ID $ID"
    echo "== Creating the restricted Wazuh SOAR user for agent $ID"
    WAZUH_ADMIN_USER="$(env_get WAZUH_API_USERNAME || true)"; WAZUH_ADMIN_USER=${WAZUH_ADMIN_USER:-wazuh-wui}
    WAZUH_ADMIN_USER="$WAZUH_ADMIN_USER" WAZUH_ADMIN_PASSWORD="$(env_get WAZUH_API_PASSWORD)" \
      bash infra/wazuh/soar/setup-soar-credentials.sh "$ID"
    echo "== Setup complete. Mode:"; status
    ;;
  live)
    ID=$(testbed_id); [ -n "$ID" ] || { echo "Test agent is not running or not enrolled" >&2; exit 1; }
    [ "$ID" != "000" ] && [ "$ID" != "001" ] || { echo "Refusing: agent $ID is not the test agent" >&2; exit 1; }
    backup_env
    env_set N8N_DRY_RUN false
    env_set SOAR_LIVE_ENABLED true
    env_set SOAR_LIVE_ACTIONS "$LIVE_ACTIONS"
    env_set SOAR_ALLOWED_AGENTS "$ID"
    recreate
    echo "== LIVE for agent $ID only:"; status
    ;;
  dryrun)
    backup_env
    env_set N8N_DRY_RUN true
    env_set SOAR_LIVE_ENABLED false
    recreate
    echo "== Back in dry-run:"; status
    ;;
  status) status ;;
  *) sed -n '2,9p' "$0"; exit 1 ;;
esac
