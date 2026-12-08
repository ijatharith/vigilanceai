---
title: First Login and Service URLs
tags: [vigilance, urls, login, first-run]
status: current
updated: 2026-11-10
---

# First Login and Service URLs

> [!abstract] Goal
> Open every user-facing service and complete first-run ownership without exposing secrets.

## Vigilance website

Open:

```text
http://localhost:8080
```

The current local website does not have user authentication. It is therefore bound to localhost and must not be exposed to a shared network.

Use this website for normal work:

- overview and health;
- Wazuh alerts;
- endpoints;
- AI investigations;
- incidents and lifecycle;
- response requests;
- integration and model settings.

## Wazuh Dashboard

Open:

```text
https://localhost:8443
```

The browser will warn about a self-signed certificate. For this local lab, verify that the URL is exactly `localhost:8443`, then continue.

The initial username is `admin`. Read `WAZUH_INDEXER_PASSWORD` from your local `.env` file for the initial password.

Use Wazuh Dashboard for:

- enrolling and grouping endpoint agents;
- detailed Wazuh event searches;
- vulnerability, file-integrity and configuration views;
- Wazuh rule and manager administration.

## n8n

Open:

```text
http://localhost:5678
```

On the first visit, n8n requires an owner account:

1. Enter your own email address.
2. Enter your name.
3. Choose a unique password with at least eight characters, a number and a capital letter.
4. Save it in your password manager.
5. Finish the local onboarding screens.

The workflow named **Vigilance Approved Response** is imported and published automatically. You should not need to recreate it manually.

> [!note]
> Recent n8n versions do not support disabling the login screen. The owner account is a normal required first-run step.

## Developer and diagnostic URLs

| URL | Purpose |
| --- | --- |
| `http://localhost:8000/docs` | Vigilance backend OpenAPI explorer |
| `http://localhost:8100/docs` | Agents API OpenAPI explorer |
| `http://localhost:8000/api/v1/health` | Direct backend health |
| `http://localhost:8100/ready` | Agent database and connector readiness |
| `https://localhost:55200` | Host-side Wazuh Manager API |
| `https://localhost:9200` | Host-side Wazuh Indexer API |

Most agent API business routes require the bearer token in `.env`; the website backend supplies it internally.

## Quick access test

```powershell
curl.exe -sS -o NUL -w "Vigilance: %{http_code}`n" http://127.0.0.1:8080/
curl.exe -sS -o NUL -w "Backend: %{http_code}`n" http://127.0.0.1:8000/api/v1/health
curl.exe -sS -o NUL -w "Agents: %{http_code}`n" http://127.0.0.1:8100/ready
curl.exe -sS -o NUL -w "n8n: %{http_code}`n" http://127.0.0.1:5678/healthz
curl.exe -sk -o NUL -w "Wazuh Dashboard: %{http_code}`n" https://127.0.0.1:8443/
```

Expected results are `200` for the application services and normally `302` for the Wazuh Dashboard root because it redirects to its login application.

## What to do first in the website

1. Open **Settings**.
2. Confirm database, Wazuh Manager, Wazuh Indexer, agents and n8n show connected.
3. Confirm response automation says dry-run.
4. Confirm cloud providers show not configured unless you already added a key.
5. Open **Endpoints** after enrolling your first Wazuh device.
6. Open **Alerts**, sync alerts, and investigate a relevant alert.

Next: [[08 - Wazuh and Endpoint Enrollment]]

