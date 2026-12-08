#!/bin/sh
# Install the Vigilance Active Response script on a Linux Wazuh agent.
# Run as root on the endpoint: sh install-linux.sh
set -eu
SRC="$(dirname "$0")/linux/vigilance_ar.py"
BIN=/var/ossec/active-response/bin
command -v python3 >/dev/null || { echo "python3 is required" >&2; exit 1; }
for name in vigilance-block-ip vigilance-isolate vigilance-user vigilance-forensics; do
  install -m 750 -o root -g wazuh "$SRC" "$BIN/$name"
done
echo "Installed Vigilance Active Response scripts into $BIN"
