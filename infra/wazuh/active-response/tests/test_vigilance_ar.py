import importlib.util
import io
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("vigilance_ar", HERE.parent / "linux" / "vigilance_ar.py")
ar = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ar)


def stdin_for(**vigilance):
    msg = {"version": 1, "origin": {"name": "", "module": "wazuh-execd"}, "command": "add",
           "parameters": {"extra_args": [], "alert": {"data": {"vigilance": vigilance}}, "program": "x"}}
    return io.StringIO(json.dumps(msg) + "\n")


class Runner:
    def __init__(self, existing=()):
        self.calls = []
        self.existing = set(existing)

    def __call__(self, cmd):
        self.calls.append(cmd)
        if "-C" in cmd:  # rule existence check
            return 0 if " ".join(cmd) in self.existing else 1
        return 0


def run(tmp_path, name, runner, **vig):
    log = tmp_path / "ar.log"
    code = ar.main([f"/var/ossec/active-response/bin/{name}"], stdin_for(**vig), runner, str(log), str(tmp_path))
    entry = json.loads(log.read_text().strip().splitlines()[-1])
    return code, entry


def flat(runner):
    return [" ".join(c) for c in runner.calls]


def test_block_apply_commands(tmp_path):
    r = Runner()
    code, entry = run(tmp_path, "vigilance-block-ip", r, op="apply", request_id="resp-0123456789ab", srcip="203.0.113.7")
    assert code == 0 and entry["result"] == "ok"
    cmds = flat(r)
    assert "iptables -I VIGILANCE -s 203.0.113.7 -j DROP" in cmds
    assert "iptables -I VIGILANCE -d 203.0.113.7 -j DROP" in cmds


def test_block_apply_ipv6_uses_ip6tables(tmp_path):
    r = Runner()
    run(tmp_path, "vigilance-block-ip", r, op="apply", request_id="resp-0123456789ab", srcip="2001:db8::7")
    assert "ip6tables -I VIGILANCE -s 2001:db8::7 -j DROP" in flat(r)


def test_block_undo_commands(tmp_path):
    r = Runner(existing={"iptables -C VIGILANCE -s 203.0.113.7 -j DROP", "iptables -C VIGILANCE -d 203.0.113.7 -j DROP"})
    code, entry = run(tmp_path, "vigilance-block-ip", r, op="undo", request_id="resp-0123456789ab", srcip="203.0.113.7")
    assert entry["result"] == "ok"
    assert "iptables -D VIGILANCE -s 203.0.113.7 -j DROP" in flat(r)


def test_block_protected_refused(tmp_path):
    r = Runner()
    code, entry = run(tmp_path, "vigilance-block-ip", r, op="apply", request_id="resp-0123456789ab", srcip="192.168.0.12")
    assert entry["result"] == "refused"
    assert r.calls == []


def test_isolate_allows_manager_ips(tmp_path):
    r = Runner()
    code, entry = run(tmp_path, "vigilance-isolate", r, op="apply", request_id="resp-0123456789ab", allow_ips=["192.168.0.12"])
    cmds = flat(r)
    assert entry["result"] == "ok"
    assert "iptables -A VIGILANCE_ISOLATE -s 192.168.0.12 -j ACCEPT" in cmds
    assert "iptables -A VIGILANCE_ISOLATE -d 192.168.0.12 -j ACCEPT" in cmds
    assert cmds.index("iptables -A VIGILANCE_ISOLATE -j DROP") > cmds.index("iptables -A VIGILANCE_ISOLATE -s 192.168.0.12 -j ACCEPT")


def test_isolate_without_manager_refused(tmp_path):
    r = Runner()
    code, entry = run(tmp_path, "vigilance-isolate", r, op="apply", request_id="resp-0123456789ab", allow_ips=[])
    assert entry["result"] == "refused"
    assert r.calls == []


def test_user_protected_refused(tmp_path):
    r = Runner()
    code, entry = run(tmp_path, "vigilance-user", r, op="apply", request_id="resp-0123456789ab", user="Root")
    assert entry["result"] == "refused"
    assert r.calls == []


def test_user_disable_and_enable(tmp_path):
    r = Runner()
    run(tmp_path, "vigilance-user", r, op="apply", request_id="resp-0123456789ab", user="soartest")
    run(tmp_path, "vigilance-user", r, op="undo", request_id="resp-0123456789ab", user="soartest")
    cmds = flat(r)
    assert cmds == ["usermod -L soartest", "chage -E 0 soartest", "usermod -U soartest", "chage -E -1 soartest"]


def test_forensics_rejects_bad_request_id(tmp_path):
    r = Runner()
    code, entry = run(tmp_path, "vigilance-forensics", r, op="apply", request_id="../../etc")
    assert entry["result"] == "refused"


