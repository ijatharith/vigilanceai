---
title: Get the Project and Understand the Folders
tags: [vigilance, git, repository, folders]
status: current
updated: 2026-11-10
---

# Get the Project and Understand the Folders

> [!abstract] Goal
> Download the project, open the correct directory, and understand what each top-level folder owns.

## Fresh clone

Choose a parent folder. This guide uses `C:\Users\majdi`.

```powershell
Set-Location 'C:\Users\majdi'
git clone https://github.com/ijatharith/vigilanceai.git
Set-Location 'C:\Users\majdi\vigilanceai'
```

Verify the repository:

```powershell
git status
git remote -v
Get-ChildItem
```

> [!note] Current workstation
> The already prepared project is at `C:\Users\majdi\vigilanceai`. Do not clone over that folder.

## Current folder map

```text
vigilanceai/
|-- agents/
|   `-- vigil-agents/
|       |-- vigil/              Python agent package
|       |-- tests/              Agent regression tests
|       |-- fixtures/           Safe synthetic test evidence
|       |-- docs/               Agent technical documentation
|       |-- Dockerfile
|       `-- pyproject.toml
|-- backend/
|   |-- app/                    FastAPI application
|   |-- Dockerfile
|   `-- requirements.txt
|-- frontend/
|   |-- src/                    React and TypeScript source
|   |-- Dockerfile
|   |-- nginx.conf
|   `-- package.json
|-- infra/
|   |-- n8n/workflows/          Imported response workflow
|   |-- postgres/               First-start database initialization
|   `-- wazuh/                  Wazuh TLS and service configuration
|-- compose.yaml                Complete local deployment
|-- .env.example                Safe configuration template
|-- .env                        Local secrets, never commit
`-- README.md                   Project overview
```

## The important files

### `compose.yaml`

Defines every container, internal network, port, volume, dependency and health check. It is the main runtime blueprint.

### `.env.example`

Lists required settings without real secrets. It is safe to commit.

### `.env`

Contains local passwords, internal tokens and optional cloud keys. It is ignored by Git. Never paste it into an issue, report or screenshot.

### Dockerfiles

The backend, frontend and agents use multi-stage Docker builds. Build dependencies stay out of the smaller runtime stages.

### `infra/wazuh`

Contains the single-node Wazuh Indexer, Manager and Dashboard configuration plus certificate definitions.

### `infra/n8n/workflows/vigilance-response.json`

Contains the approval-gated response workflow automatically imported by the n8n container.

## What was intentionally removed

The old per-agent interactive CLIs were removed. They duplicated configuration and encouraged operators to bypass the website. The website is now the single operator interface for:

- launching investigations;
- viewing reports;
- reviewing findings;
- changing agent model assignments;
- checking integration health;
- creating and approving response requests.

## Git safety

Before changing files:

```powershell
git status --short
```

Never commit:

- `.env`;
- API keys;
- database exports containing sensitive alerts;
- Wazuh private keys;
- production reports with personal or confidential information.

## If the repository already has local changes

Do not run destructive commands such as `git reset --hard`. First inspect:

```powershell
git status
git diff --stat
git diff
```

Back up important work before rebasing, cleaning or replacing files.

Next: [[05 - Environment Variables and Secrets]]

