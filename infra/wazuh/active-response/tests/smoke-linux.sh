#!/bin/sh
# Real iptables smoke test. Run inside a throwaway container with NET_ADMIN:
#   docker run --rm --cap-add NET_ADMIN -v "$PWD/infra/wazuh/active-response:/ar:ro" ubuntu:24.04 \
#     sh -c "apt-get update -qq && apt-get install -y -qq iptables python3 >/dev/null && sh /ar/tests/smoke-linux.sh"
set -eu
T=$(mktemp -d)
for n in vigilance-block-ip vigilance-isolate; do cp /ar/linux/vigilance_ar.py "$T/$n"; chmod +x "$T/$n"; done
msg() { printf '{"version":1,"command":"add","parameters":{"alert":{"data":{"vigilance":%s}}}}\n' "$1"; }
run() { msg "$2" | python3 -c "import sys,runpy; sys.argv=['$T/$1']; m=runpy.run_path('$T/$1'); sys.exit(m['main'](sys.argv, sys.stdin, log_path='$T/ar.log', base_dir='$T'))"; }

run vigilance-block-ip '{"op":"apply","request_id":"resp-0123456789ab","srcip":"203.0.113.7"}'
iptables -S VIGILANCE | grep -q 203.0.113.7 || { echo "block rule missing"; exit 1; }
run vigilance-block-ip '{"op":"undo","request_id":"resp-0123456789ab","srcip":"203.0.113.7"}'
! iptables -S VIGILANCE | grep -q 203.0.113.7 || { echo "block rule not removed"; exit 1; }

run vigilance-isolate '{"op":"apply","request_id":"resp-0123456789ab","allow_ips":["192.168.0.12"]}'
iptables -S VIGILANCE_ISOLATE | grep -q 192.168.0.12 || { echo "isolation chain missing"; exit 1; }
iptables -C INPUT -j VIGILANCE_ISOLATE
run vigilance-isolate '{"op":"undo","request_id":"resp-0123456789ab"}'
! iptables -S VIGILANCE_ISOLATE >/dev/null 2>&1 || { echo "isolation chain not removed"; exit 1; }

if run vigilance-block-ip '{"op":"apply","request_id":"resp-0123456789ab","srcip":"192.168.0.12"}'; then echo "protected ip was not refused"; exit 1; fi
cat "$T/ar.log"
echo "SMOKE OK"