def test_forensics_writes_bundle(tmp_path):
    def runner(cmd, outfile=None):
        return 0
    r = Runner()
    code, entry = run(tmp_path, "vigilance-forensics", r, op="apply", request_id="resp-0123456789ab")
    assert entry["result"] == "ok"
    assert (tmp_path / "vigilance-forensics" / "resp-0123456789ab").is_dir()


def test_malformed_stdin_logs_error(tmp_path):
    log = tmp_path / "ar.log"
    code = ar.main(["vigilance-block-ip"], io.StringIO("not json\n"), Runner(), str(log), str(tmp_path))
    assert code != 0
    assert json.loads(log.read_text().strip())["result"] == "error"


def test_unknown_name_refused(tmp_path):
    code, entry = run(tmp_path, "vigilance-other", Runner(), op="apply", request_id="resp-0123456789ab")
    assert entry["result"] == "refused"


def test_isolate_apply_fails_when_iptables_command_fails(tmp_path):
    class FailingApplyRunner(Runner):
        def __call__(self, cmd):
            self.calls.append(cmd)
            if "-A" in cmd and "DROP" in cmd:
                return 1
            return 0 if "-C" not in cmd else 1

    code, entry = run(
        tmp_path,
        "vigilance-isolate",
        FailingApplyRunner(),
        op="apply",
        request_id="resp-0123456789ab",
        allow_ips=["192.168.0.12"],
    )
    assert code == 1
    assert entry["result"] == "error"
    assert "RuntimeError" in entry["detail"]


def test_isolate_apply_succeeds_when_chain_already_exists(tmp_path):
    class ExistingChainRunner(Runner):
        def __call__(self, cmd):
            self.calls.append(cmd)
            if "-N" in cmd:
                return 1  # iptables exits non-zero when chain already exists
            if "-C" in cmd:
                return 1
            return 0

    code, entry = run(
        tmp_path,
        "vigilance-isolate",
        ExistingChainRunner(),
        op="apply",
        request_id="resp-0123456789ab",
        allow_ips=["192.168.0.12"],
    )
    assert code == 0 and entry["result"] == "ok"


def test_isolate_undo_is_idempotent_when_chain_absent(tmp_path):
    class MissingChainRunner(Runner):
        def __call__(self, cmd):
            self.calls.append(cmd)
            if "-S" in cmd and ar.ISOLATE_CHAIN in cmd:
                return 1  # chain already absent
            return 0

    r = MissingChainRunner()
    code, entry = run(tmp_path, "vigilance-isolate", r, op="undo", request_id="resp-0123456789ab")
    assert code == 0 and entry["result"] == "ok"
    assert not any("-F" in c or "-X" in c for c in r.calls)


def test_isolate_undo_propagates_iptables_failure(tmp_path):
    class FailingUndoRunner(Runner):
        def __call__(self, cmd):
            self.calls.append(cmd)
            if "-X" in cmd:
                return 1
            return 0 if "-C" not in cmd else 1

    code, entry = run(
        tmp_path,
        "vigilance-isolate",
        FailingUndoRunner(),
        op="undo",
        request_id="resp-0123456789ab",
    )
    assert code == 1
    assert entry["result"] == "error"
    assert "RuntimeError" in entry["detail"]


def test_block_special_and_mapped_ips_refused(tmp_path):
    for bad_ip in ("0.0.0.0", "0.0.0.1", "224.0.0.1", "240.0.0.1", "255.255.255.255", "::ffff:192.168.0.12", "::ffff:240.0.0.1", "fe80::1"):
        r = Runner()
        code, entry = run(tmp_path, "vigilance-block-ip", r, op="apply", request_id="resp-0123456789ab", srcip=bad_ip)
        assert code == 3 and entry["result"] == "refused"
        assert r.calls == []


def test_block_apply_fails_when_hook_fails(tmp_path):
    class FailingHookRunner(Runner):
        def __call__(self, cmd):
            self.calls.append(cmd)
            if "-I" in cmd and "INPUT" in cmd:
                return 1
            return 0 if "-C" not in cmd else 1

    code, entry = run(tmp_path, "vigilance-block-ip", FailingHookRunner(), op="apply", request_id="resp-0123456789ab", srcip="203.0.113.7")
    assert code == 1 and entry["result"] == "error"


def test_forensics_undo_and_invalid_op_and_bad_user_refused(tmp_path):
    code, entry = run(tmp_path, "vigilance-forensics", Runner(), op="undo", request_id="resp-0123456789ab")
    assert code == 3 and entry["result"] == "refused"

    code2, entry2 = run(tmp_path, "vigilance-block-ip", Runner(), op="drop", request_id="resp-0123456789ab", srcip="203.0.113.7")
    assert code2 == 3 and entry2["result"] == "refused"

    code3, entry3 = run(tmp_path, "vigilance-user", Runner(), op="apply", request_id="resp-0123456789ab", user="bad;user")
    assert code3 == 3 and entry3["result"] == "refused"


