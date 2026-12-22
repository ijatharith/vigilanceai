// Plain-language guide to the Wazuh SSH rules Fortress collects (backend/app/siege/store.py TRIGGERS + CONTEXT).
// "wazuh", "level" and the thresholds come from the official ruleset: wazuh/wazuh ruleset/rules/0095-sshd_rules.xml (v4.9.0).

// Wazuh rule-level classification for the levels used here.
const LEVELS = {3: "successful or authorised event", 5: "user-generated error", 10: "repeated user-generated errors", 12: "high-importance correlated alert"};

const MITRE = {
  T1110: "Brute Force",
  "T1110.001": "Brute Force: Password Guessing",
  T1021: "Remote Services",
  "T1021.004": "Remote Services: SSH",
  T1078: "Valid Accounts",
};

const entry = (level, kind, title, wazuh, meaning, example, check, mitre) =>
  ({level, levelMeaning: LEVELS[level], kind, title, wazuh, meaning, example, check, mitre});

export const RULES = {
  5760: entry(5, "failure", "Wrong password", "sshd: authentication failed.",
    "Someone tried to log in over SSH and the password (or keyboard-interactive answer) was wrong. One on its own is often a typo; many in a row is guessing.",
    "Failed password for root from 192.0.2.10 port 51234 ssh2",
    "Which account was targeted, and is it important (root, admin, a staff account)? How many tries, how fast, and did any login succeed afterwards (rule 5715)?",
    ["T1110.001", "T1021.004"]),
  5716: entry(5, "failure", "Login failed", "sshd: authentication failed.",
    "A failed SSH login that the log doesn't describe as a plain wrong password, for example a PAM authentication error. When the log says \"Failed password\", Wazuh reports the more specific rule 5760 instead.",
    "error: PAM: Authentication failure for root from 192.0.2.10",
    "Count the failures and check where they come from. A single failure from a known admin machine is usually a setup mistake; many from an unknown IP is an attack.",
    ["T1110"]),
  5710: entry(5, "failure", "User doesn't exist", "sshd: Attempt to login using a non-existent user",
    "Someone tried to log in as an account that doesn't exist on this machine (for example admin, test or oracle). Real staff rarely do this; it's typical of automated scanners guessing common names.",
    "Invalid user admin from 192.0.2.10 port 51234",
    "Lower risk on its own, because a missing account can't be broken into. But it shows someone is scanning: check whether the same IP also tries real accounts.",
    ["T1110.001", "T1021.004"]),
  5718: entry(5, "failure", "User not allowed", "sshd: Attempt to login using a denied user.",
    "The account exists, but the SSH server is set up to refuse it, for example root login is disabled or the user isn't in AllowUsers.",
    "User root from 192.0.2.10 not allowed because not listed in AllowUsers",
    "The server's own settings blocked this, which is good. Check who is trying and whether they keep going or switch to other accounts.",
    ["T1110"]),
  5715: entry(3, "success", "Login succeeded", "sshd: authentication success.",
    "Someone logged in over SSH successfully. That's normal for staff, but if it comes after many failures from the same IP, the attacker may have guessed the password.",
    "Accepted password for root from 192.0.2.10 port 51234 ssh2",
    "Did it come after failures from the same IP and account? If so, treat it as a possible compromise and confirm with the account owner whether the login was theirs.",
    ["T1078", "T1021"]),
  40112: entry(12, "success", "Login succeeded after failures", "Multiple authentication failures followed by a success.",
    "Wazuh saw multiple failed logins from the same source and then a successful SSH login shortly after. This is the strongest sign that a password may have been guessed.",
    "Accepted password for target from 192.0.2.10 port 51234 ssh2 (after repeated failures)",
    "Treat this as a possible compromise. Confirm immediately with the account owner whether the login was theirs, and escalate for post-login host review.",
    ["T1110", "T1078", "T1021.004"]),
  5763: entry(10, "alarm", "Brute-force alarm (wrong passwords)", "sshd: brute force trying to get access to the system. Authentication failed.",
    "Wazuh saw 8 wrong-password failures (rule 5760) from the same IP within 2 minutes and raised an alarm. This is what usually opens a Fortress case.",
    "Raised by Wazuh after 8 × rule 5760 from one IP within 120 seconds",
    "Look at the failures listed below: which account, how many, whether they're still coming in, and whether any login succeeded (rule 5715).",
    ["T1110"]),
  5712: entry(10, "alarm", "Brute-force alarm (non-existent users)", "sshd: brute force trying to get access to the system. Non existent user.",
    "Wazuh saw 8 attempts on accounts that don't exist (rule 5710) from the same IP within 2 minutes.",
    "Raised by Wazuh after 8 × rule 5710 from one IP within 120 seconds",
    "Usually an automated scanner trying common usernames. Check whether it also tried real accounts, and whether it's still going.",
    ["T1110"]),
  5719: entry(10, "alarm", "Repeated denied-user attempts", "sshd: Multiple access attempts using a denied user.",
    "Wazuh saw 8 attempts using accounts the SSH server refuses (rule 5718) within 2 minutes. This rule doesn't require them all to come from one IP.",
    "Raised by Wazuh after 8 × rule 5718 within 120 seconds",
    "The server settings are blocking these, but someone is persistent. Check the source IPs in the evidence and whether they move on to allowed accounts.",
    ["T1110"]),
  5720: entry(10, "alarm", "Repeated login failures", "sshd: Multiple authentication failures.",
    "Wazuh saw 8 failed logins (rule 5716) from the same IP in a short period.",
    "Raised by Wazuh after 8 × rule 5716 from one IP",
    "Look at the failures listed below: which account, how many, and whether any login succeeded (rule 5715).",
    ["T1110"]),
};

export function ruleInfo(id) {
  return RULES[String(id)] || {
    unknown: true, kind: "failure", level: null, title: `Rule ${id}`, wazuh: "", mitre: [], example: "", check: "",
    meaning: `Fortress has no plain-language note for rule ${id} yet. Look it up in the Wazuh dashboard under Rules.`,
  };
}

const KIND_ORDER = {alarm: 0, failure: 1, success: 2};

// One row per distinct rule in a case's evidence: alarms first, then most frequent, then first seen.
export function ruleSummary(evidence) {
  const rows = new Map();
  evidence.forEach((e, index) => {
    const rule = String(e.rule);
    const row = rows.get(rule) || {rule, count: 0, first: index, info: ruleInfo(rule)};
    row.count += 1;
    rows.set(rule, row);
  });
  return [...rows.values()]
    .sort((a, b) => (KIND_ORDER[a.info.kind] ?? 1) - (KIND_ORDER[b.info.kind] ?? 1) || b.count - a.count || a.first - b.first)
    .map(({rule, count, info}) => ({rule, count, info}));
}

export const mitreName = (id) => MITRE[id] || id;
