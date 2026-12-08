# Vigilance Active Response for Windows agents

Not installed on any endpoint yet (decision of 2026-12-06: Bunny is left alone this round).

## Install (run as Administrator on the endpoint)

```powershell
$bin = "${env:ProgramFiles(x86)}\ossec-agent\active-response\bin"
Copy-Item vigilance_ar.ps1, vigilance-block-ip.cmd, vigilance-isolate.cmd, vigilance-user.cmd, vigilance-forensics.cmd $bin
```

Then add the agent's ID to `SOAR_ALLOWED_AGENTS` on VM101 only after Majdi approves live actions for that endpoint.

## What each action does

| Wrapper | apply | undo |
|---|---|---|
| `vigilance-block-ip.cmd` | firewall rules `Vigilance-Block-<ip>` (in and out) | deletes them |
| `vigilance-isolate.cmd` | allow rules for the Wazuh manager addresses and `tailscaled.exe`, then firewall policy `blockinbound,blockoutbound` | policy `blockinbound,allowoutbound` (Windows default) and deletes the allow rules |
| `vigilance-user.cmd` | `net user <name> /active:no` | `/active:yes` |
| `vigilance-forensics.cmd` | processes, TCP connections, local users and the last 200 Security events written to `active-response\vigilance-forensics\<request_id>\` | none |

Undo of isolation restores the Windows default policy, not a custom one. Check the endpoint's firewall policy before isolating a machine with a non-default policy.

## Test without changing anything

```powershell
powershell -NoProfile -File tests\run-whatif.ps1   # prints WHATIF OK
```
