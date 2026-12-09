"""Deterministic SOAR target policy.

The backend is the policy owner: every response request is checked here when
it is created and again when it is approved. n8n and the endpoint scripts
repeat the same checks as defence in depth.
"""
from __future__ import annotations

import re
from ipaddress import ip_address, ip_network

ACTIONS = (
    "document_finding",
    "isolate_endpoint",
    "release_endpoint",
    "block_ip",
    "unblock_ip",
    "disable_user",
    "enable_user",
    "collect_forensics",
)
ENDPOINT_ACTIONS = frozenset(a for a in ACTIONS if a != "document_finding")
UNDO_OF = {"unblock_ip": "block_ip", "release_endpoint": "isolate_endpoint", "enable_user": "disable_user"}
IP_ACTIONS = frozenset({"block_ip", "unblock_ip"})
USER_ACTIONS = frozenset({"disable_user", "enable_user"})
SCRIPT_FOR: dict[str, tuple[str, str]] = {
    "block_ip": ("vigilance-block-ip", "apply"),
    "unblock_ip": ("vigilance-block-ip", "undo"),
    "isolate_endpoint": ("vigilance-isolate", "apply"),
    "release_endpoint": ("vigilance-isolate", "undo"),
    "disable_user": ("vigilance-user", "apply"),
    "enable_user": ("vigilance-user", "undo"),
    "collect_forensics": ("vigilance-forensics", "apply"),
}

_USER = re.compile(r"^[A-Za-z0-9._-]{1,64}$")
_AGENT = re.compile(r"^\d{3,5}$")
_IPV4_SPECIAL = (ip_network("0.0.0.0/8"), ip_network("224.0.0.0/3"))


class PolicyError(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


def check_ip(value: str, protected: list[str]) -> str:
    try:
        address = ip_address(value.strip())
    except ValueError:
        raise PolicyError("INVALID_TARGET", "Target is not a valid IP address.") from None
    if getattr(address, "ipv4_mapped", None):
        address = address.ipv4_mapped
    if address.is_loopback or address.is_link_local or address.is_multicast or address.is_unspecified:
        raise PolicyError("PROTECTED_TARGET", "Loopback, link-local, multicast and unspecified addresses can never be blocked.")
    if address.version == 4 and any(address in net for net in _IPV4_SPECIAL):
        raise PolicyError("PROTECTED_TARGET", "Loopback, link-local, multicast, reserved and unspecified addresses can never be blocked.")
    for cidr in protected:
        try:
            network = ip_network(cidr.strip(), strict=False)
        except ValueError:
            continue
        if address.version == network.version and address in network:
            raise PolicyError("PROTECTED_TARGET", f"{address} is inside the protected range {network}.")
    return str(address)


def check_user(value: str, protected: list[str]) -> str:
    name = value.strip()
    bare = name.split("\\")[-1].split("@")[0]
    if not _USER.fullmatch(name) and not _USER.fullmatch(bare):
        raise PolicyError("INVALID_TARGET", "User name may only contain letters, digits, dot, underscore and dash.")
    if bare.lower() in {item.strip().lower() for item in protected}:
        raise PolicyError("PROTECTED_TARGET", f"The account {bare} is protected and can never be disabled.")
    if not _USER.fullmatch(name):
        raise PolicyError("INVALID_TARGET", "Use the plain local account name.")
    return name


def check_agent(agent_id: str, live: bool, allowed: list[str]) -> str:
    agent = agent_id.strip()
    if not _AGENT.fullmatch(agent):
        raise PolicyError("INVALID_TARGET", "Agent ID must be the numeric Wazuh agent ID, for example 001.")
    if live and agent == "000":
        raise PolicyError("PROTECTED_TARGET", "Agent 000 is the Wazuh manager and never receives live actions.")
    if live and agent not in {item.strip() for item in allowed}:
        raise PolicyError("AGENT_NOT_ALLOWED", f"Agent {agent} is not on the live response allowlist.")
    return agent
