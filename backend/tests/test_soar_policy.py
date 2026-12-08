import pytest

from app.services.soar_policy import PolicyError, check_agent, check_ip, check_user

PROTECTED_IPS = ["192.168.0.0/24", "100.64.0.0/10"]
PROTECTED_USERS = ["root", "izzat", "majdi", "administrator", "wazuh", "ossec", "docker"]


def code_of(fn, *args):
    with pytest.raises(PolicyError) as exc:
        fn(*args)
    return exc.value.code


def test_lan_ip_protected():
    assert code_of(check_ip, "192.168.0.12", PROTECTED_IPS) == "PROTECTED_TARGET"


def test_tailscale_ip_protected():
    assert code_of(check_ip, "100.101.92.94", PROTECTED_IPS) == "PROTECTED_TARGET"


def test_loopback_protected():
    assert code_of(check_ip, "127.0.0.1", []) == "PROTECTED_TARGET"


def test_ipv4_mapped_protected():
    assert code_of(check_ip, "::ffff:192.168.0.12", PROTECTED_IPS) == "PROTECTED_TARGET"


def test_public_ip_allowed():
    assert check_ip(" 203.0.113.7 ", PROTECTED_IPS) == "203.0.113.7"


def test_bad_ip_invalid():
    assert code_of(check_ip, "not-an-ip", PROTECTED_IPS) == "INVALID_TARGET"


@pytest.mark.parametrize("name", ["ADMINISTRATOR", r"LAB\izzat", "izzat@lab"])
def test_user_forms_protected(name):
    assert code_of(check_user, name, PROTECTED_USERS) == "PROTECTED_TARGET"


def test_user_bad_chars_invalid():
    assert code_of(check_user, "a;rm", PROTECTED_USERS) == "INVALID_TARGET"


def test_plain_user_allowed():
    assert check_user("soartest", PROTECTED_USERS) == "soartest"


def test_agent_000_refused_live():
    assert code_of(check_agent, "000", True, ["000"]) == "PROTECTED_TARGET"


def test_agent_not_allowlisted_live():
    assert code_of(check_agent, "001", True, ["002"]) == "AGENT_NOT_ALLOWED"


def test_agent_any_in_dry_run():
    assert check_agent("001", False, []) == "001"


def test_agent_bad_format():
    assert code_of(check_agent, "1; rm", False, []) == "INVALID_TARGET"
