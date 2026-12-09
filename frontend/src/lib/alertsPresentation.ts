import type { LiveAlert, StoredAlert } from "./types";

export type AlertCategory = "all" | "authentication" | "file_activity" | "other";

export type ResolvedAlertCategory = Exclude<AlertCategory, "all">;

export interface AlertPresentation {
  category: ResolvedAlertCategory;
  categoryLabel: string;
  title: string;
  summary: string;
  mapped: boolean;
  originalDescription: string;
  ruleId: string;
  groups: string[];
  endpoint: string;
  sourceIp: string;
  username: string;
}

export const ALERT_CATEGORIES: { value: AlertCategory; label: string }[] = [
  { value: "all", label: "All Alerts" },
  { value: "authentication", label: "Authentication" },
  { value: "file_activity", label: "File Activity" },
  { value: "other", label: "Other Alerts" },
];

export const CATEGORY_LABELS: Record<ResolvedAlertCategory, string> = {
  authentication: "Authentication",
  file_activity: "File Activity",
  other: "Other Alerts",
};

const AUTH_GROUPS = new Set([
  "authentication_failed",
  "authentication_failures",
  "authentication_success",
  "invalid_login",
  "sshd",
  "pam",
  "win_authentication_failed",
  "logon",
  "account_changed",
]);

const AUTH_RULE_IDS = new Set([
  "5501",
  "5502",
  "5503",
  "5551",
  "5710",
  "5712",
  "5715",
  "5716",
  "5720",
  "5760",
  "5763",
  "60106",
  "60110",
  "60122",
  "60137",
  "67022",
  "67023",
  "67024",
  "67028",
]);

const FILE_GROUPS = new Set([
  "syscheck",
  "syscheck_entry_added",
  "syscheck_entry_modified",
  "syscheck_entry_deleted",
  "syscheck_file",
  "syscheck_registry",
  "fim",
  "malware",
  "virus",
  "rootcheck",
  "yara",
  "virustotal",
]);

const FILE_RULE_IDS = new Set([
  "550",
  "553",
  "554",
  "594",
  "597",
  "598",
  "750",
  "751",
  "752",
]);

function normalizeText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function normalizeGroups(groups: unknown): string[] {
  if (!Array.isArray(groups)) return [];
  return groups
    .map((g) => (typeof g === "string" ? g.trim() : ""))
    .filter((g) => g.length > 0);
}

export function extractAlertUsername(alert: Partial<StoredAlert> | LiveAlert): string {
  if ("username" in alert && typeof alert.username === "string" && alert.username.trim()) {
    return alert.username.trim();
  }
  const data = "data" in alert && alert.data && typeof alert.data === "object" ? (alert.data as Record<string, unknown>) : null;
  if (data) {
    const win = data.win && typeof data.win === "object" ? (data.win as Record<string, unknown>) : null;
    const eventdata = win?.eventdata && typeof win.eventdata === "object" ? (win.eventdata as Record<string, unknown>) : null;
    for (const candidate of [data.dstuser, data.srcuser, eventdata?.targetUserName]) {
      if (typeof candidate === "string" && candidate.trim()) return candidate.trim();
    }
  }
  return "Not available";
}

/**
 * Deterministic presentation category classification.
 * Precedence:
 * 1. Authentication rules/groups take priority over File Activity if both appear.
 * 2. File Activity / FIM / malware-indicator rules and groups.
 * 3. Everything else falls back to "other" without inspecting untrusted raw log payloads.
 */
export function classifyAlertCategory(ruleId: string, groups: string[]): ResolvedAlertCategory {
  const normalizedGroups = new Set(groups.map((g) => g.toLowerCase()));
  if (AUTH_RULE_IDS.has(ruleId) || [...normalizedGroups].some((g) => AUTH_GROUPS.has(g))) {
    return "authentication";
  }
  if (FILE_RULE_IDS.has(ruleId) || [...normalizedGroups].some((g) => FILE_GROUPS.has(g))) {
    return "file_activity";
  }
  return "other";
}

function isStoredAlert(alert: StoredAlert | LiveAlert): alert is StoredAlert {
  return "alert_id" in alert;
}

