#!/bin/sh

# Keep this container's network namespace alive while SSH reconnects.
child=
stop() {
    if [ -n "$child" ]; then
        kill "$child" 2>/dev/null
        wait "$child" 2>/dev/null
    fi
    exit 0
}
trap stop TERM INT

while :; do
    ssh -o ConnectTimeout=10 "$@" &
    child=$!
    wait "$child"
    printf 'Wazuh SSH tunnel exited (%s). Reconnecting in 5 seconds.\n' "$?" >&2
    sleep 5 &
    child=$!
    wait "$child"
done
