// Is the attack on a case still happening? Worked out from the newest Wazuh record the backend holds for it.

const MINUTE = 60000;
const ACTIVE_FOR = 5 * MINUTE;   // an attempt this recent counts as ongoing
const QUIET_FOR = 30 * MINUTE;   // after this long with nothing new, call it stopped
const CHECK_FRESH = 5 * MINUTE;  // older Wazuh checks may be missing newer attempts

export function span(ms) {
  const minutes = Math.floor(Math.max(0, ms) / MINUTE);
  if (minutes < 1) return "under a minute";
  if (minutes < 60) return minutes + " min";
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return hours + " h";
  return Math.floor(hours / 24) + " days";
}

const ago = (ms) => (ms < MINUTE ? "just now" : span(ms) + " ago");

export function attackActivity(c, now = Date.now()) {
  if (!c?.last_attempt) return null;
  const silent = now - Date.parse(c.last_attempt);
  const state = silent <= ACTIVE_FOR ? "active" : silent <= QUIET_FOR ? "quiet" : "stopped";
  const label = {active: "Still active", quiet: "Quiet for " + span(silent), stopped: "Stopped"}[state];
  const detail = "Last attempt " + ago(silent) + (c.attempts_per_minute ? " · " + c.attempts_per_minute + " per minute" : "");
  const checkedAge = c.context_checked ? now - Date.parse(c.context_checked) : null;
  return {
    state, label, detail,
    checked: checkedAge === null ? "Wazuh not checked yet" : "Wazuh checked " + ago(checkedAge),
    stale: checkedAge === null || checkedAge > CHECK_FRESH,
  };
}
