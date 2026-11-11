---
title: Cloud LLM Setup and Model Selection
tags: [vigilance, llm, models, settings, api-keys]
status: current
updated: 2026-11-10
---

# Cloud LLM Setup and Model Selection

> [!abstract] Goal
> Add a provider key safely, then choose and test a different model for each agent from the website.

## Two separate settings

Do not confuse credentials with model assignments:

- An API key proves that the server may call a provider. It belongs in `.env` only.
- A model assignment chooses which configured provider and model an agent uses. It is changed from the website and stored in PostgreSQL.

The website never receives or saves the plaintext key.

## Supported providers

| Provider | `.env` variable | API style |
| --- | --- | --- |
| NVIDIA NIM | `NVIDIA_API_KEY` | OpenAI-compatible |
| DeepSeek | `DEEPSEEK_API_KEY` | OpenAI-compatible |
| OpenAI | `OPENAI_API_KEY` | OpenAI-compatible |
| OpenRouter | `OPENROUTER_API_KEY` | OpenAI-compatible |

Offline deterministic mode requires no key and remains useful for safe demonstrations and system testing.

## Step 1 - Create a provider key

Create the key in the provider's official console. Use a project-specific key instead of a personal all-purpose key when the provider supports projects or workspaces.

Recommended provider-side controls:

- set a low initial spending or credit limit;
- restrict the key to the smallest required project;
- enable usage alerts;
- do not enable unrelated APIs;
- record the key in a password manager;
- never paste the key into the website or a report.

## Step 2 - Add it to `.env`

Stop displaying or sharing your screen before opening the file.

```powershell
Set-Location 'C:\Users\majdi\vigilanceai'
notepad.exe .env
```

Example:

```dotenv
OPENAI_API_KEY=<your-provider-key>
```

Do not add quotes unless the actual key contains a character that requires them.

## Step 3 - Recreate the agent services

Environment variables are read when a container starts. Recreate both agent containers:

```powershell
docker compose up -d --force-recreate agents-api agents-worker
```

Then verify:

```powershell
docker compose ps agents-api agents-worker
curl.exe http://127.0.0.1:8100/ready
```

## Step 4 - Choose models from the website

1. Open `http://localhost:8080`.
2. Go to **Settings**.
3. Find **AI Models**.
4. Select an agent.
5. Select the configured provider.
6. Refresh or load its model catalog.
7. Choose a model.
8. Save the assignment.
9. Run the capability test.

Repeat for Orchestrator, Triage, Malware and Hunter. They do not need to use the same model or provider.

## What the capability test checks

The probe asks the model to call one harmless structured function exactly once. A result of `supported` confirms the selected model can return the tool-call format required by the agent runtime.

Do not use a model marked `unsupported` for an agent even if it can produce good prose. These agents need reliable structured tool use.

## How to choose models

| Agent | Most important properties |
| --- | --- |
| Orchestrator | Strong planning, selective delegation, structured synthesis, reliable tool calls |
| Triage | Fast tool use, sequence reasoning, clear uncertainty, moderate cost |
| Malware | Careful evidence separation, IOC reasoning, low hallucination, structured output |
| Hunter | Longer-context correlation, hypothesis testing, alternate explanations |

A practical first configuration uses the strongest reliable model for Orchestrator and Hunter, with faster lower-cost models for Triage and Malware. Measure real case quality before optimizing cost.

## Recommended evaluation method

Use a small fixed set of known alerts:

- clear SSH brute force followed by success;
- suspicious file with a known hash;
- ambiguous low-severity alert;
- cross-host indicator scenario;
- case with missing evidence.

For each model, record:

- whether the capability probe passes;
- tools called;
- unsupported claims;
- evidence references;
- time to completion;
- token or financial cost;
- whether the report helps a non-specialist understand the event.

Do not select a model only because its answer sounds confident.

## Changing one model safely

Changing an assignment affects future agent runs. Existing reports remain stored as historical outputs.

After changing a model:

1. run the capability probe;
2. investigate a safe test alert;
3. inspect evidence references;
4. compare with the previous model;
5. keep the assignment only if quality is acceptable.

## Removing a provider

1. Reassign every agent using it to offline mode or another configured provider.
2. Remove the key from `.env`.
3. Recreate `agents-api` and `agents-worker`.
4. Revoke the key in the provider console.
5. Check provider usage for unexpected calls.

## Common errors

| Error | Likely cause | Fix |
| --- | --- | --- |
| Provider says not configured | Key is empty or container was not recreated | Update `.env` and recreate agent services |
| 401 | Invalid or revoked key | Generate a valid key and replace it |
| 402 or insufficient balance | No credits | Add a controlled budget or choose another provider |
| 429 | Provider rate/concurrency limit | Wait, reduce concurrency or request a higher limit |
| Model list empty | Catalog endpoint failure or account restriction | Check agent logs and provider account |
| Probe unsupported | Model does not return required tool calls | Choose another model |

Next: [[11 - VirusTotal and Limited APIs]]