export function presentAlert(alert: StoredAlert | LiveAlert): AlertPresentation {
  const ruleId = isStoredAlert(alert) ? normalizeText(alert.rule_id) : normalizeText(alert.rule?.id);
  const groups = isStoredAlert(alert) ? normalizeGroups(alert.rule_groups) : normalizeGroups(alert.rule?.groups);
  const originalDescription = isStoredAlert(alert)
    ? normalizeText(alert.rule_description)
    : normalizeText(alert.rule?.description);

  const endpoint = isStoredAlert(alert)
    ? normalizeText(alert.agent_name) || normalizeText(alert.agent_id) || "Not available"
    : normalizeText(alert.agent?.name) || normalizeText(alert.agent?.id) || "Not available";

  const sourceIp = isStoredAlert(alert)
    ? normalizeText(alert.source_ip) || "Not available"
    : normalizeText(alert.data?.srcip) || "Not available";

  const username = extractAlertUsername(alert);
  const category = classifyAlertCategory(ruleId, groups);
  const groupSet = new Set(groups.map((g) => g.toLowerCase()));

  let title = originalDescription || "Unmapped Wazuh Alert";
  let summary = originalDescription
    ? "No simplified mapping applies to this rule. Open Technical Details to review the original Wazuh fields."
    : "Original rule description is not available. Open Technical Details to review the raw event.";
  let mapped = false;

  if (category === "authentication") {
    if (groupSet.has("authentication_failures") || ruleId === "5551" || ruleId === "5712" || ruleId === "5720" || ruleId === "5763") {
      title = "Repeated Authentication Failures";
      summary = "Multiple failed login attempts were recorded by Wazuh. Review source IP, account, and surrounding events before concluding unauthorized access.";
      mapped = true;
    } else if (groupSet.has("authentication_failed") || groupSet.has("win_authentication_failed") || groupSet.has("invalid_login") || ruleId === "5503" || ruleId === "5710" || ruleId === "5716" || ruleId === "5760" || ruleId === "60122") {
      title = "Failed Login Attempt";
      summary = "A logon or authentication attempt failed on this endpoint. A single failure may reflect mistyped credentials or routine probing.";
      mapped = true;
    } else if (groupSet.has("authentication_success") || ruleId === "5501" || ruleId === "5715" || ruleId === "67022" || ruleId === "67024" || ruleId === "67028") {
      title = "Successful Login";
      summary = "An authentication session succeeded on this endpoint. A successful login alone is not evidence of compromise.";
      mapped = true;
    } else if (ruleId === "5502" || ruleId === "60137" || ruleId === "67023") {
      title = "Session Closed";
      summary = "A user login or authentication session closed on this endpoint.";
      mapped = true;
    } else if (groupSet.has("account_changed") || ruleId === "60110") {
      title = "Account Configuration Changed";
      summary = "An endpoint user account setting or state changed. Verify whether this change matched expected administration.";
      mapped = true;
    } else {
      title = originalDescription || "Authentication Event";
      summary = "Wazuh recorded an authentication-related event. Review source details and context before deciding action.";
      mapped = true;
    }
  } else if (category === "file_activity") {
    if (groupSet.has("malware") || groupSet.has("virus") || groupSet.has("yara") || groupSet.has("virustotal") || groupSet.has("rootcheck")) {
      title = "Suspicious File Indicator";
      summary = "Wazuh reported a file or indicator matching a security rule. Review hashes and technical evidence rather than relying on the title alone.";
      mapped = true;
    } else if (groupSet.has("syscheck_registry") || ruleId === "594" || ruleId === "597" || ruleId === "598" || ruleId === "750" || ruleId === "751" || ruleId === "752") {
      if (groupSet.has("syscheck_entry_added") || ruleId === "598" || ruleId === "752") {
        title = "Registry Entry Added";
      } else if (groupSet.has("syscheck_entry_deleted") || ruleId === "597" || ruleId === "751") {
        title = "Registry Entry Deleted";
      } else {
        title = "Registry Entry Modified";
      }
      summary = "Wazuh File Integrity Monitoring recorded a Windows registry change. Registry updates occur frequently during normal software activity.";
      mapped = true;
    } else if (groupSet.has("syscheck_entry_added") || ruleId === "554") {
      title = "File Added";
      summary = "A monitored file was created on the endpoint. File creation alone is not evidence of compromise.";
      mapped = true;
    } else if (groupSet.has("syscheck_entry_deleted") || ruleId === "553") {
      title = "File Deleted";
      summary = "A monitored file was removed from the endpoint. Confirm whether normal updates or maintenance explain the change.";
      mapped = true;
    } else if (groupSet.has("syscheck_entry_modified") || ruleId === "550") {
      title = "File Modified";
      summary = "A monitored file's integrity checksum or attributes changed. File modification alone is not evidence of compromise.";
      mapped = true;
    } else {
      title = originalDescription || "File Integrity Event";
      summary = "Wazuh File Integrity Monitoring recorded file or indicator telemetry on this endpoint.";
      mapped = true;
    }
  }

  return {
    category,
    categoryLabel: CATEGORY_LABELS[category],
    title,
    summary,
    mapped,
    originalDescription: originalDescription || "Not available",
    ruleId: ruleId || "Not available",
    groups,
    endpoint,
    sourceIp,
    username,
  };
}
