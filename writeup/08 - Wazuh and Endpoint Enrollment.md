---
title: Wazuh and Endpoint Enrollment
tags: [vigilance, wazuh, endpoints, enrollment]
status: current
updated: 2026-11-10
---

# Wazuh and Endpoint Enrollment

> [!abstract] Goal
> Understand Wazuh's components and connect a real Windows or Linux device safely.

## How Wazuh monitors a device

Yes, Wazuh normally monitors an endpoint using a Wazuh agent installed on that device.

The endpoint agent can collect or assess:

- operating-system and application logs;
- authentication activity;
- file integrity changes;
- running processes, packages, ports and services;
- security configuration assessment;
- vulnerability inventory;
- rootkit indicators;
- selected cloud or application logs.

The agent enrolls with the Manager and receives a unique authentication key. It sends telemetry through an encrypted and authenticated channel.

## What the three server containers do

| Container | Role |
| --- | --- |
| `wazuh.manager` | Enrollment, agent connections, decoding, rules, alerts and Manager API |
| `wazuh.indexer` | Searchable alert and security-state storage |
| `wazuh.dashboard` | Wazuh administration and investigation UI |

Vigilance queries both Manager and Indexer because agent status and historical evidence are different data sources.

## Find the Vigilance host's LAN address

On the computer running Docker:

```powershell
Get-NetIPAddress -AddressFamily IPv4 |
  Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } |
  Select-Object InterfaceAlias,IPAddress
```

Choose the address reachable from the endpoint, for example `192.168.1.50`. Do not use `localhost` from a different computer because `localhost` always means that computer itself.

## Required endpoint-to-manager ports

| Port | Protocol | Purpose |
| --- | --- | --- |
| 1515 | TCP | Agent enrollment |
| 1514 | TCP | Ongoing agent telemetry |

Port 514/UDP is only for optional syslog senders and is not needed for a normal Wazuh agent.

If Windows Firewall blocks the manager ports, run an elevated PowerShell on the Vigilance host:

```powershell
New-NetFirewallRule -DisplayName 'Vigilance Wazuh enrollment 1515' -Direction Inbound -Protocol TCP -LocalPort 1515 -Action Allow
New-NetFirewallRule -DisplayName 'Vigilance Wazuh agent events 1514' -Direction Inbound -Protocol TCP -LocalPort 1514 -Action Allow
```

Limit the rule's remote addresses to your trusted subnet in a serious environment.

## Recommended enrollment method

1. Open `https://localhost:8443`.
2. Sign in to Wazuh Dashboard.
3. Open the menu.
4. Go to **Agents management > Summary**.
5. Select **Deploy new agent**.
6. Choose the endpoint operating system and architecture.
7. Enter the Vigilance host's reachable LAN IP or DNS name.
8. Optionally choose an agent name and group.
9. Run the generated command as Administrator or root on the endpoint.
10. Start the Wazuh agent service.
11. Return to **Agents management > Summary** and verify it becomes active.

The dashboard-generated command is preferred because it matches the running Wazuh version and selected platform.

## Windows example for version 4.14.10

Run PowerShell as Administrator on the endpoint. Replace `<VIGILANCE_HOST_IP>`:

```powershell
Invoke-WebRequest -Uri 'https://packages.wazuh.com/4.x/windows/wazuh-agent-4.14.10-1.msi' -OutFile "$env:TEMP\wazuh-agent-4.14.10-1.msi"
msiexec.exe /i "$env:TEMP\wazuh-agent-4.14.10-1.msi" /q WAZUH_MANAGER="<VIGILANCE_HOST_IP>"
Start-Service wazuhsvc
Get-Service wazuhsvc
```

The service should show `Running`.

## Linux endpoint

Use **Deploy new agent** in Wazuh Dashboard and choose the exact Linux distribution. The wizard supplies the correct repository, package and manager address commands. Run them with `sudo`, then enable and start the service.

Typical verification:

```bash
sudo systemctl status wazuh-agent
sudo tail -n 100 /var/ossec/logs/ossec.log
```

## Verify from Vigilance

After Wazuh reports the agent active:

1. Open the Vigilance website.
2. Open **Endpoints**.
3. Confirm the device appears and its status is active.
4. Open **Alerts** after the endpoint generates security activity.
5. Synchronize alerts into Vigilance.

## If the agent does not connect

From the endpoint:

```powershell
Test-NetConnection <VIGILANCE_HOST_IP> -Port 1515
Test-NetConnection <VIGILANCE_HOST_IP> -Port 1514
```

Then check:

- the Manager container is running;
- Windows Firewall permits the ports;
- the endpoint and server clocks are correct;
- the manager address in the agent configuration is not `localhost`;
- the endpoint agent version is compatible;
- the agent log contains a useful enrollment or connection error.

## What Wazuh gives the agents

Vigilance can use Wazuh for more than receiving alerts:

- endpoint enrollment and status;
- authentication sequences;
- session and command timelines;
- cross-host indicator correlation;
- vulnerability state;
- process, package, port and service inventory;
- nearby security events;
- file integrity and malware-related alert context.

This reduces unnecessary cloud calls and gives the agents local, evidence-based context first.

## Official references

- [Deploying Wazuh agents on Windows](https://documentation.wazuh.com/current/installation-guide/wazuh-agent/wazuh-agent-package-windows.html)
- [Wazuh agent enrollment methods](https://documentation.wazuh.com/current/user-manual/agent/agent-enrollment/enrollment-methods/index.html)
- [Wazuh agent components](https://documentation.wazuh.com/current/getting-started/components/wazuh-agent.html)

Next: [[09 - AI Agents, Tools and APIs]]

