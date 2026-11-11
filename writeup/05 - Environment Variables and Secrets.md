---
title: Environment Variables and Secrets
tags: [vigilance, configuration, secrets, security]
status: current
updated: 2026-11-10
---

# Environment Variables and Secrets

> [!abstract] Goal
> Create a safe `.env` file, understand every setting, and keep credentials out of Git and the browser.

## Create the local file

From the project root:

```powershell
Copy-Item -LiteralPath '.env.example' -Destination '.env'
```

Open `.env` in a local editor:

```powershell
notepad.exe .env
```

## Settings that must be random

| Variable | Used for |
| --- | --- |
| `POSTGRES_PASSWORD` | PostgreSQL database account |
| `VIGIL_AGENTS_TOKEN` | Backend to agents API authentication |
| `N8N_ENCRYPTION_KEY` | Encryption of n8n credential material |
| `N8N_WEBHOOK_TOKEN` | Backend to n8n webhook authentication |
| `N8N_CALLBACK_TOKEN` | n8n to backend callback authentication |

Generate a 32-byte hexadecimal value in PowerShell:

```powershell
$bytes = New-Object byte[] 32
[System.Security.Cryptography.RandomNumberGenerator]::Fill($bytes)
([System.BitConverter]::ToString($bytes)).Replace('-', '').ToLowerInvariant()
```

Run it separately for each secret and paste each result after the matching `=`.

> [!warning] Never reuse one value everywhere
> Separate tokens limit the damage if one credential is exposed.

## Wazuh initial credentials

The local Docker configuration begins with the Wazuh demo credentials whose password hashes are bundled in the configuration:

```dotenv
WAZUH_INDEXER_PASSWORD=SecretPassword
WAZUH_API_PASSWORD=MyS3cr37P450r.*-
```

These are acceptable only for a localhost lab. Before any shared-network or production deployment, follow Wazuh's official password-rotation procedure and update every dependent service consistently.

## Cloud and enrichment keys

These may remain empty:

```dotenv
NVIDIA_API_KEY=
DEEPSEEK_API_KEY=
OPENAI_API_KEY=
OPENROUTER_API_KEY=
VIRUSTOTAL_API_KEY=
```

An empty LLM key means that provider is shown as not configured. Offline deterministic mode remains available.

An empty VirusTotal key disables external reputation lookup. Malware investigation still uses Wazuh evidence, static metadata and endpoint context.

## Dry-run response mode

Keep this setting during setup and testing:

```dotenv
N8N_DRY_RUN=true
```

In dry-run mode, n8n validates the approved action and records a successful simulation without changing an endpoint, firewall or user account.

Do not change it to `false` merely to remove a label from the UI. Live adapters, credentials, allowlists, rollback plans and organizational authorization must exist first.

## Example structure

```dotenv
POSTGRES_PASSWORD=<unique-random-value>
VIGIL_AGENTS_TOKEN=<unique-random-value>
N8N_ENCRYPTION_KEY=<unique-random-value>
N8N_WEBHOOK_TOKEN=<unique-random-value>
N8N_CALLBACK_TOKEN=<unique-random-value>
N8N_DRY_RUN=true

WAZUH_INDEXER_PASSWORD=SecretPassword
WAZUH_API_PASSWORD=MyS3cr37P450r.*-

NVIDIA_API_KEY=
DEEPSEEK_API_KEY=
OPENAI_API_KEY=
OPENROUTER_API_KEY=
VIRUSTOTAL_API_KEY=
```

Do not copy angle brackets literally.

## Validate without printing secrets

This check prints only variable names that are missing or still placeholders:

```powershell
$required = 'POSTGRES_PASSWORD','VIGIL_AGENTS_TOKEN','N8N_ENCRYPTION_KEY','N8N_WEBHOOK_TOKEN','N8N_CALLBACK_TOKEN'
$config = @{}
Get-Content -LiteralPath '.env' | ForEach-Object {
    if ($_ -match '^([^#=]+)=(.*)$') { $config[$matches[1].Trim()] = $matches[2] }
}
$required | Where-Object {
    -not $config.ContainsKey($_) -or
    [string]::IsNullOrWhiteSpace($config[$_]) -or
    $config[$_] -like 'CHANGE_ME*'
}
```

No output means the required entries are present.

## How credentials flow

- Docker Compose reads `.env`.
- Compose injects only the required variables into each container.
- The agents process reads cloud keys from its environment.
- The browser receives only a `configured: true/false` flag.
- Model assignments are stored in PostgreSQL without keys.

## If a secret is exposed

1. Stop the affected integration.
2. Revoke or rotate the external API key at the provider.
3. Generate a replacement local token.
4. Update `.env`.
5. Recreate affected containers with `docker compose up -d --force-recreate <service>`.
6. Review audit and provider usage records.

Next: [[06 - Docker Build and First Start]]

