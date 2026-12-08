---
title: What Vigilance Is
tags: [vigilance, concepts, beginner]
status: current
updated: 2026-11-10
---

# What Vigilance Is

> [!abstract] Goal
> Understand what the project does, what problem each component solves, and what it does not do.

## The short explanation

Vigilance is a local-first security operations platform. Wazuh collects and detects endpoint security events. Vigilance turns selected alerts into cases, lets specialized AI agents investigate the evidence, explains the result in clear language, and requires a human decision before any response request reaches n8n.

It is designed to help a SOC analyst answer five questions:

1. What happened?
2. Which device or user is affected?
3. What evidence supports the conclusion?
4. How confident should we be?
5. What should a human do next?

## The major parts

| Part | Plain-language role |
| --- | --- |
| Wazuh agent | Runs on a monitored device and collects security telemetry. |
| Wazuh Manager | Receives endpoint data, applies decoders and rules, and creates alerts. |
| Wazuh Indexer | Stores searchable Wazuh alerts and security state. |
| Wazuh Dashboard | Wazuh's native administration and investigation interface. |
| Vigilance frontend | The simpler day-to-day website for alerts, cases, AI reports and approved responses. |
| Vigilance backend | Enforces application policy and connects the website to Wazuh, PostgreSQL, agents and n8n. |
| PostgreSQL | Persists alerts, cases, audit events, agent jobs, evidence, reports, assignments and n8n data. |
| Agents API | Accepts authenticated investigation work and exposes safe model settings. |
| Agents worker | Leases jobs from PostgreSQL and runs the investigation workflow. |
| n8n | Executes only a backend-approved response workflow. It is currently dry-run only. |
| VirusTotal | Optional hash reputation source used only when malware evidence justifies it. |
| Cloud LLM | Optional reasoning model selected independently for each AI agent. |

## What “local-first” means

The website, databases, Wazuh and agent runtime execute in Docker on your computer. The project can operate in deterministic offline mode without a cloud model. If you configure a cloud LLM, bounded case context and tool results are sent to that provider.

Local-first does not mean every data source is local. VirusTotal and cloud LLM providers are external services when enabled.

## What the AI agents are allowed to do

The agents can:

- read a normalized alert;
- query scoped Wazuh evidence;
- read endpoint status, vulnerability and inventory context;
- perform safe static file metadata analysis in an allowlisted directory;
- selectively query VirusTotal by hash;
- create evidence-linked findings, hypotheses and next steps.

The agents cannot:

- execute a suspicious file;
- upload files to VirusTotal;
- run arbitrary Wazuh queries supplied by a model;
- call Wazuh Active Response;
- call n8n;
- isolate a computer, block an IP or disable an account;
- mark their own findings as human-approved.

> [!important] AI is an investigator, not an authority
> Agent output is a structured recommendation. A human analyst owns the case lifecycle, accepts or rejects findings, and approves any response request.

## What happens to completed alerts

Resolving or closing a Vigilance case does not delete the source Wazuh alert. The records serve different purposes:

- Wazuh keeps the source event according to the Wazuh index retention policy.
- Vigilance keeps the case disposition, resolution summary and audit trail in PostgreSQL.
- Closing a case removes it from active work views, but the history remains available.

This preserves evidence and supports later review.

## Why Docker is used

Each responsibility has its own container so dependencies and upgrades remain isolated. The current stack intentionally separates Wazuh Manager, Wazuh Indexer and Wazuh Dashboard because they are different services with different storage and failure modes.

Docker Compose gives the project one command to build, start and connect the full system while preserving data in named volumes.

## What “working” means for this project

A working installation has all of the following:

- the website loads;
- the backend health endpoint reports `healthy`;
- PostgreSQL accepts connections;
- Wazuh Manager and Indexer respond;
- the agent API reports ready;
- the worker is healthy and can lease jobs;
- n8n is reachable and its approved-response workflow is active;
- model credentials stay outside the browser;
- reports are evidence-linked and responses remain human-approved.

Next: [[02 - Architecture and Data Flow]]

