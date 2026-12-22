import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND_DIR = path.resolve(__dirname, "..");
const DIST_DIR = path.join(FRONTEND_DIR, "dist");
const CHROME_PATH = process.env.CHROME_PATH || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

function parseArgs(argv) {
  const opts = { liveUrl: process.env.VIGILANCE_LIVE_URL || "", skipMock: false };
  for (const arg of argv) {
    if (arg.startsWith("--live-url=")) opts.liveUrl = arg.slice("--live-url=".length);
    else if (arg === "--skip-mock") opts.skipMock = true;
  }
  return opts;
}

function makeMockState() {
  const storedAlerts = [];
  for (let i = 1; i <= 26; i++) {
    const id = `alert-${String(i).padStart(3, "0")}`;
    const isAuth = i % 3 === 1;
    const isFile = i % 3 === 2;
    storedAlerts.push({
      alert_id: id,
      timestamp: new Date(Date.UTC(2026, 11, 9, 12, 26 - i, 0)).toISOString(),
      rule_id: isAuth ? "5763" : isFile ? "550" : "52002",
      rule_description: isAuth
        ? "sshd: brute force trying to get access to the system."
        : isFile
          ? "Integrity checksum changed."
          : `Custom kernel audit event #${i}`,
      level: i === 1 ? 12 : isAuth ? 10 : isFile ? 7 : 4,
      agent_id: i % 2 === 0 ? "002" : "001",
      agent_name: i % 2 === 0 ? "vigilance-ar-testbed" : "Bunny",
      agent_ip: i % 2 === 0 ? "172.18.0.5" : "192.0.2.21",
      source_ip: isAuth ? "203.0.113.10" : null,
      username: isAuth ? "demo-analyst" : null,
      rule_groups: isAuth ? ["syslog", "sshd", "authentication_failures"] : isFile ? ["ossec", "syscheck", "syscheck_entry_modified"] : ["local", "syslog"],
      mitre: isAuth ? { id: ["T1110"], tactic: ["Credential Access"], technique: ["Brute Force"] } : null,
      stored_at: "2026-12-09T12:00:00Z",
      full_event: { id, rule: { id: isAuth ? "5763" : isFile ? "550" : "52002" }, data: { srcip: isAuth ? "203.0.113.10" : undefined } },
    });
  }

  const cases = [
    {
      case_id: "case-aaaa11112222",
      origin: "stored_alert",
      alert_id: "alert-001",
      alert_summary: "sshd: brute force trying to get access to the system.",
      alert_level: 12,
      status: "completed",
      security_assessment: "suspicious",
      lifecycle_status: "awaiting_review",
      assigned_to: null,
      disposition: null,
      resolution_summary: null,
      resolved_at: null,
      closed_at: null,
      review_decision: null,
      review_note: null,
      reviewed_at: null,
      created_at: "2026-12-09T11:30:00Z",
      updated_at: "2026-12-09T11:32:00Z",
    },
    {
      case_id: "case-bbbb33334444",
      origin: "manual",
      alert_id: null,
      alert_summary: "Integrity checksum changed.",
      alert_level: 7,
      status: "completed",
      security_assessment: "inconclusive",
      lifecycle_status: "resolved",
      assigned_to: "analyst-1",
      disposition: "inconclusive",
      resolution_summary: "Initial review completed; waiting on host owner confirmation.",
      resolved_at: "2026-12-09T11:10:00Z",
      closed_at: null,
      review_decision: "findings_accepted",
      review_note: "Verified checksum change window",
      reviewed_at: "2026-12-09T11:05:00Z",
      created_at: "2026-12-09T10:30:00Z",
      updated_at: "2026-12-09T11:10:00Z",
    },
    {
      case_id: "case-cccc55556666",
      origin: "manual",
      alert_id: null,
      alert_summary: "Failed cloud probe case",
      alert_level: 10,
      status: "failed",
      security_assessment: null,
      lifecycle_status: "new",
      assigned_to: null,
      disposition: null,
      resolution_summary: null,
      resolved_at: null,
      closed_at: null,
      review_decision: null,
      review_note: null,
      reviewed_at: null,
      created_at: "2026-12-09T09:00:00Z",
      updated_at: "2026-12-09T09:01:00Z",
    },
  ];

  const reports = {
    "case-aaaa11112222": {
      schema_version: "1.0",
      case_id: "case-aaaa11112222",
      status: "completed",
      security_assessment: "suspicious",
      executive_summary: "Multiple failed SSH login attempts observed from 203.0.113.10 targeting vigilance-ar-testbed.",
      timeline: [{ observed_at: "2026-12-09T11:30:00Z", native_event_id: "alert-001", source_type: "wazuh_alert" }],
      specialist_results: [
        {
          case_id: "case-aaaa11112222",
          agent_id: "triage",
          run_id: "run-triage-1",
          run_status: "completed",
          security_assessment: "suspicious",
          model_provider: "offline",
          model_id: "deterministic-readonly-v1",
          observed_facts: [
            { statement: "Source IP 203.0.113.10 recorded 15 failed attempts.", evidence_ids: ["ev-0001"], kind: "verified_observation", claims: [] },
          ],
          hypotheses: [{ statement: "Automated SSH credential stuffing", status: "unverified", supporting_evidence_ids: ["ev-0001"], contradictory_evidence_ids: [] }],
          evidence_refs: [{ evidence_id: "ev-0001", native_event_id: "alert-001", source_type: "wazuh_alert" }],
          evidence_gaps: ["No successful login observed"],
          tool_calls: [{ call_id: "call-1", tool_name: "wazuh_manager_agent", arguments: { agent_id: "002" }, status: "completed", evidence_ids: ["ev-0001"], error: null, duplicate: false }],
          recommendations: ["Consider blocking 203.0.113.10 on testbed"],
          limitations: ["Offline deterministic mode"],
          skills_used: ["ssh-triage"],
          specialist_results: [],
          started_at: "2026-12-09T11:30:01Z",
          completed_at: "2026-12-09T11:30:02Z",
          analyst_review_required: true,
          response_executed: false,
        },
        {
          case_id: "case-aaaa11112222",
          agent_id: "malware",
          run_id: "run-malware-1",
          run_status: "completed",
          security_assessment: "inconclusive",
          model_provider: "offline",
          model_id: "deterministic-readonly-v1",
          observed_facts: [],
          hypotheses: [],
          evidence_refs: [],
          evidence_gaps: ["No file hash supplied"],
          tool_calls: [],
          recommendations: [],
          limitations: ["Offline deterministic mode"],
          skills_used: [],
          specialist_results: [],
          started_at: "2026-12-09T11:30:02Z",
          completed_at: "2026-12-09T11:30:03Z",
          analyst_review_required: true,
          response_executed: false,
        },
      ],
      supported_findings: [
        { statement: "Source IP 203.0.113.10 recorded 15 failed attempts.", evidence_ids: ["ev-0001"], kind: "verified_observation", claims: [] },
      ],
      unresolved_questions: ["Confirm whether 203.0.113.10 is an authorized scanner."],
      next_steps: ["Block 203.0.113.10 on agent 002 after analyst review."],
      analyst_review_required: true,
      response_executed: false,
    },
    "case-bbbb33334444": {
      schema_version: "1.0",
      case_id: "case-bbbb33334444",
      status: "completed",
      security_assessment: "inconclusive",
      executive_summary: "File integrity checksum changed on lab endpoint.",
      timeline: [],
      specialist_results: [
        {
          case_id: "case-bbbb33334444",
          agent_id: "triage",
          run_id: "run-triage-2",
          run_status: "completed",
          security_assessment: "inconclusive",
          model_provider: "offline",
          model_id: "deterministic-readonly-v1",
          observed_facts: [{ statement: "File checksum modified for /etc/hosts.", evidence_ids: ["ev-0002"], kind: "verified_observation", claims: [] }],
          hypotheses: [],
          evidence_refs: [{ evidence_id: "ev-0002", native_event_id: "alert-002", source_type: "syscheck" }],
          evidence_gaps: [],
          tool_calls: [],
          recommendations: [],
          limitations: ["Offline deterministic mode"],
          skills_used: [],
          specialist_results: [],
          started_at: "2026-12-09T10:30:01Z",
          completed_at: "2026-12-09T10:30:02Z",
          analyst_review_required: true,
          response_executed: false,
        },
      ],
      supported_findings: [{ statement: "File checksum modified for /etc/hosts.", evidence_ids: ["ev-0002"], kind: "verified_observation", claims: [] }],
      unresolved_questions: [],
      next_steps: ["Verify change window with system administrator."],
      analyst_review_required: true,
      response_executed: false,
    },
  };

  const agents = [
    {
      id: "000",
      name: "majdi",
      ip: "127.0.0.1",
      registerIP: "127.0.0.1",
      status: "active",
      os: { name: "Ubuntu", version: "24.04", platform: "ubuntu", arch: "x86_64" },
      version: "Wazuh v4.9.0",
      lastKeepAlive: "9999-12-31T23:59:59Z",
      dateAdd: "2026-10-01T00:00:00Z",
      group: ["default"],
      group_config_status: "synced",
    },
    {
      id: "001",
      name: "Bunny",
      ip: "192.0.2.21",
      registerIP: "192.0.2.21",
      status: "active",
      os: { name: "Windows 11", version: "10.0", platform: "windows", arch: "x86_64" },
      version: "Wazuh v4.9.0",
      lastKeepAlive: new Date(Date.now() - 120_000).toISOString(),
      dateAdd: "2026-10-02T00:00:00Z",
      group: ["windows"],
      group_config_status: "synced",
    },
    {
      id: "002",
      name: "vigilance-ar-testbed",
      ip: "172.18.0.5",
      registerIP: "any",
      status: "active",
      os: { name: "Debian", version: "12", platform: "debian", arch: "x86_64" },
      version: "Wazuh v4.9.0",
      lastKeepAlive: new Date(Date.now() - 30_000).toISOString(),
      dateAdd: "2026-11-01T00:00:00Z",
      group: ["default"],
      group_config_status: "synced",
    },
    {
      id: "003",
      name: "lab-offline-node",
      status: "disconnected",
      os: { name: "Ubuntu", version: "22.04", platform: "ubuntu", arch: "x86_64" },
      version: "Wazuh v4.8.0",
      lastKeepAlive: "2026-12-01T00:00:00Z",
      disconnection_time: "2026-12-02T00:00:00Z",
      dateAdd: "2026-10-03T00:00:00Z",
      group: ["linux"],
      group_config_status: "not synced",
    },
  ];

  const soarRequests = [
    {
      request_id: "resp-111111111111",
      case_id: "case-aaaa11112222",
      action_type: "block_ip",
      target: "203.0.113.10",
      agent_id: "002",
      parent_request_id: null,
      undone_by: null,
      reason: "Block brute force source IP on testbed",
      status: "pending_approval",
      dry_run: true,
      execution_mode: "dry_run",
      requested_by: "local-analyst",
      decided_by: null,
      decision_note: null,
      decided_at: null,
      dispatched_at: null,
      completed_at: null,
      execution_id: null,
      result: {},
      created_at: "2026-12-09T11:40:00Z",
      updated_at: "2026-12-09T11:40:00Z",
    },
    {
      request_id: "resp-222222222222",
      case_id: "case-aaaa11112222",
      action_type: "block_ip",
      target: "198.51.100.77",
      agent_id: "002",
      parent_request_id: null,
      undone_by: null,
      reason: "Dry-run completed block for undo testing",
      status: "dry_run_completed",
      dry_run: true,
      execution_mode: "dry_run",
      requested_by: "local-analyst",
      decided_by: "local-analyst",
      decision_note: "Approved in QA",
      decided_at: "2026-12-09T11:20:00Z",
      dispatched_at: "2026-12-09T11:20:01Z",
      completed_at: "2026-12-09T11:20:02Z",
      execution_id: "exec-222",
      result: { dry_run: true, script: "vigilance-ar", op: "block-ip" },
      created_at: "2026-12-09T11:19:00Z",
      updated_at: "2026-12-09T11:20:02Z",
    },
    {
      request_id: "resp-333333333333",
      case_id: "case-bbbb33334444",
      action_type: "document_finding",
      target: "case-bbbb33334444",
      agent_id: null,
      parent_request_id: null,
      undone_by: null,
      reason: "Approved request awaiting dispatch retry",
      status: "approved",
      dry_run: true,
      execution_mode: "dry_run",
      requested_by: "local-analyst",
      decided_by: "local-analyst",
      decision_note: "Approved",
      decided_at: "2026-12-09T11:10:00Z",
      dispatched_at: null,
      completed_at: null,
      execution_id: null,
      result: { error: "n8n did not accept the request" },
      created_at: "2026-12-09T11:09:00Z",
      updated_at: "2026-12-09T11:10:00Z",
    },
  ];

  const aiAgents = [
    { agent_id: "orchestrator", display_name: "Orchestrator", purpose: "Coordinates specialist agents", tools: ["wazuh_manager_agent"], skills: ["routing"], provider: "offline", model_id: "deterministic-readonly-v1" },
    { agent_id: "triage", display_name: "Triage Analyst", purpose: "Triages authentication and host alerts", tools: ["wazuh_manager_agent", "wazuh_indexer_search"], skills: ["ssh-triage"], provider: "offline", model_id: "deterministic-readonly-v1" },
    { agent_id: "malware", display_name: "Malware Analyst", purpose: "Reviews file and hash indicators", tools: ["wazuh_fim_events"], skills: ["fim-check"], provider: "offline", model_id: "deterministic-readonly-v1" },
    { agent_id: "hunter", display_name: "Threat Hunter", purpose: "Correlates activity across endpoints", tools: ["wazuh_indexer_search"], skills: ["lateral-hunt"], provider: "offline", model_id: "deterministic-readonly-v1" },
  ];

  const providerState = {
    nvidia: {
      provider_id: "nvidia",
      display_name: "NVIDIA NIM",
      configured: false,
      preferred: true,
      recommended_models: {
        orchestrator: "nvidia/nemotron-3-ultra-550b-a55b",
        triage: "nvidia/nemotron-3.5-lightning-30b-a3b",
        malware: "nvidia/nemotron-3.5-lightning-30b-a3b",
        hunter: "nvidia/nemotron-3.5-lightning-30b-a3b",
      },
      models: [
        { model_id: "nvidia/nemotron-3-ultra-550b-a55b", display_name: "Nemotron 3 Ultra 550B" },
        { model_id: "nvidia/nemotron-3.5-lightning-30b-a3b", display_name: "Nemotron 3.5 Lightning 30B" },
      ],
    },
    deepseek: {
      provider_id: "deepseek",
      display_name: "DeepSeek",
      configured: false,
      preferred: false,
      models: [
        { model_id: "deepseek-chat", display_name: "DeepSeek Chat" },
        { model_id: "deepseek-reasoner", display_name: "DeepSeek Reasoner" },
      ],
    },
  };

  const auditLogs = [
    { id: 101, created_at: "2026-12-09T11:40:00Z", actor: "local-analyst", action: "response.request", resource: "resp-111111111111", result: "success", context: { action_type: "block_ip" } },
    { id: 100, created_at: "2026-12-09T11:30:00Z", actor: "local-analyst", action: "investigation.submit", resource: "case-aaaa11112222", result: "success", context: { origin: "stored_alert" } },
    { id: 99, created_at: "2026-12-09T11:00:00Z", actor: "local-analyst", action: "ai.model.probe", resource: "triage", result: "failure", context: { code: "MODEL_PROBE_FAILED" } },
  ];

  return {
    mode: "normal", // "normal" | "empty" | "error"
    delayPaths: {}, // pathPrefix -> ms
    failPaths: new Set(), // pathPrefix -> 500
    storedAlerts,
    cases,
    reports,
    agents,
    soarRequests,
    aiAgents,
    providerState,
    cloudEgressMode: "disabled",
    failModelsOnce: false,
    auditLogs,
    nextCaseSeq: 1,
    nextReqSeq: 4,
  };
}

