---
title: Using the Website and Handling Cases
tags: [vigilance, user-guide, cases, incidents, reports]
status: current
updated: 2026-11-10
---

# Using the Website and Handling Cases

> [!abstract] Goal
> Use every major website section and handle a security alert from discovery to closure.

## Overview

The Overview page answers:

- Is the system connected?
- How many alerts are stored?
- How severe are they?
- Which rules and endpoints appear most often?
- How many investigations are active, completed, failed or awaiting review?

Counts use Wazuh rule levels:

| Display group | Wazuh level |
| --- | --- |
| Critical | 12 or higher |
| High | 10 to 11 |
| Medium | 7 to 9 |
| Low | 0 to 6 |

Severity is a prioritization signal, not proof of compromise.

## Alerts

The Alerts page can retrieve recent Wazuh alerts and synchronize them into PostgreSQL.

Typical workflow:

1. Select **Sync alerts**.
2. Search by description, rule ID, agent name or alert ID.
3. Filter by severity.
4. Open an alert.
5. Read its plain-language summary and technical details.
6. Start an investigation when the alert needs correlation or explanation.

Synchronization skips duplicate alert IDs.

## Endpoints

The Endpoints page displays Wazuh-enrolled devices and their status. Use it to notice:

- disconnected agents;
- unexpected endpoint names;
- devices that have never connected;
- endpoints associated with frequent alerts.

Use Wazuh Dashboard for detailed agent configuration and grouping.

## AI Analyst

The AI Analyst page starts or follows investigations.

An investigation can finish as:

- `completed`: expected analysis completed;
- `partial`: useful evidence exists, but a source or specialist was unavailable;
- `failed`: the investigation could not produce a valid result;
- `cancelled`: work was cancelled;
- active states such as queued or running.

Do not confuse technical job status with the human case lifecycle.

## Incidents and the human lifecycle

```text
New -> Triage -> Investigating -> Awaiting review -> Resolved -> Closed
```

Meaning:

| State | Human meaning |
| --- | --- |
| New | The case exists but has not been assessed. |
| Triage | Someone is validating urgency and scope. |
| Investigating | Evidence collection and analysis are active. |
| Awaiting review | Findings are ready for a human decision. |
| Resolved | A disposition and resolution explanation are recorded. |
| Closed | The resolved case is no longer active work. |

Valid transitions prevent accidental skipping. A resolved case can be reopened into Investigating if new evidence appears.

## Reviewing an AI report

Read in this order:

1. **Plain-language summary**: what the system believes happened.
2. **Security assessment**: malicious, suspicious, benign, inconclusive or equivalent assessment.
3. **Observed facts**: direct evidence rather than interpretation.
4. **Hypotheses**: explanations and confidence.
5. **Evidence references**: which stored records support each claim.
6. **Coverage and gaps**: missing logs, failed sources or time windows.
7. **Recommended next steps**: human actions, not executed actions.

Ask:

- Does every important claim cite evidence?
- Does the evidence actually support the claim?
- Did the report confuse absence of evidence with proof of absence?
- Is there a plausible benign explanation?
- Is the time window wide enough?
- Are the affected user and endpoint correct?

## Analyst review decisions

- `findings_accepted`: the report is sufficiently supported.
- `findings_rejected`: the report is wrong or inadequately supported.
- `escalated`: a senior analyst or another team must review it.

Add a note explaining why. The note is more useful later than the decision label alone.

## Resolving a case

Resolution requires:

- a disposition;
- a clear resolution summary.

Available dispositions:

- true positive;
- false positive;
- benign expected;
- duplicate;
- inconclusive.

A good resolution summary states:

- what happened;
- what evidence led to the decision;
- what was affected;
- what action was taken or intentionally not taken;
- whether monitoring or follow-up remains.

## Response Automation

Create a response request only from an existing case. Choose an allowlisted action, exact target and specific reason. Another human decision approves or rejects it.

The current system displays dry-run completion. No endpoint change is made.

## Settings

Settings shows:

- integration health;
- masked credential status;
- n8n dry-run status;
- each agent's provider and model;
- provider model catalogs;
- structured tool-calling probes.

Keys never appear in the browser.

## Audit log

The audit log is append-only through the application. It records actions such as:

- alert synchronization;
- investigation submission;
- analyst review;
- lifecycle changes;
- response request;
- response decision;
- dispatch and completion.

Use it to reconstruct who or what changed application state and when.

## Complete example workflow

1. Wazuh agent sends an authentication alert.
2. Wazuh Manager analyzes it and Indexer stores it.
3. Analyst syncs alerts in Vigilance.
4. Analyst opens the alert and starts an investigation.
5. Orchestrator selects Triage and possibly Hunter.
6. Agents query bounded Wazuh evidence.
7. Worker saves an evidence-linked report.
8. Case moves to Awaiting review.
9. Analyst verifies evidence and accepts, rejects or escalates findings.
10. Analyst records the disposition and resolution.
11. If justified, analyst creates a response request.
12. Human approval sends it to n8n in dry-run mode.
13. The audit trail preserves the entire sequence.
14. Analyst closes the resolved case.

Next: [[14 - Testing and Verification]]

