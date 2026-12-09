#!/usr/bin/env python3
"""Vigilance Active Response script for Linux Wazuh agents.

Installed under four names in /var/ossec/active-response/bin/:
  vigilance-block-ip   block / unblock one IP address (iptables or ip6tables)
  vigilance-isolate    isolate the host except for the Wazuh manager, or release it
  vigilance-user       lock / unlock a local account
  vigilance-forensics  collect a read-only triage bundle

Wazuh runs the script with one JSON message on stdin. Vigilance puts its
instructions in parameters.alert.data.vigilance:
  {"op": "apply"|"undo", "request_id": "resp-...", "srcip": ..., "user": ..., "allow_ips": [...]}

Every run appends one JSON line to the agent's active-responses.log, which
Wazuh already ships to the manager. Targets are re-validated here as defence
in depth: the backend and n8n have already checked them.
"""
from __future__ import annotations

import ipaddress
import json
import os
import re
import subprocess
import sys
from datetime import datetime, timezone
from typing import Callable, TextIO

LOG_PATH = "/var/ossec/logs/active-responses.log"
BASE_DIR = "/var/ossec/active-response"
PROTECTED_NETS = ("192.168.0.0/24", "100.64.0.0/10")
IPV4_SPECIAL_NETS = ("0.0.0.0/8", "224.0.0.0/3")
PROTECTED_USERS = {"root", "izzat", "majdi", "administrator", "wazuh", "ossec", "docker"}
REQUEST_ID = re.compile(r"^resp-[0-9a-f]{12}$")
USER = re.compile(r"^[A-Za-z0-9._-]{1,64}$")
BLOCK_CHAIN = "VIGILANCE"
ISOLATE_CHAIN = "VIGILANCE_ISOLATE"

Runner = Callable[[list[str]], int]


class Refused(Exception):
    pass


def _system_run(cmd: list[str]) -> int:
    return subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False).returncode


def _check_ip(value: str) -> ipaddress._BaseAddress:
    try:
        address = ipaddress.ip_address(str(value).strip())
    except ValueError:
        raise Refused("invalid ip") from None
    if getattr(address, "ipv4_mapped", None):
        address = address.ipv4_mapped
    if address.is_loopback or address.is_link_local or address.is_multicast or address.is_unspecified:
        raise Refused("protected ip")
    for cidr in PROTECTED_NETS:
        network = ipaddress.ip_network(cidr)
        if address.version == network.version and address in network:
            raise Refused("protected ip")
    if address.version == 4:
        for cidr in IPV4_SPECIAL_NETS:
            if address in ipaddress.ip_network(cidr):
                raise Refused("protected ip")
    return address


def _tool(address) -> str:
    return "ip6tables" if address.version == 6 else "iptables"


def _ensure_chain(run: Runner, tool: str, chain: str, position_first: bool = True) -> None:
    run([tool, "-N", chain])  # fails harmlessly when it already exists
    for hook in ("INPUT", "OUTPUT"):
        if run([tool, "-C", hook, "-j", chain]) != 0:
            _must_run(run, [tool, "-I", hook, "1", "-j", chain], "block_ip hook")


def _rule(run: Runner, tool: str, chain: str, spec: list[str], add: bool) -> int:
    present = run([tool, "-C", chain, *spec]) == 0
    if add and not present:
        return run([tool, "-I", chain, *spec])
    if not add and present:
        return run([tool, "-D", chain, *spec])
    return 0


def block_ip(op: str, data: dict, run: Runner, base_dir: str) -> str:
    address = _check_ip(data.get("srcip", ""))
    tool, ip = _tool(address), str(address)
    if op == "apply":
        _ensure_chain(run, tool, BLOCK_CHAIN)
    codes = [_rule(run, tool, BLOCK_CHAIN, [flag, ip, "-j", "DROP"], op == "apply") for flag in ("-s", "-d")]
    if any(codes):
        raise RuntimeError("iptables command failed")
    return f"{'blocked' if op == 'apply' else 'unblocked'} {ip}"


def _must_run(run: Runner, cmd: list[str], context: str) -> None:
    if run(cmd) != 0:
        raise RuntimeError(f"{cmd[0]} failed during {context} ({' '.join(cmd)})")