function readBody(req) {
  return new Promise((resolve) => {
    let raw = "";
    req.on("data", (chunk) => { raw += chunk; });
    req.on("end", () => {
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); } catch { resolve({}); }
    });
  });
}

function sendJson(res, status, payload) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload));
}

function startServer(state) {
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    const pathname = url.pathname;

    if (pathname.startsWith("/api/v1")) {
      const apiPath = pathname.slice("/api/v1".length) || "/";
      for (const [prefix, ms] of Object.entries(state.delayPaths)) {
        if (apiPath.startsWith(prefix)) await new Promise((r) => setTimeout(r, ms));
      }
      if (state.mode === "error" && apiPath !== "/health") {
        return sendJson(res, 500, { success: false, error: { code: "BACKEND_ERROR", message: "Simulated backend failure." } });
      }
      for (const prefix of state.failPaths) {
        if (apiPath.startsWith(prefix)) {
          return sendJson(res, 503, { success: false, error: { code: "SERVICE_UNAVAILABLE", message: `Simulated failure for ${prefix}.` } });
        }
      }

      const method = req.method || "GET";
      const body = method === "POST" || method === "PUT" ? await readBody(req) : {};
      const empty = state.mode === "empty";

      if (apiPath === "/health") {
        if (state.mode === "error") {
          return sendJson(res, 503, { success: false, error: { code: "BACKEND_UNREACHABLE", message: "Simulated outage." } });
        }
        return sendJson(res, 200, {
          success: true,
          data: {
            backend: { status: "running", version: "0.2.0" },
            overall: "healthy",
            services: {
              database: { name: "database", status: "connected", latency_ms: 4, message: "Reachable.", detail: {} },
              wazuh_manager: { name: "wazuh_manager", status: "connected", latency_ms: 12, message: "Reachable.", detail: {} },
              wazuh_indexer: { name: "wazuh_indexer", status: "connected", latency_ms: 15, message: "Reachable.", detail: {} },
              vigil_agents: { name: "vigil_agents", status: "connected", latency_ms: 8, message: "Reachable.", detail: { connector_mode: "wazuh", cloud_egress_mode: state.cloudEgressMode } },
              n8n: { name: "n8n", status: "connected", latency_ms: 6, message: "Reachable.", detail: { dry_run: true } },
            },
          },
        });
      }

      if (apiPath === "/dashboard/stats") {
        const list = empty ? [] : state.storedAlerts;
        const crit = list.filter((a) => (a.level ?? 0) >= 12).length;
        const high = list.filter((a) => (a.level ?? 0) >= 10 && (a.level ?? 0) <= 11).length;
        const med = list.filter((a) => (a.level ?? 0) >= 7 && (a.level ?? 0) <= 9).length;
        const low = list.filter((a) => (a.level ?? 0) < 7).length;
        const caseList = empty ? [] : state.cases;
        return sendJson(res, 200, {
          success: true,
          data: {
            total_alerts: list.length,
            critical_alerts: crit,
            high_alerts: high,
            medium_alerts: med,
            low_alerts: low,
            latest_alert_at: list[0]?.timestamp ?? null,
            top_rules: list.length ? [{ rule_id: "5763", description: "sshd: brute force trying to get access to the system.", count: 9 }] : [],
            alerts_by_agent: list.length
              ? [
                  { agent_id: "001", agent_name: "Bunny", count: list.filter((a) => a.agent_id === "001").length },
                  { agent_id: "002", agent_name: "vigilance-ar-testbed", count: list.filter((a) => a.agent_id === "002").length },
                ]
              : [],
            activity: {
              window_start: list.length ? "2026-12-08T12:00:00Z" : null,
              window_end: list.length ? "2026-12-09T12:00:00Z" : null,
              buckets: list.length
                ? [
                    { hour: "2026-12-09T10:00:00Z", critical: 0, high: 4, medium: 3, low: 2 },
                    { hour: "2026-12-09T11:00:00Z", critical: crit, high: Math.max(0, high - 4), medium: Math.max(0, med - 3), low: Math.max(0, low - 2) },
                  ]
                : [],
            },
            investigations: {
              total: caseList.length,
              active: caseList.filter((c) => c.status === "queued" || c.status === "running").length,
              completed: caseList.filter((c) => c.status === "completed").length,
              failed: caseList.filter((c) => c.status === "failed").length,
              awaiting_review: caseList.filter((c) => c.lifecycle_status === "awaiting_review").length,
            },
          },
        });
      }

      if (apiPath === "/alerts/stored" && method === "GET") {
        let rows = empty ? [] : [...state.storedAlerts];
        const q = (url.searchParams.get("q") || "").toLowerCase();
        const sev = url.searchParams.get("severity") || "";
        const agentId = url.searchParams.get("agent_id") || "";
        const ruleId = url.searchParams.get("rule_id") || "";
        const limit = Number(url.searchParams.get("limit") || 50);
        const offset = Number(url.searchParams.get("offset") || 0);
        if (q) rows = rows.filter((r) => [r.alert_id, r.rule_id, r.rule_description, r.agent_name].some((v) => String(v || "").toLowerCase().includes(q)));
        if (sev === "critical") rows = rows.filter((r) => r.level >= 12);
        else if (sev === "high") rows = rows.filter((r) => r.level >= 10 && r.level <= 11);
        else if (sev === "medium") rows = rows.filter((r) => r.level >= 7 && r.level <= 9);
        else if (sev === "low") rows = rows.filter((r) => r.level <= 6);
        if (agentId) rows = rows.filter((r) => r.agent_id === agentId);
        if (ruleId) rows = rows.filter((r) => r.rule_id === ruleId);
        const sliced = rows.slice(offset, offset + limit);
        return sendJson(res, 200, { success: true, data: sliced, meta: { count: sliced.length, total: rows.length, limit, offset } });
      }

      if (apiPath.startsWith("/alerts/stored/") && method === "GET") {
        const id = decodeURIComponent(apiPath.slice("/alerts/stored/".length));
        const found = state.storedAlerts.find((a) => a.alert_id === id);
        if (!found) return sendJson(res, 404, { success: false, error: { code: "ALERT_NOT_FOUND", message: "No stored alert with that ID." } });
        const related = state.storedAlerts.filter((a) => a.rule_id === found.rule_id && a.alert_id !== found.alert_id).slice(0, 3);
        return sendJson(res, 200, { success: true, data: { ...found, related } });
      }

      if (apiPath.startsWith("/alerts/stored/") && method === "DELETE") {
        const id = decodeURIComponent(apiPath.slice("/alerts/stored/".length));
        const idx = state.storedAlerts.findIndex((a) => a.alert_id === id);
        if (idx === -1) return sendJson(res, 404, { success: false, error: { code: "ALERT_NOT_FOUND", message: "No stored alert with that ID." } });
        state.storedAlerts.splice(idx, 1);
        return sendJson(res, 200, { success: true, data: { deleted: true, alert_id: id } });
      }

      if (apiPath === "/alerts/stored" && method === "DELETE") {
        const deleted = state.storedAlerts.length;
        state.storedAlerts.length = 0;
        return sendJson(res, 200, { success: true, data: { deleted } });
      }

      if (apiPath === "/alerts" && method === "GET") {
        if (empty) return sendJson(res, 200, { success: true, count: 0, data: [] });
        return sendJson(res, 200, {
          success: true,
          count: 1,
          data: [
            {
              id: "live-alert-001",
              index: "wazuh-alerts-4.x-2026.12.09",
              timestamp: "2026-12-09T12:15:00Z",
              rule: { id: "5763", level: 10, description: "sshd: brute force trying to get access to the system.", groups: ["sshd", "authentication_failures"] },
              agent: { id: "002", name: "vigilance-ar-testbed", ip: "172.18.0.5" },
              data: { srcip: "203.0.113.55", dstuser: "root" },
            },
          ],
        });
      }

      if (apiPath === "/alerts/sync" && method === "POST") {
        return sendJson(res, 200, { success: true, retrieved: 5, inserted: 0, skipped: 5 });
      }

      if (apiPath === "/wazuh/agents" && method === "GET") {
        const list = empty ? [] : state.agents;
        return sendJson(res, 200, { success: true, source: "Wazuh", data: { data: { affected_items: list, total_affected_items: list.length } } });
      }

      if (apiPath === "/ai/health") {
        return sendJson(res, 200, { success: true, data: { status: "ready", connector_mode: "wazuh", cloud_egress_mode: state.cloudEgressMode } });
      }

      if (apiPath === "/ai/agents") {
        return sendJson(res, 200, { success: true, data: { agents: state.aiAgents, plugins: [] } });
      }

      if (apiPath === "/ai/providers") {
        return sendJson(res, 200, {
          success: true,
          data: {
            providers: Object.values(state.providerState).map(({ provider_id, display_name, configured, preferred, recommended_models }) => ({
              provider_id,
              display_name,
              configured,
              preferred,
              ...(recommended_models ? { recommended_models } : {}),
            })),
          },
        });
      }

      if (apiPath.startsWith("/ai/providers/") && apiPath.endsWith("/models")) {
        const pid = apiPath.split("/")[3];
        const prov = state.providerState[pid];
        if (!prov) {
          return sendJson(res, 404, { success: false, error: { code: "provider_not_found", message: "Unsupported provider" } });
        }
        if (state.failModelsOnce) {
          state.failModelsOnce = false;
          return sendJson(res, 409, { success: false, error: { code: "MODEL_CATALOG_UNAVAILABLE", message: "provider rate limit reached; retry later" } });
        }
        return sendJson(res, 200, { success: true, data: { provider_id: pid, models: prov.models, stale: false } });
      }

      if (apiPath.startsWith("/ai/providers/") && apiPath.endsWith("/credential")) {
        const pid = apiPath.split("/")[3];
        const prov = state.providerState[pid];
        if (method === "PUT") {
          if (prov) prov.configured = true;
          return sendJson(res, 200, { success: true, data: { provider_id: pid, configured: true, models: prov?.models ?? [] } });
        }
        if (method === "DELETE") {
          if (prov) prov.configured = false;
          return sendJson(res, 200, { success: true, data: { provider_id: pid, configured: false } });
        }
      }

      if (apiPath.startsWith("/ai/agents/") && apiPath.endsWith("/model") && method === "PUT") {
        const aid = apiPath.split("/")[3];
        const agent = state.aiAgents.find((a) => a.agent_id === aid);
        if (agent) {
          agent.provider = body.provider;
          agent.model_id = body.model_id;
        }
        return sendJson(res, 200, { success: true, data: { agent_id: aid, provider: body.provider, model_id: body.model_id } });
      }

      if (apiPath.startsWith("/ai/agents/") && apiPath.endsWith("/model/probe") && method === "POST") {
        return sendJson(res, 200, { success: true, data: { capability: "supported" } });
      }

      if (apiPath === "/ai/investigations" && method === "GET") {
        const list = empty ? [] : state.cases;
        return sendJson(res, 200, { success: true, data: list, meta: { count: list.length, agents_reachable: true } });
      }

      if ((apiPath === "/ai/investigations" || apiPath.startsWith("/ai/investigations/from-alert/")) && method === "POST") {
        const newId = `case-00000000000${state.nextCaseSeq++}`;
        const alertId = apiPath.includes("/from-alert/") ? decodeURIComponent(apiPath.split("/").pop()) : String(body.alert?.alert_id || "manual-001");
        const row = {
          case_id: newId,
          origin: apiPath.includes("/from-alert/") ? "stored_alert" : body.origin || "manual",
          alert_id: alertId,
          alert_summary: body.alert?.description || body.alert?.attack || "Simulated QA investigation",
          alert_level: 10,
          status: "completed",
          security_assessment: "inconclusive",
          lifecycle_status: "awaiting_review",
          assigned_to: null,
          disposition: null,
          resolution_summary: null,
          resolved_at: null,
          closed_at: null,
          review_decision: null,
          review_note: null,
          reviewed_at: null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        state.cases.unshift(row);
        state.reports[newId] = {
          schema_version: "1.0",
          case_id: newId,
          status: "completed",
          security_assessment: "inconclusive",
          executive_summary: `QA offline report for ${alertId}.`,
          timeline: [],
          specialist_results: [
            {
              case_id: newId,
              agent_id: "triage",
              run_id: `run-${newId}`,
              run_status: "completed",
              security_assessment: "inconclusive",
              model_provider: "offline",
              model_id: "deterministic-readonly-v1",
              observed_facts: [],
              hypotheses: [],
              evidence_refs: [],
              evidence_gaps: ["Simulated evidence gap"],
              tool_calls: [],
              recommendations: [],
              limitations: ["Offline QA mode"],
              skills_used: [],
              specialist_results: [],
              started_at: new Date().toISOString(),
              completed_at: new Date().toISOString(),
              analyst_review_required: true,
              response_executed: false,
            },
          ],
          supported_findings: [],
          unresolved_questions: [],
          next_steps: ["Review manually"],
          analyst_review_required: true,
          response_executed: false,
        };
        return sendJson(res, 202, { success: true, data: { case_id: newId, status: "queued", poll_url: `/api/v1/ai/investigations/${newId}`, created: true } });
      }

      if (apiPath.match(/^\/ai\/investigations\/[^/]+$/) && method === "GET") {
        const caseId = apiPath.split("/")[3];
        const row = state.cases.find((c) => c.case_id === caseId);
        if (!row) return sendJson(res, 404, { success: false, error: { code: "CASE_NOT_FOUND", message: "Case not found." } });
        const hasReport = !!state.reports[caseId];
        return sendJson(res, 200, {
          success: true,
          data: {
            case_id: caseId,
            status: row.status,
            created_at: row.created_at,
            updated_at: row.updated_at,
            job: { job_id: `job-${caseId.slice(-6)}`, status: row.status, attempts: 1, error: row.status === "failed" ? "Simulated job failure" : null, created_at: row.created_at, updated_at: row.updated_at },
            agent_runs: state.reports[caseId]?.specialist_results ?? [],
            terminal: true,
            report_ready: hasReport,
          },
          meta: { case: row },
        });
      }

      if (apiPath.match(/^\/ai\/investigations\/[^/]+\/report$/) && method === "GET") {
        const caseId = apiPath.split("/")[3];
        const rep = state.reports[caseId];
        if (!rep) return sendJson(res, 404, { success: false, error: { code: "REPORT_UNAVAILABLE", message: "Report not found." } });
        return sendJson(res, 200, { success: true, data: rep });
      }

      if (apiPath.match(/^\/ai\/investigations\/[^/]+\/lifecycle$/) && method === "PUT") {
        const caseId = apiPath.split("/")[3];
        const row = state.cases.find((c) => c.case_id === caseId);
        if (!row) return sendJson(res, 404, { success: false, error: { code: "CASE_NOT_FOUND", message: "Case not found." } });
        row.lifecycle_status = body.status;
        if (body.assigned_to !== undefined) row.assigned_to = body.assigned_to || null;
        if (body.disposition !== undefined) row.disposition = body.disposition;
        if (body.resolution_summary !== undefined) row.resolution_summary = body.resolution_summary;
        row.updated_at = new Date().toISOString();
        return sendJson(res, 200, { success: true, data: row });
      }

      if (apiPath.match(/^\/ai\/investigations\/[^/]+\/review$/) && method === "POST") {
        const caseId = apiPath.split("/")[3];
        const row = state.cases.find((c) => c.case_id === caseId);
        if (!row) return sendJson(res, 404, { success: false, error: { code: "CASE_NOT_FOUND", message: "Case not found." } });
        row.review_decision = body.decision;
        row.review_note = body.note || null;
        row.reviewed_at = new Date().toISOString();
        return sendJson(res, 200, { success: true, data: row });
      }

      if (apiPath.match(/^\/ai\/investigations\/[^/]+$/) && method === "DELETE") {
        const caseId = apiPath.split("/")[3];
        const idx = state.cases.findIndex((c) => c.case_id === caseId);
        if (idx !== -1) state.cases.splice(idx, 1);
        return sendJson(res, 200, { success: true, data: { deleted: true, case_id: caseId } });
      }

      if (apiPath === "/ai/recommendations") {
        const list = empty
          ? []
          : [
              {
                id: "case-aaaa11112222:0",
                case_id: "case-aaaa11112222",
                alert_summary: "sshd: brute force",
                security_assessment: "suspicious",
                recommendation: "Block 203.0.113.10 on agent 002 after analyst review.",
                review_decision: null,
                response_executed: false,
                case_created_at: "2026-12-09T11:30:00Z",
              },
            ];
        return sendJson(res, 200, { success: true, data: list, meta: { cases: list.length, reports_unavailable: 0 } });
      }

      if (apiPath === "/soar/policy") {
        return sendJson(res, 200, {
          success: true,
          data: {
            live: false,
            allowed_agents: ["002"],
            protected_ips: ["127.0.0.1", "10.0.0.1"],
            protected_users: ["root", "Administrator"],
            actions: ["document_finding", "isolate_endpoint", "release_endpoint", "block_ip", "unblock_ip", "disable_user", "enable_user", "collect_forensics"],
            undo_of: { unblock_ip: "block_ip", release_endpoint: "isolate_endpoint", enable_user: "disable_user" },
          },
        });
      }

      if (apiPath === "/soar/requests" && method === "GET") {
        const list = empty ? [] : state.soarRequests;
        return sendJson(res, 200, { success: true, data: list, meta: { count: list.length, dry_run_default: true, execution_mode: "dry_run" } });
      }

      if (apiPath === "/soar/requests" && method === "POST") {
        if (!body.reason || String(body.reason).trim().length < 10) {
          return sendJson(res, 422, { success: false, error: { code: "VALIDATION_ERROR", message: "Reason must be at least 10 characters." } });
        }
        const reqId = `resp-${String(state.nextReqSeq++).padStart(12, "0")}`;
        const parent = body.parent_request_id ? state.soarRequests.find((r) => r.request_id === body.parent_request_id) : null;
        if (parent) parent.undone_by = reqId;
        const created = {
          request_id: reqId,
          case_id: parent ? parent.case_id : body.case_id,
          action_type: body.action_type,
          target: parent ? parent.target : body.target || body.agent_id || "",
          agent_id: parent ? parent.agent_id : body.agent_id || null,
          parent_request_id: body.parent_request_id || null,
          undone_by: null,
          reason: String(body.reason).trim(),
          status: "pending_approval",
          dry_run: true,
          execution_mode: "dry_run",
          requested_by: "local-analyst",
          decided_by: null,
          decision_note: null,
          decided_at: null,
          dispatched_at: null,
          completed_at: null,
          execution_id: null,
          result: {},
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        state.soarRequests.unshift(created);
        return sendJson(res, 201, { success: true, data: created, meta: { created: true } });
      }

      if (apiPath.match(/^\/soar\/requests\/[^/]+\/decision$/) && method === "POST") {
        const reqId = apiPath.split("/")[3];
        const row = state.soarRequests.find((r) => r.request_id === reqId);
        if (!row) return sendJson(res, 404, { success: false, error: { code: "RESPONSE_NOT_FOUND", message: "Not found." } });
        row.status = body.decision === "approve" ? "dry_run_completed" : "rejected";
        row.decided_by = "local-analyst";
        row.decided_at = new Date().toISOString();
        if (body.decision === "approve") row.result = { dry_run: true };
        return sendJson(res, 200, { success: true, data: row });
      }

      if (apiPath.match(/^\/soar\/requests\/[^/]+\/dispatch$/) && method === "POST") {
        const reqId = apiPath.split("/")[3];
        const row = state.soarRequests.find((r) => r.request_id === reqId);
        if (!row) return sendJson(res, 404, { success: false, error: { code: "RESPONSE_NOT_FOUND", message: "Not found." } });
        row.status = "dry_run_completed";
        row.result = { dry_run: true, retried: true };
        return sendJson(res, 200, { success: true, data: row });
      }

      if (apiPath.match(/^\/soar\/requests\/[^/]+$/) && method === "DELETE") {
        const reqId = apiPath.split("/")[3];
        const idx = state.soarRequests.findIndex((r) => r.request_id === reqId);
        if (idx !== -1) state.soarRequests.splice(idx, 1);
        return sendJson(res, 200, { success: true, data: { deleted: true, request_id: reqId } });
      }

      if (apiPath === "/audit-logs") {
        let rows = empty ? [] : [...state.auditLogs];
        const action = url.searchParams.get("action") || "";
        const result = url.searchParams.get("result") || "";
        if (action) rows = rows.filter((r) => r.action === action);
        if (result) rows = rows.filter((r) => r.result === result);
        return sendJson(res, 200, {
          success: true,
          data: rows,
          meta: { count: rows.length, total: rows.length, actions: empty ? [] : ["ai.model.probe", "investigation.submit", "response.request"] },
        });
      }

      if (apiPath === "/settings/integrations") {
        return sendJson(res, 200, {
          success: true,
          data: {
            wazuh_manager: { url: "https://wazuh.local:55000", verify_tls: false, username_configured: true, password_configured: true },
            wazuh_indexer: { url: "https://wazuh.local:9200", verify_tls: false, username_configured: true, password_configured: true },
            vigil_agents: { url: "http://agents-api:8100", token_configured: true },
            database: { url: "postgresql://postgres:5432/vigilance" },
            soar: { n8n_configured: true, dry_run: true, note: "n8n is connected through an approval-gated response workflow in dry-run mode." },
            auth: { enabled: false, note: "No authentication yet. Run on localhost only." },
            version: "0.2.0",
          },
        });
      }

      return sendJson(res, 404, { success: false, error: { code: "NOT_FOUND", message: `Unknown mock endpoint ${apiPath}` } });
    }

    // Serve static frontend/dist with SPA fallback.
    let filePath = path.join(DIST_DIR, pathname === "/" ? "index.html" : pathname);
    if (!filePath.startsWith(DIST_DIR) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(DIST_DIR, "index.html");
    }
    const ext = path.extname(filePath);
    res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
    fs.createReadStream(filePath).pipe(res);
  });

  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 1;
    this.pending = new Map();
    this.events = new Map();
  }
  async connect() {
    await new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve, { once: true });
      this.ws.addEventListener("error", reject, { once: true });
    });
    this.ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      } else if (msg.method) {
        const list = this.events.get(msg.method);
        if (list) for (const fn of list) fn(msg.params);
      }
    });
  }
  on(method, fn) {
    if (!this.events.has(method)) this.events.set(method, []);
    this.events.get(method).push(fn);
  }
  send(method, params = {}) {
    const id = this.id++;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  async eval(expression) {
    const res = await this.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text || "Evaluate exception");
    }
    return res.result?.value;
  }
  async close() {
    this.ws.close();
  }
}

