#!/usr/bin/env bash
# Creates the least-privilege Wazuh API user that n8n uses for SOAR, and stores
# its password only as the n8n credential "vigilance-soar-wazuh".
#
# Run on VM101 from /home/docker/vigilance, as a user that can run docker:
#   sudo bash infra/wazuh/soar/setup-soar-credentials.sh <agent_id> [<agent_id> ...]
#
# The new user can only run Active Response on, and read, the agent IDs given.
# You are asked for a Wazuh *admin* API login; it is used once and never stored.
# The generated password is never printed or written to disk on the host.
set -euo pipefail

[ $# -ge 1 ] || { echo "usage: $0 AGENT_ID [AGENT_ID ...]" >&2; exit 1; }
for a in "$@"; do
  [[ $a =~ ^[0-9]{3,5}$ && $a != 000 ]] || { echo "invalid agent id: $a (000, the manager, is never allowed)" >&2; exit 1; }
done
command -v python3 >/dev/null || { echo "python3 is required" >&2; exit 1; }
API=${WAZUH_API:-https://192.168.0.12:55000}
DC="docker compose -f compose.remote.yaml"

# Admin login: taken from the environment when set (soar-deploy.sh passes it from .env),
# otherwise asked for interactively.
ADMIN_USER=${WAZUH_ADMIN_USER:-}
ADMIN_PW=${WAZUH_ADMIN_PASSWORD:-}
unset WAZUH_ADMIN_PASSWORD
[ -n "$ADMIN_USER" ] || read -rp "Wazuh admin API user: " ADMIN_USER
[ -n "$ADMIN_PW" ] || { read -rsp "Wazuh admin API password: " ADMIN_PW; echo; }
TOKEN=$(curl -sk -u "$ADMIN_USER:$ADMIN_PW" -X POST "$API/security/user/authenticate?raw=true" || true)
unset ADMIN_PW
[ ${#TOKEN} -gt 50 ] || { echo "Admin login to $API failed." >&2; exit 1; }

api() { curl -sk -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' "$@"; }
first_id() {
  python3 -c 'import sys, json
d = json.load(sys.stdin)
items = d.get("data", {}).get("affected_items", [])
if not items:
    sys.stderr.write("Wazuh said: " + json.dumps(d.get("data", d))[:400] + "\n"); sys.exit(1)
print(items[0]["id"])'
}

RES=$(printf '"agent:id:%s",' "$@"); RES="[${RES%,}]"
PW="Vs$(openssl rand -hex 16)!9"   # meets Wazuh's rule: upper, lower, digit, symbol

USER_ID=$(api -X POST "$API/security/users" -d "{\"username\":\"vigilance-soar\",\"password\":\"$PW\"}" | first_id) \
  || { echo "Creating user vigilance-soar failed (does it already exist?)." >&2; exit 1; }
P1=$(api -X POST "$API/security/policies" -d "{\"name\":\"vigilance-soar-active-response\",\"policy\":{\"actions\":[\"active-response:command\"],\"resources\":$RES,\"effect\":\"allow\"}}" | first_id)
P2=$(api -X POST "$API/security/policies" -d "{\"name\":\"vigilance-soar-agent-read\",\"policy\":{\"actions\":[\"agent:read\"],\"resources\":$RES,\"effect\":\"allow\"}}" | first_id)
ROLE=$(api -X POST "$API/security/roles" -d '{"name":"vigilance-soar"}' | first_id)
api -X POST "$API/security/roles/$ROLE/policies?policy_ids=$P1,$P2" | first_id >/dev/null
api -X POST "$API/security/users/$USER_ID/roles?role_ids=$ROLE" | first_id >/dev/null

T2=$(curl -sk -u "vigilance-soar:$PW" -X POST "$API/security/user/authenticate?raw=true" || true)
[ ${#T2} -gt 50 ] || { echo "The new user cannot log in; check Wazuh before continuing." >&2; exit 1; }
echo "vigilance-soar can log in to Wazuh."

# Hand the credential to n8n over stdin; it exists in the container only for the import.
printf '[{"id":"vigilance-soar-wazuh","name":"Vigilance SOAR Wazuh","type":"httpBasicAuth","data":{"user":"vigilance-soar","password":"%s"}}]' "$PW" \
  | $DC exec -T n8n sh -c 'umask 077; cat > /tmp/soar-cred.json; n8n import:credentials --input=/tmp/soar-cred.json; rc=$?; rm -f /tmp/soar-cred.json; exit $rc'
unset PW TOKEN T2

echo "Done. Wazuh user vigilance-soar (id $USER_ID), role $ROLE, policies $P1 and $P2, for agents: $*"
echo "n8n credential 'Vigilance SOAR Wazuh' (id vigilance-soar-wazuh) imported."