def isolate(op: str, data: dict, run: Runner, base_dir: str) -> str:
    if op == "apply":
        allow = [_allow_ip(item) for item in data.get("allow_ips") or []]
        if not allow:
            raise Refused("isolation needs at least one manager address to stay reachable")
        for tool in ("iptables", "ip6tables"):
            run([tool, "-N", ISOLATE_CHAIN])  # ignore if chain already exists; _must_run(-F) verifies access
            _must_run(run, [tool, "-F", ISOLATE_CHAIN], "isolate apply; rules may be partially applied")
            _must_run(run, [tool, "-A", ISOLATE_CHAIN, "-i", "lo", "-j", "ACCEPT"], "isolate apply")
            _must_run(run, [tool, "-A", ISOLATE_CHAIN, "-o", "lo", "-j", "ACCEPT"], "isolate apply")
            for address in allow:
                if _tool(address) == tool:
                    _must_run(run, [tool, "-A", ISOLATE_CHAIN, "-s", str(address), "-j", "ACCEPT"], "isolate apply")
                    _must_run(run, [tool, "-A", ISOLATE_CHAIN, "-d", str(address), "-j", "ACCEPT"], "isolate apply")
            _must_run(run, [tool, "-A", ISOLATE_CHAIN, "-j", "DROP"], "isolate apply")
            for hook in ("INPUT", "OUTPUT"):
                if run([tool, "-C", hook, "-j", ISOLATE_CHAIN]) != 0:
                    _must_run(run, [tool, "-I", hook, "1", "-j", ISOLATE_CHAIN], "isolate apply hook")
        return "isolated; allowed " + ", ".join(str(a) for a in allow)
    for tool in ("iptables", "ip6tables"):
        # Verify built-in INPUT chain works first so genuine iptables errors are never mistaken for missing chain.
        _must_run(run, [tool, "-S", "INPUT"], "isolate undo verification")
        if run([tool, "-S", ISOLATE_CHAIN]) != 0:
            continue
        for hook in ("INPUT", "OUTPUT"):
            while run([tool, "-C", hook, "-j", ISOLATE_CHAIN]) == 0:
                _must_run(run, [tool, "-D", hook, "-j", ISOLATE_CHAIN], "isolate undo unhook")
        _must_run(run, [tool, "-F", ISOLATE_CHAIN], "isolate undo flush")
        _must_run(run, [tool, "-X", ISOLATE_CHAIN], "isolate undo delete chain")
    return "released"


def _allow_ip(value: str):
    try:
        return ipaddress.ip_address(str(value).strip())
    except ValueError:
        raise Refused("invalid manager address") from None


def user(op: str, data: dict, run: Runner, base_dir: str) -> str:
    name = str(data.get("user", "")).strip()
    if not USER.fullmatch(name):
        raise Refused("invalid user name")
    if name.lower() in PROTECTED_USERS:
        raise Refused("protected account")
    steps = (["usermod", "-L", name], ["chage", "-E", "0", name]) if op == "apply" else (["usermod", "-U", name], ["chage", "-E", "-1", name])
    for step in steps:
        if run(step) != 0:
            raise RuntimeError(f"{step[0]} failed")
    return f"{'disabled' if op == 'apply' else 'enabled'} {name}"


FORENSIC_COMMANDS = {
    "processes.txt": ["ps", "auxww"],
    "sockets.txt": ["ss", "-tunap"],
    "logins.txt": ["last", "-n", "50"],
    "accounts.txt": ["getent", "passwd"],
    "auth-log-tail.txt": ["sh", "-c", "tail -n 500 /var/log/auth.log 2>/dev/null || tail -n 500 /var/log/secure 2>/dev/null"],
}


def forensics(op: str, data: dict, run: Runner, base_dir: str) -> str:
    if op != "apply":
        raise Refused("forensics has no undo")
    request_id = str(data.get("request_id", ""))
    folder = os.path.join(base_dir, "vigilance-forensics", request_id)
    os.makedirs(folder, mode=0o750, exist_ok=True)
    for filename, cmd in FORENSIC_COMMANDS.items():
        with open(os.path.join(folder, filename), "w", encoding="utf-8") as handle:
            try:
                completed = subprocess.run(cmd, stdout=handle, stderr=subprocess.STDOUT, timeout=30, check=False)
                if completed.returncode:
                    handle.write(f"\n[exit code {completed.returncode}]\n")
            except (OSError, subprocess.TimeoutExpired) as exc:
                handle.write(f"[not collected: {type(exc).__name__}]\n")
    return f"bundle written to {folder}"


ACTIONS = {
    "vigilance-block-ip": block_ip,
    "vigilance-isolate": isolate,
    "vigilance-user": user,
    "vigilance-forensics": forensics,
}


def _log(log_path: str, entry: dict) -> None:
    entry = {"timestamp": datetime.now(timezone.utc).isoformat(), "vigilance": True, **entry}
    with open(log_path, "a", encoding="utf-8") as handle:
        handle.write(json.dumps(entry) + "\n")


def main(argv: list[str], stdin: TextIO, run: Runner = _system_run, log_path: str = LOG_PATH, base_dir: str = BASE_DIR) -> int:
    action = os.path.basename(argv[0]) if argv else ""
    entry: dict = {"action": action, "request_id": None, "op": None}
    try:
        message = json.loads(stdin.readline())
        data = message["parameters"]["alert"]["data"]["vigilance"]
        entry.update(request_id=data.get("request_id"), op=data.get("op"))
    except (ValueError, KeyError, TypeError):
        _log(log_path, {**entry, "result": "error", "detail": "malformed Active Response message"})
        return 2
    try:
        handler = ACTIONS.get(action)
        if handler is None:
            raise Refused("unknown action")
        if not REQUEST_ID.fullmatch(str(data.get("request_id", ""))):
            raise Refused("invalid request id")
        if data.get("op") not in ("apply", "undo"):
            raise Refused("invalid op")
        detail = handler(data["op"], data, run, base_dir)
        _log(log_path, {**entry, "result": "ok", "detail": detail})
        return 0
    except Refused as exc:
        _log(log_path, {**entry, "result": "refused", "detail": str(exc)})
        return 3
    except Exception as exc:  # noqa: BLE001 - always leave a log line
        _log(log_path, {**entry, "result": "error", "detail": f"{type(exc).__name__}: {exc}"})
        return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv, sys.stdin))
