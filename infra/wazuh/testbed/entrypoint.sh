#!/bin/sh
# Points the agent at the manager, enrolls once, starts it and follows its logs.
set -eu
: "${WAZUH_MANAGER:?set WAZUH_MANAGER}"
AGENT_NAME="${WAZUH_AGENT_NAME:-vigilance-ar-testbed}"
CONF=/var/ossec/etc/ossec.conf
sed -i "s|<address>[^<]*</address>|<address>${WAZUH_MANAGER}</address>|" "$CONF"
if [ ! -s /var/ossec/etc/client.keys ]; then
  echo "Enrolling ${AGENT_NAME} with ${WAZUH_MANAGER}"
  if [ -n "${WAZUH_REGISTRATION_PASSWORD:-}" ]; then
    /var/ossec/bin/agent-auth -m "$WAZUH_MANAGER" -A "$AGENT_NAME" -P "$WAZUH_REGISTRATION_PASSWORD"
  else
    /var/ossec/bin/agent-auth -m "$WAZUH_MANAGER" -A "$AGENT_NAME"
  fi
fi
/var/ossec/bin/wazuh-control start
touch /var/ossec/logs/active-responses.log
exec tail -F /var/ossec/logs/ossec.log /var/ossec/logs/active-responses.log
