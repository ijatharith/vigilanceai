---
title: VirusTotal and Limited APIs
tags: [vigilance, virustotal, quotas, api-limits, cost-control]
status: current
updated: 2026-11-10
---

# VirusTotal and Limited APIs

> [!abstract] Goal
> Understand when Vigilance uses limited external APIs, how it avoids waste, and which limits must be monitored.

## VirusTotal is supporting evidence

VirusTotal reputation is not absolute proof that a file is malicious or safe.

- A malicious count may represent a real threat, a potentially unwanted program, an administrative tool or a false positive.
- A zero-detection result may mean the file is new, private, packed or simply not yet classified.
- The result must be interpreted with local Wazuh evidence, file origin, behavior, signer, user context and timeline.

## When Vigilance may call VirusTotal

All of these conditions must be satisfied:

1. The case contains a valid MD5, SHA-1 or SHA-256 hash.
2. Wazuh or local evidence contains a malware-specific detection or a high-severity file alert.
3. The Malware agent chooses the reputation tool within its bounded tool budget.
4. A cached result is not already available.
5. `VIRUSTOTAL_API_KEY` is configured.

The current cache lifetime is seven days.

## What Vigilance sends

Vigilance sends only the file hash to retrieve an existing report.

It does not:

- upload the file;
- upload endpoint logs;
- submit a new URL for scanning;
- send every malware-labeled alert automatically;
- use VirusTotal as the only verdict.

This protects privacy and reduces quota consumption.

## Current VirusTotal public API limit

As documented by VirusTotal on November 10, 2026, the Public API is limited to:

- 4 requests per minute;
- 500 requests per day.

VirusTotal also states that its Public API has usage restrictions, including restrictions on commercial products and some business workflows. A production SOC integration may require a Premium license.

When quota is exhausted, API v3 normally returns HTTP `429`.

Always check your own VirusTotal key page because licensed quotas can differ.

## Other APIs with limits or costs

| API | What can limit it | How Vigilance reduces impact |
| --- | --- | --- |
| OpenAI | Project rate limits, token limits and account budget | Per-agent selection, bounded tool loops, provider budget controls |
| DeepSeek | Account concurrency/QPS, balance and overload | Maximum tool calls, controlled worker count, retryable errors |
| NVIDIA hosted NIM | Account/catalog limits and possible HTTP 429 | Bounded requests and alternative providers |
| OpenRouter | Credits, free-model caps, upstream provider limits | Key spending limits, model selection and provider routing |
| VirusTotal | Per-minute, daily and licensed monthly quotas | Evidence gate, hash only, seven-day cache |
| Wazuh APIs | Local CPU, memory and query load rather than an external quota | Fixed fields, fixed time windows and result limits |
| n8n | Local compute and database capacity | One approval-gated workflow and bounded payload |

Provider prices and limits change. Treat the provider console as the authoritative source for your account.

## Practical budget controls

1. Start with one cloud provider.
2. Use provider-side spending caps and alerts.
3. Use lower-cost models for frequent triage.
4. Reserve the strongest model for synthesis or complex hunts.
5. Keep one worker until usage is understood.
6. Investigate relevant alerts, not every low-value event.
7. Monitor HTTP 429, 402 and timeout rates.
8. Review provider usage weekly.
9. Keep offline mode available.

## Add a VirusTotal key

Edit `.env`:

```dotenv
VIRUSTOTAL_API_KEY=<your-key>
```

Recreate both agent containers:

```powershell
docker compose up -d --force-recreate agents-api agents-worker
```

Do not test by uploading a sample. Use a known non-sensitive hash and a controlled case.

## What happens when VirusTotal is unavailable

The investigation should report the enrichment source as unavailable or partial. It must not silently claim that a missing response means the file is clean.

The rest of the Malware agent can still use:

- Wazuh file and alert context;
- static metadata;
- endpoint vulnerability state;
- related events;
- cross-host indicator evidence.

## Official references

- [VirusTotal Public vs Premium API](https://docs.virustotal.com/reference/public-vs-premium-api)
- [VirusTotal quota handling](https://docs.virustotal.com/docs/consumption-quotas-handled)
- [DeepSeek rate limits](https://api-docs.deepseek.com/quick_start/rate_limit/)
- [OpenRouter pricing and limits](https://openrouter.ai/pricing)

Next: [[12 - n8n Response Automation]]

