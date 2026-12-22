// Alert rules for Fortress: case events, unclaimed reminders, tab title, pop-up text,
// and a guarded wrapper around the browser Notification API. Pure functions except the notifier.

const BASE_TITLE = "Vigilance Fortress";
const REVIEW_ROLES = ["admin", "reviewer"];
const CLAIM_ROLES = ["admin", "analyst"];
const REMINDER_PRIORITIES = ["High", "Critical"];
const STEP_MS = 5 * 60 * 1000;
const NOTIFY_KEY = "fortress-notify";

/** One entry per case that is new, or that just reached the viewer's review queue. First load (prev === null) is silent. */
export function caseEvents(prev, next, me) {
  if (!prev) return [];
  const before = new Map(prev.map(item => [item.id, item]));
  const events = [];
  for (const item of next) {
    const old = before.get(item.id);
    if (!old) {
      if (item.status !== "Resolved") events.push({type: "new", sound: item.priority === "Critical" ? "dragon" : "horn", case: item});
    } else if (old.status !== "Awaiting Review" && item.status === "Awaiting Review"
      && me && item.owner_id !== me.id && REVIEW_ROLES.includes(me.role)) {
      events.push({type: "review", sound: "bell", case: item});
    }
  }
  return events;
}

/**
 * Unclaimed High/Critical cases due a reminder: first at 5 min after `first`, then every 5 min.
 * `seen` maps case id -> last 5-minute step handled, and is updated in place.
 * A case with no entry is recorded at its current step without firing (page load, or a case that just arrived).
 */
export function dueReminders(cases, nowMs, me, seen, {baseline = false} = {}) {
  const eligible = new Map();
  if (me && CLAIM_ROLES.includes(me.role)) {
    for (const item of cases) {
      const started = Date.parse(item.first);
      if (item.status === "New" && REMINDER_PRIORITIES.includes(item.priority) && Number.isFinite(started)) {
        eligible.set(item.id, {item, step: Math.floor((nowMs - started) / STEP_MS)});
      }
    }
  }
  for (const id of [...seen.keys()]) if (!eligible.has(id)) seen.delete(id);
  const due = [];
  for (const [id, {item, step}] of eligible) {
    if (baseline || !seen.has(id)) { seen.set(id, step); continue; }
    if (step >= 1 && step > seen.get(id)) { seen.set(id, step); due.push({case: item, minutes: step * 5}); }
  }
  return due;
}

/** "(N) Vigilance Fortress": New cases for admins/analysts, cases awaiting the viewer's review for reviewers. */
export function tabTitle(cases, me, base = BASE_TITLE) {
  if (!me) return base;
  const count = me.role === "reviewer"
    ? cases.filter(item => item.status === "Awaiting Review" && item.owner_id !== me.id).length
    : cases.filter(item => item.status === "New").length;
  return count > 0 ? `(${count}) ${base}` : base;
}

const on = (item) => item?.endpoint_name ? ` on ${item.endpoint_name}` : "";
const CLICKS = {save: "draft saved", comment: "comment added", refresh: "evidence refreshed"};

/** Caption — message for a sound (or "reminder"); null when the event has no pop-up. */
export function toastText(kind, detail = {}) {
  const item = detail.case;
  const from = item ? ` from ${item.source_ip || "unknown source"}` : "";
  switch (kind) {
    case "horn": return item ? `War horn — new High case${on(item)}${from}` : "War horn — new case";
    case "dragon": return item ? `Dragon roar — new Critical case${on(item)}${from}` : "Dragon roar — new case";
    case "bell": return `Bell — case${on(item)} is ready for your review`;
    case "sword": return `Sword drawn — you claimed the case${on(item)}`;
    case "shimmer": return "Shimmer — AI draft started";
    case "chime": return `Chime — draft ready${on(item)}`;
    case "click": return `Click — ${CLICKS[detail.action] || "saved"}`;
    case "clang": return "Cage clang — submitted for review";
    case "rattle": return "Rattle — changes requested";
    case "fanfare": return "Fanfare — draft approved";
    case "victory": return "Victory — case resolved";
    case "reminder":
      if (detail.cases?.length > 1) return `Reminder — ${detail.cases.length} cases still unclaimed`;
      return `Reminder — ${item?.priority ? item.priority + " " : ""}case${on(item)} unclaimed for ${detail.minutes} min`;
    default: return null;
  }
}

/** Notify only when turned on, permitted, and the tab is not in front. */
export function shouldNotify({enabled, permission, hidden, focused}) {
  return Boolean(enabled && permission === "granted" && (hidden || !focused));
}

/** Guarded browser notifications; never throws into the page. */
export function createNotifier({NotificationApi = globalThis.Notification, storage = globalThis.localStorage} = {}) {
  const supported = () => typeof NotificationApi === "function";
  const permission = () => {
    if (!supported()) return "unsupported";
    try { return NotificationApi.permission || "default"; } catch { return "default"; }
  };
  let enabled = false;
  try { enabled = storage?.getItem(NOTIFY_KEY) === "on"; } catch { enabled = false; }

  return {
    supported,
    permission,
    enabled: () => enabled,
    setEnabled(value) {
      enabled = Boolean(value);
      try { storage?.setItem(NOTIFY_KEY, enabled ? "on" : "off"); } catch { /* private mode */ }
    },
    async request() {
      if (!supported()) return "unsupported";
      try { return (await NotificationApi.requestPermission()) || permission(); } catch { return permission(); }
    },
    notify(title, body, onClick) {
      if (permission() !== "granted") return;
      try {
        const note = new NotificationApi(title, {body});
        note.onclick = () => {
          try { globalThis.focus?.(); onClick?.(); note.close?.(); } catch { /* ignore */ }
        };
      } catch {
        // Notifications are a convenience; never let them break the page.
      }
    },
  };
}
