---
title: Preparation and Requirements
tags: [vigilance, setup, windows, docker, wsl]
status: current
updated: 2026-11-10
---

# Preparation and Requirements

> [!abstract] Goal
> Prepare a Windows computer that can reliably run the complete Docker stack.

## Recommended computer

| Resource | Minimum for a lab | Recommended |
| --- | ---: | ---: |
| System RAM | 8 GB | 16 GB or more |
| Free disk | 50 GB | 80 GB or more |
| CPU | 4 logical cores | 8 or more |
| Virtualization | Required | Required |
| Internet | Required for first image pull | Stable broadband |

Wazuh Indexer alone uses a 1 GB Java heap in this project. Docker Desktop, WSL2, PostgreSQL, Wazuh and the application containers also need memory. Give Docker Desktop at least 8 GB if the computer has enough RAM.

## Software

Required:

- Windows 10 or Windows 11 with hardware virtualization enabled;
- WSL2;
- Docker Desktop using Linux containers;
- Git;
- PowerShell.

Optional for development:

- VS Code;
- Python 3.11 or newer;
- Node.js and npm.

You do not need host Python or Node.js merely to run the Docker deployment.

## Step 1 - Check Windows and virtualization

Open PowerShell and run:

```powershell
systeminfo.exe
```

Near the bottom, check the Hyper-V/virtualization requirements. If virtualization is disabled, enable Intel VT-x or AMD-V/SVM in BIOS/UEFI.

## Step 2 - Install or update WSL

Run PowerShell as Administrator:

```powershell
wsl --install
wsl --update
```

Restart Windows if requested. Then verify:

```powershell
wsl --version
wsl --status
```

Docker's current Windows documentation recommends a supported WSL2 release and lists 8 GB system RAM as a hardware prerequisite.

## Step 3 - Install Docker Desktop

Install Docker Desktop from the official Docker website. During setup, choose the WSL2 backend and Linux containers.

After Docker Desktop starts, verify:

```powershell
docker version
docker compose version
docker info
```

Both the Docker client and server sections must appear. If only the client appears, Docker Desktop is not fully running.

## Step 4 - Allocate resources

In Docker Desktop, open **Settings > Resources**. If resource controls are available, use approximately:

- 8 GB memory or more;
- 4 CPUs or more;
- at least 50 GB available virtual disk space.

Do not starve Windows. On a 16 GB computer, 8 GB for Docker is a reasonable lab starting point.

## Step 5 - Configure Wazuh's kernel requirement

Wazuh Indexer requires:

```text
vm.max_map_count=262144
```

Check it inside Docker's Linux environment:

```powershell
wsl -d docker-desktop sysctl vm.max_map_count
```

If it is lower than `262144`, set it for the running environment:

```powershell
wsl -d docker-desktop -u root sysctl -w vm.max_map_count=262144
```

> [!note]
> Docker Desktop or WSL updates may reset kernel settings. Recheck this value if Wazuh Indexer begins restarting.

## Step 6 - Install Git

```powershell
winget install --id Git.Git -e
git --version
```

Close and reopen PowerShell if `git` is not immediately found.

## Step 7 - Check ports before starting

```powershell
Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue |
  Where-Object LocalPort -in 5432,5678,8000,8080,8100,8443,9200,1514,1515,55200 |
  Sort-Object LocalPort
```

If another application already uses a required port, stop that application or carefully change the host-side port in `compose.yaml`.

## Preparation checklist

- [ ] Hardware virtualization is enabled.
- [ ] WSL2 is installed and updated.
- [ ] Docker Desktop is running Linux containers.
- [ ] `docker version` shows a server.
- [ ] Docker has enough RAM and disk.
- [ ] `vm.max_map_count` is `262144` or higher.
- [ ] Git is installed.
- [ ] Required ports are available.

## Official references

- [Docker Desktop installation on Windows](https://docs.docker.com/desktop/setup/install/windows-install/)
- [Wazuh Docker deployment requirements](https://documentation.wazuh.com/current/deployment-options/docker/wazuh-container.html)

Next: [[04 - Get the Project and Understand the Folders]]