async function launchChrome() {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "vigilance-qa-cdp-"));
  const proc = spawn(
    CHROME_PATH,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-first-run",
      "--no-default-browser-check",
      "--remote-debugging-port=0",
      `--user-data-dir=${userDataDir}`,
      "about:blank",
    ],
    { stdio: ["ignore", "pipe", "pipe"] },
  );

  const wsBrowserUrl = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Timed out waiting for Chrome DevTools WS")), 10_000);
    let stderr = "";
    proc.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
      const m = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) {
        clearTimeout(timer);
        resolve(m[1]);
      }
    });
    proc.on("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`Chrome exited early (${code}): ${stderr}`));
    });
  });

  const port = new URL(wsBrowserUrl).port;
  const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json());
  const pageTarget = targets.find((t) => t.type === "page") || targets[0];
  const cdp = new CdpClient(pageTarget.webSocketDebuggerUrl);
  await cdp.connect();
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  await cdp.send("Network.enable");

  const consoleErrors = [];
  const pageErrors = [];
  const failedRequests = [];
  const nonGetMethods = [];

  cdp.on("Runtime.consoleAPICalled", (p) => {
    if (p.type === "error") consoleErrors.push(p.args.map((a) => a.value ?? a.description ?? "").join(" "));
  });
  cdp.on("Runtime.exceptionThrown", (p) => {
    pageErrors.push(p.exceptionDetails.exception?.description || p.exceptionDetails.text);
  });
  cdp.on("Network.requestWillBeSent", (p) => {
    if (p.request?.method && p.request.method !== "GET") {
      nonGetMethods.push(`${p.request.method} ${new URL(p.request.url).pathname}`);
    }
  });
  cdp.on("Network.responseReceived", (p) => {
    if (p.response.status >= 500) {
      failedRequests.push(`${p.response.status} ${new URL(p.response.url).pathname}`);
    }
  });

  const cleanup = async () => {
    await cdp.close().catch(() => {});
    proc.kill();
    await new Promise((r) => setTimeout(r, 300));
    fs.rmSync(userDataDir, { recursive: true, force: true });
  };

  return { cdp, consoleErrors, pageErrors, failedRequests, nonGetMethods, cleanup };
}

