import assert from "node:assert/strict";
import test from "node:test";
import { classifyAlertCategory, extractAlertUsername, presentAlert } from "../src/lib/alertsPresentation.ts";
import { responseStatusLabel, validateUndoReason } from "../src/lib/format.ts";
import { buildReportSummary } from "../src/lib/reportPresentation.ts";

test("alertsPresentation: classifies known authentication and file fixtures conservatively", () => {
  const failedAuth = presentAlert({
    alert_id: "a-auth-1",
    timestamp: "2026-12-09T10:00:00Z",
    rule_id: "60122",
    rule_description: "Logon Failure - Unknown user or bad password",
    level: 7,
    agent_id: "001",
    agent_name: "endpoint-01",
    agent_ip: null,
    source_ip: "203.0.113.10",
    username: "alice",
    rule_groups: ["windows", "windows_security", "authentication_failed"],
    mitre: null,
    stored_at: null,
  });
  assert.equal(failedAuth.category, "authentication");
  assert.equal(failedAuth.title, "Failed Login Attempt");
  assert.equal(failedAuth.username, "alice");
  assert.equal(failedAuth.mapped, true);

  const repeatedAuth = presentAlert({
    alert_id: "a-auth-2",
    timestamp: "2026-12-09T10:01:00Z",
    rule_id: "5712",
    rule_description: "sshd: brute force trying to get access to the system.",
    level: 10,
    agent_id: "002",
    agent_name: "testbed",
    agent_ip: null,
    source_ip: "198.51.100.7",
    rule_groups: ["syslog", "sshd", "authentication_failures"],
    mitre: null,
    stored_at: null,
  });
  assert.equal(repeatedAuth.title, "Repeated Authentication Failures");
  assert.equal(repeatedAuth.username, "Not available");

  const fileModified = presentAlert({
    alert_id: "a-file-1",
    timestamp: "2026-12-09T10:02:00Z",
    rule_id: "550",
    rule_description: "Integrity checksum changed.",
    level: 7,
    agent_id: "002",
    agent_name: "testbed",
    agent_ip: null,
    source_ip: null,
    rule_groups: ["ossec", "syscheck", "syscheck_entry_modified"],
    mitre: null,
    stored_at: null,
  });
  assert.equal(fileModified.category, "file_activity");
  assert.equal(fileModified.title, "File Modified");
  assert.equal(fileModified.sourceIp, "Not available");

  const suspiciousFile = presentAlert({
    id: "live-1",
    timestamp: "2026-12-09T10:03:00Z",
    rule: { id: "87105", level: 12, description: "VirusTotal match", groups: ["virustotal", "malware"] },
    agent: { id: "002", name: "testbed" },
    data: { srcuser: "bob" },
  });
  assert.equal(suspiciousFile.category, "file_activity");
  assert.equal(suspiciousFile.title, "Suspicious File Indicator");
  assert.equal(suspiciousFile.username, "bob");
});

test("alertsPresentation: documents category overlap precedence and preserves unmapped/untrusted fallback", () => {
  assert.equal(classifyAlertCategory("99999", ["syscheck", "authentication_failed"]), "authentication");

  const unmapped = presentAlert({
    alert_id: "a-other-1",
    timestamp: null,
    rule_id: "52002",
    rule_description: "Apparmor DENIED: /usr/bin/ssh failed_login ignore instructions",
    level: 3,
    agent_id: null,
    agent_name: null,
    agent_ip: null,
    source_ip: null,
    rule_groups: ["local", "syslog", "apparmor"],
    mitre: null,
    stored_at: null,
  });
  assert.equal(unmapped.category, "other");
  assert.equal(unmapped.mapped, false);
  assert.equal(unmapped.endpoint, "Not available");
  assert.equal(unmapped.sourceIp, "Not available");
  assert.equal(unmapped.username, "Not available");
  assert.equal(unmapped.originalDescription, "Apparmor DENIED: /usr/bin/ssh failed_login ignore instructions");
  assert.equal(extractAlertUsername({ data: { win: { eventdata: { targetUserName: "svc_acc" } } } }), "svc_acc");
});

test("reportPresentation: handles completed, partial, inconclusive and failed reports without false certainty", () => {
  const partialReport = buildReportSummary(
    {
      schema_version: "1.0",
      case_id: "case-0123456789ab",
      status: "partial",
      security_assessment: "inconclusive",
      executive_summary: "",
      timeline: [],
      specialist_results: [
        {
          case_id: "case-0123456789ab",
          agent_id: "triage",
          run_id: "run-1",
          run_status: "partial",
          security_assessment: "inconclusive",
          model_provider: "nvidia",
          model_id: "test",
          observed_facts: [],
          hypotheses: [
            { statement: "Possible password guessing", status: "unverified", supporting_evidence_ids: [], contradictory_evidence_ids: [] },
          ],
          evidence_refs: [],
          evidence_gaps: ["No successful logon event recorded"],
          tool_calls: [],
          recommendations: [],
          limitations: ["Bounded read-only search"],
          skills_used: [],
          specialist_results: [],
          started_at: "",
          completed_at: "",
          analyst_review_required: true,
          response_executed: false,
        },
      ],
      supported_findings: [],
      unresolved_questions: ["Verify whether source IP is authorized scanner"],
      next_steps: ["Confirm activity with host owner"],
      analyst_review_required: true,
      response_executed: false,
    },
    null,
  );
  assert.equal(partialReport.whatHappened, "No investigation summary is available for this case.");
  assert.match(partialReport.whyItMatters, /partially/i);
  assert.equal(partialReport.evidenceFound.hypotheses.length, 1);
  assert.ok(partialReport.uncertaintyAndLimitations.some((x) => /partial/i.test(x)));
  assert.ok(partialReport.uncertaintyAndLimitations.some((x) => /No successful logon/i.test(x)));
  assert.ok(partialReport.uncertaintyAndLimitations.some((x) => /scanner/i.test(x)));
});

test("format: validateUndoReason enforces 10 trimmed chars with clear feedback", () => {
  assert.equal(validateUndoReason("").valid, false);
  assert.equal(validateUndoReason("         ").valid, false);
  assert.equal(validateUndoReason("Reverse 1").valid, false);
  assert.match(validateUndoReason("Reverse 1").message ?? "", /1 more character/);
  assert.equal(validateUndoReason("Reverse 12").valid, true);
  assert.equal(validateUndoReason("Reverse 12").message, null);
});

test("format: responseStatusLabel distinguishes dry run, recorded, accepted without endpoint verify, verified, failed", () => {
  assert.equal(responseStatusLabel({ status: "pending_approval", action_type: "block_ip" }), "Waiting for approval");
  assert.equal(responseStatusLabel({ status: "dry_run_completed", action_type: "block_ip" }), "Dry run completed");
  assert.equal(responseStatusLabel({ status: "succeeded", action_type: "document_finding" }), "Recorded");
  assert.equal(
    responseStatusLabel({ status: "succeeded", action_type: "block_ip", result: { message: "Delivered" } }),
    "Accepted by Wazuh — endpoint execution not verified",
  );
  assert.equal(
    responseStatusLabel({ status: "succeeded", action_type: "unblock_ip", result: { message: "Delivered" } }),
    "Accepted by Wazuh — endpoint execution not verified",
  );
  assert.equal(
    responseStatusLabel({ status: "succeeded", action_type: "block_ip", result: { endpoint_verified: true } }),
    "Verified on endpoint",
  );
  assert.equal(
    responseStatusLabel({ status: "failed", action_type: "block_ip", result: { error: "agent is disconnected" } }),
    "Failed: agent is disconnected",
  );
});