async function setViewport(cdp, width, height) {
  await cdp.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 768 });
}

async function waitFor(cdp, fnExpr, timeoutMs = 6000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ok = await cdp.eval(`Boolean(${fnExpr})`);
    if (ok) return;
    await new Promise((r) => setTimeout(r, 60));
  }
  const snapshot = await cdp.eval(`document.body.innerText.slice(0, 400)`);
  throw new Error(`Timed out waiting for: ${fnExpr}\nPage text: ${snapshot}`);
}

async function goto(cdp, url) {
  await cdp.send("Page.navigate", { url });
  await waitFor(cdp, `document.readyState === "complete" && document.querySelector("main")`);
  await new Promise((r) => setTimeout(r, 150));
}

async function clickByText(cdp, selector, textMatch) {
  const clicked = await cdp.eval(`(() => {
    const els = [...document.querySelectorAll(${JSON.stringify(selector)})];
    const el = els.find((x) => x.textContent && x.textContent.includes(${JSON.stringify(textMatch)}) && !x.disabled);
    if (!el) return false;
    el.click();
    return true;
  })()`);
  assert.equal(clicked, true, `Expected clickable ${selector} matching "${textMatch}"`);
}

async function typeCharByChar(cdp, selector, text) {
  await cdp.eval(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    el.focus();
    if (typeof el.setSelectionRange === "function") el.setSelectionRange(el.value.length, el.value.length);
  })()`);
  for (const ch of text) {
    await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", text: ch, key: ch });
    await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: ch });
  }
}

async function runMockSuite(cdp, baseUrl, state, trackers) {
  const results = [];
  const record = async (name, fn) => {
    trackers.consoleErrors.length = 0;
    trackers.pageErrors.length = 0;
    try {
      await fn();
      assert.equal(trackers.consoleErrors.length, 0, `Console errors in ${name}: ${trackers.consoleErrors.join("; ")}`);
      assert.equal(trackers.pageErrors.length, 0, `Page errors in ${name}: ${trackers.pageErrors.join("; ")}`);
      results.push({ name, status: "PASS" });
      console.log(`PASS  ${name}`);
    } catch (err) {
      results.push({ name, status: "FAIL", error: err.message });
      console.error(`FAIL  ${name}: ${err.message}`);
    } finally {
      state.mode = "normal";
      state.failPaths.clear();
      state.delayPaths = {};
    }
  };

  await setViewport(cdp, 1440, 900);

  await record("1. Layout, all 9 routes + 404 + responsive (1440 & 390)", async () => {
    const routes = ["/dashboard", "/alerts", "/incidents", "/incidents/case-aaaa11112222", "/ai-analyst", "/soar", "/endpoints", "/audit-logs", "/settings"];
    for (const r of routes) {
      await goto(cdp, `${baseUrl}${r}`);
      const overflow = await cdp.eval(`document.documentElement.scrollWidth > window.innerWidth`);
      assert.equal(overflow, false, `Horizontal overflow at 1440px on ${r}`);
    }
    await goto(cdp, `${baseUrl}/does-not-exist`);
    await waitFor(cdp, `document.body.innerText.includes("Page not found")`);

    await setViewport(cdp, 390, 844);
    for (const r of ["/dashboard", "/alerts", "/incidents/case-aaaa11112222", "/soar"]) {
      await goto(cdp, `${baseUrl}${r}`);
      const overflow = await cdp.eval(`document.documentElement.scrollWidth > window.innerWidth`);
      assert.equal(overflow, false, `Horizontal overflow at 390px on ${r}`);
    }
    await setViewport(cdp, 1440, 900);

    // Health popover & global search
    await goto(cdp, `${baseUrl}/dashboard`);
    await cdp.eval(`document.querySelector('button[aria-haspopup="dialog"]').click()`);
    await waitFor(cdp, `document.querySelector('[role="dialog"][aria-label="Integration health"]')`);
    await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await waitFor(cdp, `!document.querySelector('[role="dialog"][aria-label="Integration health"]')`);

    // Global search: case ID navigates to IncidentDetail, keyword navigates to Alerts?q=
    await cdp.eval(`(() => {
      const inp = document.querySelector('input[aria-label="Global search"]');
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
      setter.call(inp, "case-aaaa11112222");
      inp.dispatchEvent(new Event("input", { bubbles: true }));
      inp.form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    })()`);
    await waitFor(cdp, `location.pathname === "/incidents/case-aaaa11112222"`);
    await cdp.eval(`(() => {
      const inp = document.querySelector('input[aria-label="Global search"]');
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
      setter.call(inp, "checksum");
      inp.dispatchEvent(new Event("input", { bubbles: true }));
      inp.form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    })()`);
    await waitFor(cdp, `location.pathname === "/alerts" && location.search.includes("q=checksum")`);
  });

  await record("2. Overview: KPIs, chart/table toggle, briefing loading/error, keyboard row nav", async () => {
    // Loading state: delayed /ai/investigations should NOT flash "No completed investigation yet"
    state.delayPaths["/ai/investigations"] = 600;
    await goto(cdp, `${baseUrl}/dashboard`);
    const flashedEmpty = await cdp.eval(`document.body.innerText.includes("No completed investigation yet")`);
    assert.equal(flashedEmpty, false, "AiBriefing flashed 'No completed investigation yet' while investigations were loading");
    delete state.delayPaths["/ai/investigations"];
    await waitFor(cdp, `document.body.innerText.includes("Multiple failed SSH login attempts")`);

    // Toggle ActivityChart table/chart
    await clickByText(cdp, "button", "Show table");
    await waitFor(cdp, `document.body.innerText.includes("Hour (local)")`);
    await clickByText(cdp, "button", "Show chart");
    await waitFor(cdp, `document.querySelector('svg[aria-label*="Stored alerts per hour"]')`);

    // Keyboard Enter on Recent alerts row
    const hasTabIndex = await cdp.eval(`(() => {
      const row = [...document.querySelectorAll("tbody tr")].find((r) => r.textContent.includes("sshd: brute force"));
      if (!row || row.getAttribute("tabindex") !== "0") return false;
      row.focus();
      row.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      return true;
    })()`);
    assert.equal(hasTabIndex, true, "Recent alerts row in Overview is not keyboard-focusable (missing tabIndex=0)");
    await waitFor(cdp, `location.pathname === "/alerts" && location.search.includes("alert=")`);

    // Error state on /ai/investigations should show error in AiBriefing, not "No completed investigation yet"
    state.failPaths.add("/ai/investigations");
    await goto(cdp, `${baseUrl}/dashboard`);
    await waitFor(cdp, `document.body.innerText.includes("Service disconnected") || document.body.innerText.includes("Something went wrong")`);
    const falseEmptyOnErr = await cdp.eval(`document.body.innerText.includes("No completed investigation yet")`);
    assert.equal(falseEmptyOnErr, false, "AiBriefing showed 'No completed investigation yet' when /ai/investigations failed");
    state.failPaths.delete("/ai/investigations");
  });

  await record("3. Alerts: filters, URL param sync, 0-alert agent option, pagination, drawer, delete", async () => {
    await goto(cdp, `${baseUrl}/alerts?severity=critical`);
    await waitFor(cdp, `document.querySelectorAll("tbody tr").length === 1`);
    // Navigate via sidebar link to /alerts (clears URL query) -> severity must reset
    await cdp.eval(`document.querySelector('nav[aria-label="Main"] a[href="/alerts"]').click()`);
    await waitFor(cdp, `location.search === ""`);
    await waitFor(cdp, `document.querySelectorAll("tbody tr").length === 25`);

    // Navigate with ?q=sshd, edit Search input, open row -> Search input must NOT revert to "sshd"
    await goto(cdp, `${baseUrl}/alerts?q=sshd`);
    await waitFor(cdp, `document.body.innerText.includes("Repeated Authentication Failures")`);
    await cdp.eval(`(() => {
      const inp = document.querySelector('input[placeholder*="Description"]');
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
      setter.call(inp, "checksum");
      inp.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
    await new Promise((r) => setTimeout(r, 400));
    await waitFor(cdp, `document.body.innerText.includes("File Modified")`);
    await cdp.eval(`document.querySelector("tbody tr").click()`);
    await waitFor(cdp, `document.querySelector('[role="dialog"]')`);
    const searchVal = await cdp.eval(`document.querySelector('input[placeholder*="Description"]').value`);
    assert.equal(searchVal, "checksum", "Opening alert drawer overwrote edited Search input back to stale URL ?q");
    await cdp.eval(`document.querySelector('button[aria-label="Close panel"]').click()`);

    // Endpoint dropdown when ?agent_id=003 has 0 stored alerts
    await goto(cdp, `${baseUrl}/alerts?agent_id=003`);
    await waitFor(cdp, `document.body.innerText.includes("No alerts match these filters")`);
    const selectedEndpointText = await cdp.eval(`(() => {
      const sel = [...document.querySelectorAll("select")].find((s) => s.previousElementSibling?.textContent === "Endpoint");
      return sel ? sel.options[sel.selectedIndex]?.text || "" : "";
    })()`);
    assert.ok(selectedEndpointText.includes("003"), `Endpoint dropdown did not reflect agent_id=003 (got "${selectedEndpointText}")`);

    // Pagination page 2 -> delete 26th alert -> recovers back to page 1 (25 items)
    await goto(cdp, `${baseUrl}/alerts`);
    await waitFor(cdp, `document.body.innerText.includes("1–25 of 26")`);
    await cdp.eval(`document.querySelector('button[aria-label="Next page"]').click()`);
    await waitFor(cdp, `document.body.innerText.includes("26–26 of 26") && document.querySelectorAll("tbody tr").length === 1`);
    await cdp.eval(`document.querySelector("tbody tr").click()`);
    await waitFor(cdp, `(() => { const b = [...document.querySelectorAll('[role="dialog"] button')].find((x) => x.textContent.includes("Delete stored alert")); return b && !b.disabled; })()`);
    await clickByText(cdp, '[role="dialog"] button', "Delete stored alert");
    await waitFor(cdp, `document.querySelector('[role="alertdialog"]')`);
    await clickByText(cdp, '[role="alertdialog"] button', "Delete");
    await waitFor(cdp, `!document.querySelector('[role="alertdialog"]') && document.querySelectorAll("tbody tr").length === 25`);

    // Category filter, Sync from Wazuh, Clear
    await clickByText(cdp, '[role="group"][aria-label="Alert category filter"] button', "Authentication");
    await waitFor(cdp, `document.querySelectorAll("tbody tr").length < 25`);
    await clickByText(cdp, "button", "Clear");
    await waitFor(cdp, `document.querySelectorAll("tbody tr").length === 25`);
    await clickByText(cdp, "button", "Sync from Wazuh");
    await waitFor(cdp, `document.body.innerText.includes("Alerts synced from Wazuh")`);

    // Live tab & drawer
    await clickByText(cdp, '[role="tab"]', "Live (Wazuh Indexer");
    await waitFor(cdp, `document.body.innerText.includes("203.0.113.55")`);
    await cdp.eval(`document.querySelector("tbody tr").click()`);
    await waitFor(cdp, `document.querySelector('[role="dialog"]') && document.querySelector('[role="dialog"]').textContent.includes("Live · Wazuh Indexer")`);
    await cdp.eval(`document.querySelector('button[aria-label="Close panel"]').click()`);
  });

  await record("4. Incidents & IncidentDetail: invalid ID, resolved edit, cross-case specTab, error state", async () => {
    await goto(cdp, `${baseUrl}/incidents`);
    await waitFor(cdp, `document.body.innerText.includes("case-aaaa11112222")`);
    await clickByText(cdp, '[role="tab"]', "Awaiting review");
    await waitFor(cdp, `document.body.innerText.includes("case-aaaa11112222") && !document.body.innerText.includes("case-bbbb33334444")`);

    // Invalid case ID
    await goto(cdp, `${baseUrl}/incidents/not-a-case`);
    await waitFor(cdp, `document.body.innerText.includes("Invalid case ID")`);

    // Resolved case: changing disposition/summary must enable Save button
    await goto(cdp, `${baseUrl}/incidents/case-bbbb33334444`);
    await waitFor(cdp, `document.body.innerText.includes("Save case status")`);
    await cdp.eval(`(() => {
      const sel = [...document.querySelectorAll("select")].find((s) => s.previousElementSibling?.textContent === "Disposition");
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set;
      setter.call(sel, "true_positive");
      sel.dispatchEvent(new Event("change", { bubbles: true }));
    })()`);
    const saveDisabled = await cdp.eval(`([...document.querySelectorAll("button")].find((b) => b.textContent.includes("Save case status"))).disabled`);
    assert.equal(saveDisabled, false, "Save case status remained disabled after changing Disposition on a resolved case");
    await clickByText(cdp, "button", "Save case status");
    await waitFor(cdp, `document.body.innerText.includes("Case updated")`);

    // Navigate Case A (select Malware tab, test review & evidence chip) -> Case B (only Triage exists) -> Triage result must render
    await goto(cdp, `${baseUrl}/incidents/case-aaaa11112222`);
    await waitFor(cdp, `document.body.innerText.includes("Technical Details: Specialist Results")`);
    await clickByText(cdp, "button", "Accept findings");
    await waitFor(cdp, `document.body.innerText.includes("Review recorded")`);
    await clickByText(cdp, 'a[href="#ev-0001"]', "ev-0001");
    await waitFor(cdp, `([...document.querySelectorAll("summary")].find((s) => s.textContent.includes("Evidence & Timeline")))?.parentElement.open === true`);
    await clickByText(cdp, "summary", "Technical Details: Specialist Results");
    await clickByText(cdp, '[role="tab"]', "Malware");
    await waitFor(cdp, `document.body.innerText.includes("No file hash supplied")`);

    // Client-side navigate to Case B via Incidents breadcrumb link
    await cdp.eval(`(() => {
      history.pushState({}, "", "/incidents/case-bbbb33334444");
      window.dispatchEvent(new PopStateEvent("popstate"));
    })()`);
    await waitFor(cdp, `document.body.innerText.includes("File integrity checksum changed")`);
    const specSummary = await cdp.eval(`([...document.querySelectorAll("summary")].find((s) => s.textContent.includes("Specialist Results")))?.parentElement.open`);
    if (!specSummary) await clickByText(cdp, "summary", "Technical Details: Specialist Results");
    await waitFor(cdp, `document.body.innerText.includes("File checksum modified for /etc/hosts")`);

    // Error state on missing case should NOT show "Investigation in progress"
    await goto(cdp, `${baseUrl}/incidents/case-000000000000`);
    await waitFor(cdp, `document.body.innerText.includes("Case not found")`);
    const showsInProgress = await cdp.eval(`document.body.innerText.includes("Investigation in progress")`);
    assert.equal(showsInProgress, false, "404 case showed misleading 'Investigation in progress' spinner");
  });

  await record("5. AI Analyst: stored, invalid/valid JSON, sample submission, health error", async () => {
    await goto(cdp, `${baseUrl}/ai-analyst`);
    await waitFor(cdp, `document.querySelectorAll('[role="option"]').length > 0`);

    // Paste JSON invalid input check
    await clickByText(cdp, '[role="tab"]', "Paste alert JSON");
    await cdp.eval(`(() => {
      const ta = document.querySelector("textarea");
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
      setter.call(ta, "{bad");
      ta.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
    await waitFor(cdp, `document.body.innerText.includes("Not valid JSON.")`);
    const runDisabled = await cdp.eval(`([...document.querySelectorAll("button")].find((b) => b.textContent.includes("Run investigation"))).disabled`);
    assert.equal(runDisabled, true, "Run investigation must be disabled for invalid JSON");

    // Sample alert submit
    await clickByText(cdp, '[role="tab"]', "Sample alert");
    await clickByText(cdp, "button", "Run investigation");
    await waitFor(cdp, `document.body.innerText.includes("QA offline report")`);
  });

  await record("6. SOAR: validation, undo textarea continuous typing, approve/reject/retry, error states", async () => {
    await goto(cdp, `${baseUrl}/soar`);
    await waitFor(cdp, `document.body.innerText.includes("resp-222222222222") || document.body.innerText.includes("198.51.100.77")`);

    // Open Undo dialog and type character by character into textarea without losing focus!
    await clickByText(cdp, "button", "Unblock IP");
    await waitFor(cdp, `document.querySelector('[role="alertdialog"] textarea')`);
    await typeCharByChar(cdp, '[role="alertdialog"] textarea', "qa-ok");
    const { value, stillFocused } = await cdp.eval(`(() => {
      const ta = document.querySelector('[role="alertdialog"] textarea');
      return { value: ta.value, stillFocused: document.activeElement === ta };
    })()`);
    assert.equal(stillFocused, true, "Undo reason textarea lost focus during typing!");
    assert.ok(value.endsWith("qa-ok"), `Expected typed suffix 'qa-ok', got '${value}'`);

    // Test invalid (<10 chars) disables Request undo and shows alert
    await cdp.eval(`(() => {
      const ta = document.querySelector('[role="alertdialog"] textarea');
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
      setter.call(ta, "short");
      ta.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
    await waitFor(cdp, `document.querySelector('[role="alertdialog"] [role="alert"]')`);
    const undoBtnDisabled = await cdp.eval(`([...document.querySelectorAll('[role="alertdialog"] button')].find((b) => b.textContent.includes("Request undo"))).disabled`);
    assert.equal(undoBtnDisabled, true);
    await clickByText(cdp, '[role="alertdialog"] button', "Cancel");

    // Approve pending request + Retry approved request + Create approval request via Use in form
    await clickByText(cdp, "button", "Approve (dry run)");
    await waitFor(cdp, `document.body.innerText.includes("Approved and dry-run completed")`);
    await clickByText(cdp, "button", "Retry dispatch");
    await waitFor(cdp, `document.body.innerText.includes("Request dispatched")`);
    await clickByText(cdp, "button", "Use in form");
    await waitFor(cdp, `document.body.innerText.includes("Form pre-filled")`);
    await cdp.eval(`(() => {
      const lbl = [...document.querySelectorAll("label")].find((l) => l.textContent.includes("Case or note reference"));
      const inp = lbl && document.getElementById(lbl.getAttribute("for"));
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
      setter.call(inp, "case-aaaa11112222-note");
      inp.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
    await waitFor(cdp, `(() => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent.includes("Request approval")); return b && !b.disabled; })()`);
    await clickByText(cdp, "button", "Request approval");
    await waitFor(cdp, `document.body.innerText.includes("Approval requested")`);

    // Error state: /soar/requests failure must show ErrorState in Execution history too!
    state.failPaths.add("/soar/requests");
    state.failPaths.add("/wazuh/agents");
    await goto(cdp, `${baseUrl}/soar`);
    await waitFor(cdp, `document.querySelectorAll('[role="alert"]').length >= 2`);
    const falseNoDecisions = await cdp.eval(`document.body.innerText.includes("No decisions yet")`);
    assert.equal(falseNoDecisions, false, "Execution history showed 'No decisions yet' when /soar/requests failed");
    state.failPaths.delete("/soar/requests");
    state.failPaths.delete("/wazuh/agents");
  });

  await record("7. Endpoints, Audit Logs & Settings workflows", async () => {
    // Endpoints drawer missing IP fallback
    await goto(cdp, `${baseUrl}/endpoints`);
    await waitFor(cdp, `document.body.innerText.includes("lab-offline-node")`);
    await cdp.eval(`([...document.querySelectorAll("tbody tr")].find((r) => r.textContent.includes("lab-offline-node"))).click()`);
    await waitFor(cdp, `document.querySelector('[role="dialog"]')`);
    const ipLine = await cdp.eval(`(() => {
      const dt = [...document.querySelectorAll('[role="dialog"] dt')].find((d) => d.textContent === "IP");
      return dt?.nextElementSibling?.textContent?.trim();
    })()`);
    assert.equal(ipLine, "—", `Expected '—' for missing endpoint IP in drawer, got '${ipLine}'`);
    await cdp.eval(`document.querySelector('button[aria-label="Close panel"]').click()`);

    // Audit logs filter & context toggle & filtered empty state
    await goto(cdp, `${baseUrl}/audit-logs`);
    await waitFor(cdp, `document.body.innerText.includes("response.request")`);
    await clickByText(cdp, "tbody button", "Show");
    await waitFor(cdp, `document.querySelector("tbody pre")`);
    await cdp.eval(`(() => {
      const act = [...document.querySelectorAll("select")].find((s) => s.previousElementSibling?.textContent === "Action");
      const res = [...document.querySelectorAll("select")].find((s) => s.previousElementSibling?.textContent === "Result");
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set;
      setter.call(act, "response.request");
      act.dispatchEvent(new Event("change", { bubbles: true }));
      setter.call(res, "failure");
      res.dispatchEvent(new Event("change", { bubbles: true }));
    })()`);
    await waitFor(cdp, `document.body.innerText.includes("match these filters") || document.body.innerText.includes("Clear")`);

    // Settings tabs & model card workflow (NVIDIA preferred + DeepSeek only, key replace preserves model & clears catalog error, egress disabled policy vs synthetic_only probe)
    await goto(cdp, `${baseUrl}/settings`);
    await waitFor(cdp, `document.body.innerText.includes("Wazuh Manager")`);
    await clickByText(cdp, '[role="tab"]', "AI models");
    await waitFor(cdp, `document.body.innerText.includes("Cloud inference disabled by server privacy policy")`);
    await waitFor(cdp, `document.querySelector("select")`);
    const providerOptions = await cdp.eval(`(() => [...document.querySelector("select").options].map((o) => ({ value: o.value, text: o.textContent })))()`);
    assert.deepEqual(providerOptions.map((o) => o.value), ["nvidia", "deepseek"]);
    assert.ok(providerOptions[0].text.includes("preferred"));
    await waitFor(cdp, `document.querySelector('input[type="password"]')`);
    await cdp.eval(`(() => {
      const inp = document.querySelector('input[type="password"]');
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
      setter.call(inp, "nvapi-fake-test-credential-12345");
      inp.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
    await clickByText(cdp, "button", "Connect & load");
    await waitFor(cdp, `document.body.innerText.includes("Provider connected")`);
    await clickByText(cdp, "button", "4. Save assignment");
    await waitFor(cdp, `document.body.innerText.includes("model updated")`);
    // Verify Test saved model is disabled while cloud_egress_mode === "disabled".
    const probeDisabledWhenBlocked = await cdp.eval(`(() => {
      const btn = [...document.querySelectorAll("button")].find((b) => b.textContent.includes("Test saved model"));
      return !!btn?.disabled;
    })()`);
    assert.equal(probeDisabledWhenBlocked, true, "Test saved model must be disabled when cloud egress is disabled");
    // Simulate a failed model catalog fetch, then recover via Replace key without clobbering the saved model.
    state.failModelsOnce = true;
    await clickByText(cdp, "button", "Refresh models");
    await waitFor(cdp, `document.body.innerText.includes("Model catalog unavailable")`);
    await waitFor(cdp, `document.body.innerText.includes("provider rate limit reached; retry later")`);
    await cdp.eval(`(() => {
      const inp = document.querySelector('input[type="password"]');
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
      setter.call(inp, "nvapi-fake-replacement-key-67890");
      inp.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
    await clickByText(cdp, "button", "Replace key");
    await waitFor(cdp, `document.body.innerText.includes("Provider key replaced")`);
    await waitFor(cdp, `!document.body.innerText.includes("Model catalog unavailable")`);
    const savedBadgeIntact = await cdp.eval(`document.querySelectorAll("select")[1]?.value === "nvidia/nemotron-3-ultra-550b-a55b"`);
    assert.equal(savedBadgeIntact, true, "Replacing API key must preserve currently saved model selection");
    // Authorize synthetic_only egress and confirm Test saved model becomes enabled & succeeds.
    state.cloudEgressMode = "synthetic_only";
    await clickByText(cdp, "button", "Recheck connections");
    await waitFor(cdp, `!document.body.innerText.includes("Cloud inference disabled by server privacy policy")`);
    await waitFor(cdp, `(() => {
      const btn = [...document.querySelectorAll("button")].find((b) => b.textContent.includes("Test saved model"));
      return !!btn && !btn.disabled;
    })()`);
    await clickByText(cdp, "button", "Test saved model");
    await waitFor(cdp, `document.body.innerText.includes("Capability check finished")`);
    state.cloudEgressMode = "disabled";
    // Connect DeepSeek independently on the second card (triage) without resetting orchestrator
    await cdp.eval(`(() => {
      const selects = [...document.querySelectorAll("select")].filter((s) => [...s.options].some((o) => o.value === "deepseek"));
      const sel = selects[1];
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set;
      setter.call(sel, "deepseek");
      sel.dispatchEvent(new Event("change", { bubbles: true }));
    })()`);
    await cdp.eval(`(() => {
      const inputs = [...document.querySelectorAll('input[type="password"]')];
      const inp = inputs[1];
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
      setter.call(inp, "sk-fake-deepseek-credential-12345");
      inp.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
    await cdp.eval(`(() => {
      const btns = [...document.querySelectorAll("button")].filter((b) => b.textContent.includes("Connect & load"));
      btns[btns.length - 1].click();
    })()`);
    await waitFor(cdp, `document.body.innerText.includes("Provider connected")`);
    await clickByText(cdp, "button", "Remove UI key");
    await waitFor(cdp, `document.body.innerText.includes("UI credential removed")`);
    await clickByText(cdp, '[role="tab"]', "Security");
    await waitFor(cdp, `document.body.innerText.includes("Enforced safeguards")`);
    await clickByText(cdp, '[role="tab"]', "About");
    await waitFor(cdp, `document.body.innerText.includes("About Vigilance")`);
  });

  await record("8. Global Empty & Backend Error States across pages", async () => {
    state.mode = "empty";
    for (const r of ["/dashboard", "/alerts", "/incidents", "/soar", "/endpoints", "/audit-logs"]) {
      await goto(cdp, `${baseUrl}${r}`);
      await waitFor(cdp, `document.querySelector("main")`);
    }
    state.mode = "error";
    for (const r of ["/dashboard", "/alerts", "/incidents", "/ai-analyst", "/soar", "/endpoints", "/audit-logs", "/settings"]) {
      await goto(cdp, `${baseUrl}${r}`);
      await waitFor(cdp, `document.querySelector('[role="alert"]')`);
    }
    state.mode = "normal";
  });

  return results;
}

async function runLiveReadOnlyChecks(cdp, liveUrl, trackers) {
  const results = [];
  const routes = ["/dashboard", "/alerts", "/incidents", "/ai-analyst", "/soar", "/endpoints", "/audit-logs", "/settings"];
  trackers.nonGetMethods.length = 0;

  let firstCasePath = "";
  for (const r of routes) {
    trackers.consoleErrors.length = 0;
    trackers.pageErrors.length = 0;
    trackers.failedRequests.length = 0;
    await goto(cdp, `${liveUrl}${r}`);
    await new Promise((res) => setTimeout(res, 900));
    if (r === "/incidents" && !firstCasePath) {
      firstCasePath = await cdp.eval(`(() => {
        const link = document.querySelector('a[href^="/incidents/case-"]');
        if (link) return link.getAttribute("href") || "";
        const m = document.body.innerText.match(/case-[0-9a-f]{12}/);
        return m ? "/incidents/" + m[0] : "";
      })()`) || "";
    }
    const ok = trackers.consoleErrors.length === 0 && trackers.pageErrors.length === 0 && trackers.failedRequests.length === 0 && trackers.nonGetMethods.length === 0;
    results.push({
      name: `LIVE GET ${r}`,
      status: ok ? "PASS" : "FAIL",
      error: ok ? undefined : `console=${trackers.consoleErrors.length} page=${trackers.pageErrors.length} 5xx=${trackers.failedRequests.join(",")} nonGET=${trackers.nonGetMethods.join(",")}`,
    });
  }

  if (firstCasePath) {
    trackers.consoleErrors.length = 0;
    trackers.pageErrors.length = 0;
    trackers.failedRequests.length = 0;
    await goto(cdp, `${liveUrl}${firstCasePath}`);
    await new Promise((res) => setTimeout(res, 900));
    const ok = trackers.consoleErrors.length === 0 && trackers.pageErrors.length === 0 && trackers.failedRequests.length === 0 && trackers.nonGetMethods.length === 0;
    results.push({
      name: "LIVE GET /incidents/:caseId",
      status: ok ? "PASS" : "FAIL",
      error: ok ? undefined : `console=${trackers.consoleErrors.length} page=${trackers.pageErrors.length} 5xx=${trackers.failedRequests.join(",")}`,
    });
  }

  assert.equal(trackers.nonGetMethods.length, 0, `Safety breach: non-GET request sent in live mode: ${trackers.nonGetMethods.join(", ")}`);
  for (const r of results) {
    console.log(`${r.status.padEnd(5)} ${r.name}${r.error ? `: ${r.error}` : ""}`);
  }
  return results;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  assert.ok(fs.existsSync(DIST_DIR), `Built frontend not found at ${DIST_DIR}. Run npm --prefix frontend run build first.`);
  assert.ok(fs.existsSync(CHROME_PATH), `Chrome not found at ${CHROME_PATH}`);

  const state = makeMockState();
  const { server, baseUrl } = await startServer(state);
  const { cdp, consoleErrors, pageErrors, failedRequests, nonGetMethods, cleanup } = await launchChrome();
  const trackers = { consoleErrors, pageErrors, failedRequests, nonGetMethods };

  try {
    let allResults = [];
    if (!opts.skipMock) {
      allResults = allResults.concat(await runMockSuite(cdp, baseUrl, state, trackers));
    }
    if (opts.liveUrl) {
      allResults = allResults.concat(await runLiveReadOnlyChecks(cdp, opts.liveUrl.replace(/\/$/, ""), trackers));
    }
    const failed = allResults.filter((r) => r.status === "FAIL");
    console.log(`\nSummary: ${allResults.length - failed.length} passed, ${failed.length} failed.`);
    if (failed.length) process.exitCode = 1;
  } finally {
    await cleanup();
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
