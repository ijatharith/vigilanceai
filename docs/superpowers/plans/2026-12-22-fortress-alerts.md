# Fortress Alerts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a tab-title count, background desktop notifications, 5-minute repeating reminders for unclaimed High/Critical cases, and a captioned pop-up for every sound to Fortress.

**Architecture:** Pure rules plus a guarded Notification wrapper live in a new `frontend/src/siege/alerts.js`; `sound.js`'s `soundEvents` is re-based on the new `caseEvents`. `main.jsx` gets one `announce(kind, detail)` helper that plays the sound, shows a pop-up and (when the tab is in the background) notifies; existing `sound.play` call sites switch to it. Reminders are checked inside the existing 5-second `refresh` poll.

**Tech Stack:** React 19 JSX (ESM), Web Notifications API, `node --test`, Vite.

**Spec:** `docs/superpowers/specs/2026-12-22-fortress-alerts-design.md`

## Global Constraints

- Worktree `C:\Users\Izzat\Documents\Vigil-wt\fortress-alerts`, branch `feat/fortress-alerts` (from `feat/fortress-sound` @ `8437e24`). No push, no deploy.
- Frontend only; no backend/API/scene changes; no new npm dependencies; no service worker.
- Reminder interval: first at 5 min after the case's `first`, then every 5 min, while status is `New`, priority `High` or `Critical`, viewer role `admin` or `analyst`.
- Tab title: `(N) Vigilance Fortress` when N > 0, else `Vigilance Fortress`.
- `localStorage` key `fortress-notify` (`"on"` = enabled; anything else = off).
- Pop-up: bottom-right, fades after 4 s, max 3 visible, `aria-live="polite"`, shown even when muted; no pop-up for the error buzz.
- Theme: reuse `glass`, `--glass-bg`, `--border-glass`, `--text-primary`, `--text-secondary`, `--accent`, `.icon` buttons; stroke-only 24×24 icons.
- Pop-up copy is exactly the spec's table (caption, em dash, message).

## Review Focus

1. Page reload with cases already overdue must not fire a burst of reminders (baseline silent), and a case that arrives already older than 5 min must not get a reminder on top of its new-case sound in the same poll.
2. Many reminders due in one poll → one sound per priority, one pop-up, one notification.
3. A browser with no `Notification`, or permission `denied`, must leave the page working; the bell button is hidden/disabled accordingly; `new Notification` throwing must never break the page.
4. Claiming a case stops its reminders, and the tab count drops on the next poll.
5. Sign-out resets the title to `Vigilance Fortress`, clears reminder tracking and pop-ups.

---

### Task 1: Alert rules and notifier (`alerts.js`)

**Files:**
- Create: `frontend/src/siege/alerts.js`
- Modify: `frontend/src/siege/sound.js` (re-base `soundEvents` on `caseEvents`)
- Test: `frontend/tests/alerts.test.mjs`; existing `frontend/tests/sound.test.mjs` must stay green unchanged.

**Interfaces:**
- Produces (all from `alerts.js`):
  - `caseEvents(prev, next, me) => Array<{type: "new" | "review", sound: "horn" | "dragon" | "bell", case}>` — same rules as today's `soundEvents`, one entry per case, `[]` when `prev` is null.
  - `dueReminders(cases, nowMs, me, seen, {baseline = false} = {}) => Array<{case, minutes}>` — `seen: Map<caseId, step>`, mutated; `step = floor((nowMs - Date.parse(case.first)) / 300000)`.
  - `tabTitle(cases, me, base = "Vigilance Fortress") => string`
  - `toastText(kind, detail = {}) => string` — `kind` is a sound name or `"reminder"`; `detail` may carry `case`, `action`, `cases`, `minutes`.
  - `shouldNotify({enabled, permission, hidden, focused}) => boolean`
  - `createNotifier({NotificationApi = globalThis.Notification, storage = globalThis.localStorage} = {}) => {supported(): boolean, permission(): "default"|"granted"|"denied"|"unsupported", enabled(): boolean, setEnabled(value: boolean): void, request(): Promise<string>, notify(title: string, body: string, onClick?: () => void): void}`
- `sound.js`: `soundEvents(prev, next, me)` becomes `[...new Set(caseEvents(prev, next, me).map(e => e.sound))]` (signature unchanged).

- [ ] **Step 1: Write failing tests** in `frontend/tests/alerts.test.mjs`:

```js
const me = {id: "m1", role: "analyst"}, rev = {id: "r1", role: "reviewer"};
const MIN = 60000, T0 = Date.parse("2026-12-22T10:00:00.000Z");
const c = (id, status = "New", priority = "High", extra = {}) =>
  ({id, status, priority, owner_id: "m2", first: "2026-12-22T10:00:00.000Z", endpoint_name: "lab-gateway-01", source_ip: "192.0.2.10", ...extra});

test("caseEvents gives one entry per new case with its sound", () => {
  const ev = caseEvents([], [c("a"), c("b", "New", "Critical")], me);
  assert.deepEqual(ev.map(e => [e.type, e.sound, e.case.id]), [["new","horn","a"], ["new","dragon","b"]]);
});
test("caseEvents review entry only for a reviewer who is not the owner", () => {
  assert.deepEqual(caseEvents([c("a","In Investigation")], [c("a","Awaiting Review")], rev).map(e => e.sound), ["bell"]);
  assert.deepEqual(caseEvents([c("a","In Investigation")], [c("a","Awaiting Review")], me), []);
});

test("reminders: baseline is silent, then fire at each new 5-minute step", () => {
  const seen = new Map();
  assert.deepEqual(dueReminders([c("a")], T0 + 12 * MIN, me, seen, {baseline: true}), []);
  assert.deepEqual(dueReminders([c("a")], T0 + 14 * MIN, me, seen), []);
  assert.deepEqual(dueReminders([c("a")], T0 + 15 * MIN, me, seen).map(r => [r.case.id, r.minutes]), [["a", 15]]);
  assert.deepEqual(dueReminders([c("a")], T0 + 16 * MIN, me, seen), []);
});
test("reminders: a case first seen after baseline is not reminded until its next step", () => {
  const seen = new Map();
  dueReminders([], T0, me, seen, {baseline: true});
  assert.deepEqual(dueReminders([c("a")], T0 + 7 * MIN, me, seen), []);
  assert.deepEqual(dueReminders([c("a")], T0 + 10 * MIN, me, seen).map(r => r.minutes), [10]);
});
test("reminders: first one at 5 minutes", () => {
  const seen = new Map();
  dueReminders([c("a")], T0 + 1 * MIN, me, seen, {baseline: true});
  assert.deepEqual(dueReminders([c("a")], T0 + 5 * MIN, me, seen).map(r => r.minutes), [5]);
});
test("reminders: only New High/Critical, only admin or analyst", () => {
  const seen = new Map();
  dueReminders([c("a"), c("b","New","Medium"), c("d","In Investigation")], T0, me, seen, {baseline: true});
  assert.deepEqual(dueReminders([c("a"), c("b","New","Medium"), c("d","In Investigation")], T0 + 5 * MIN, me, seen).map(r => r.case.id), ["a"]);
  const s2 = new Map();
  dueReminders([c("a")], T0, rev, s2, {baseline: true});
  assert.deepEqual(dueReminders([c("a")], T0 + 5 * MIN, rev, s2), []);
});
test("reminders: claiming stops them and forgets the case", () => {
  const seen = new Map();
  dueReminders([c("a")], T0, me, seen, {baseline: true});
  assert.deepEqual(dueReminders([c("a","In Investigation")], T0 + 5 * MIN, me, seen), []);
  assert.equal(seen.has("a"), false);
});
test("reminders: bad or missing first time is ignored", () => {
  const seen = new Map();
  dueReminders([c("a", "New", "High", {first: null}), c("b", "New", "High", {first: "nonsense"})], T0, me, seen, {baseline: true});
  assert.deepEqual(dueReminders([c("a", "New", "High", {first: null}), c("b", "New", "High", {first: "nonsense"})], T0 + 30 * MIN, me, seen), []);
});

test("tabTitle counts New for analysts, review queue for reviewers", () => {
  assert.equal(tabTitle([c("a"), c("b"), c("d","In Investigation")], me), "(2) Vigilance Fortress");
  assert.equal(tabTitle([c("a","Awaiting Review"), c("b","Awaiting Review","High",{owner_id:"r1"})], rev), "(1) Vigilance Fortress");
  assert.equal(tabTitle([c("d","In Investigation")], me), "Vigilance Fortress");
  assert.equal(tabTitle([c("a")], null), "Vigilance Fortress");
});

test("toastText matches the spec copy", () => {
  const k = c("a");
  assert.equal(toastText("horn", {case: k}), "War horn — new High case on lab-gateway-01 from 192.0.2.10");
  assert.equal(toastText("dragon", {case: c("b","New","Critical",{source_ip: null})}), "Dragon roar — new Critical case on lab-gateway-01 from unknown source");
  assert.equal(toastText("bell", {case: k}), "Bell — case on lab-gateway-01 is ready for your review");
  assert.equal(toastText("sword", {case: k}), "Sword drawn — you claimed the case on lab-gateway-01");
  assert.equal(toastText("shimmer"), "Shimmer — AI draft started");
  assert.equal(toastText("chime", {case: k}), "Chime — draft ready on lab-gateway-01");
  assert.equal(toastText("click", {action: "save"}), "Click — draft saved");
  assert.equal(toastText("click", {action: "comment"}), "Click — comment added");
  assert.equal(toastText("click", {action: "refresh"}), "Click — evidence refreshed");
  assert.equal(toastText("clang"), "Cage clang — submitted for review");
  assert.equal(toastText("rattle"), "Rattle — changes requested");
  assert.equal(toastText("fanfare"), "Fanfare — draft approved");
  assert.equal(toastText("victory"), "Victory — case resolved");
  assert.equal(toastText("reminder", {case: c("b","New","Critical"), minutes: 10}), "Reminder — Critical case on lab-gateway-01 unclaimed for 10 min");
  assert.equal(toastText("reminder", {cases: [k, k, k]}), "Reminder — 3 cases still unclaimed");
  assert.equal(toastText("buzz"), null);
});

test("shouldNotify only when enabled, granted and tab in background", () => {
  assert.equal(shouldNotify({enabled: true, permission: "granted", hidden: true, focused: false}), true);
  assert.equal(shouldNotify({enabled: true, permission: "granted", hidden: false, focused: false}), true);
  assert.equal(shouldNotify({enabled: true, permission: "granted", hidden: false, focused: true}), false);
  assert.equal(shouldNotify({enabled: false, permission: "granted", hidden: true, focused: false}), false);
  assert.equal(shouldNotify({enabled: true, permission: "denied", hidden: true, focused: false}), false);
});

test("notifier: unsupported browser is safe", async () => {
  const n = createNotifier({NotificationApi: undefined, storage: null});
  assert.equal(n.supported(), false);
  assert.equal(n.permission(), "unsupported");
  assert.equal(await n.request(), "unsupported");
  n.notify("t", "b");
});
test("notifier: enabled persists; notify builds a Notification with click handler; throwing constructor is swallowed", () => {
  const store = new Map(); const storage = {getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v)};
  const made = [];
  class Fake { static permission = "granted"; constructor(title, opts) { this.title = title; this.opts = opts; made.push(this); } close() {} }
  const n = createNotifier({NotificationApi: Fake, storage});
  assert.equal(n.enabled(), false);
  n.setEnabled(true); assert.equal(store.get("fortress-notify"), "on");
  assert.equal(createNotifier({NotificationApi: Fake, storage}).enabled(), true);
  let clicked = 0;
  n.notify("Fortress", "body", () => clicked++);
  assert.equal(made.length, 1); assert.equal(made[0].opts.body, "body");
  made[0].onclick(); assert.equal(clicked, 1);
  class Boom { static permission = "granted"; constructor() { throw new Error("x"); } }
  createNotifier({NotificationApi: Boom, storage}).notify("t", "b");
});
```

- [ ] **Step 2: Run to verify failure** — `node --test tests/alerts.test.mjs` (in `frontend/`). Expected: FAIL, module not found.

- [ ] **Step 3: Implement `alerts.js`** with the signatures above. Notes the tests don't fix:
  - `dueReminders`: entries in `seen` for cases not currently eligible are deleted; a case with no `seen` entry is recorded at its current step without firing (covers baseline and late arrivals); fire when `step >= 1 && step > seen.get(id)`; `minutes = step * 5`.
  - `createNotifier.request()` calls `NotificationApi.requestPermission()` inside try/catch and resolves to the resulting permission (`"unsupported"` without the API).
  - `notify(title, body, onClick)` does nothing unless supported and permission is `granted`; constructs `new NotificationApi(title, {body})` inside try/catch; its `onclick` calls `globalThis.focus?.()`, then `onClick?.()`, then `close()`.
- [ ] **Step 4: Re-base `soundEvents`** in `sound.js` on `caseEvents` (import from `./alerts.js`).
- [ ] **Step 5: Run** `node --test tests/alerts.test.mjs tests/sound.test.mjs`. Expected: all pass.
- [ ] **Step 6: Commit** `git add frontend/src/siege/alerts.js frontend/src/siege/sound.js frontend/tests/alerts.test.mjs && git commit -m "feat(fortress): alert rules, reminders and notifier"`

### Task 2: Wire alerts into Fortress

**Files:**
- Modify: `frontend/src/siege/main.jsx`, `frontend/src/siege/siege.css`

**Interfaces:**
- Consumes: everything Task 1 produces; `sound.play(name)`, `actionSound(action, payload)`, `draftReady` from `sound.js`.

- [ ] **Step 1: Wire it** (additions, plus replacing the existing `sound.play(...)` calls added on `feat/fortress-sound`):
  - Module level: `const notifier = createNotifier();`
  - State/refs: `toasts` (array of `{id, text}`), `notifyState` (`{enabled, permission}` re-read after changes), `reminderSeen = useRef(new Map())`, `reminderBaseline = useRef(true)`.
  - `announce(kind, detail = {}, {notify = false, openId} = {})`: plays the sound (`kind === "reminder"` plays `dragon` if any reminded case is Critical else `horn`; otherwise `kind`), pushes `toastText(kind, detail)` (skip when null) keeping the last 3 and removing each after 4000 ms, and when `notify && shouldNotify({...notifyState, hidden: document.hidden, focused: document.hasFocus()})` calls `notifier.notify("Vigilance Fortress", text, openId ? () => openCase(openId) : undefined)`.
  - In `refresh`'s accepted branch: replace the `soundEvents` loop with `caseEvents(...)` → for `new` entries announce one per sound kind (first case of that kind as `detail.case`), for `review` entries announce `bell`; all with `notify: true` and `openId` of that case. Then `dueReminders(next.cases, Date.now(), sessionRef.current, reminderSeen.current, {baseline: reminderBaseline.current})`; set `reminderBaseline.current = false`; if results: one result → `announce("reminder", {case, minutes}, {notify: true, openId})`, several → `announce("reminder", {cases}, {notify: true})`.
  - On session change (the existing session effect): also `reminderSeen.current = new Map(); reminderBaseline.current = true; setToasts([]);`.
  - Title effect: `useEffect(() => { document.title = session ? tabTitle(snapshot.cases, session) : "Vigilance Fortress"; }, [snapshot, session]);`
  - `perform`: replace the action `sound.play` with `announce(effect, {action, case: selected})`; chime → `announce("chime", {case: selected}, {notify: true, openId: selected.id})`. Error paths keep `sound.play("buzz")` (no pop-up).
  - Header: bell button after the speaker, hidden when `!notifier.supported()`: `aria-label` "Turn on notifications" / "Turn off notifications", `aria-pressed={enabled}`, `disabled` with `title="Blocked in browser settings"` when permission is `denied`. Click: if permission `default`, `await notifier.request()`; if granted toggle `notifier.setEnabled`; then refresh `notifyState`.
  - `Icon`: `case "bell"` and `case "bell-off"` (bell with a slash).
  - Toast region at the end of the app root: `<div className="toasts" aria-live="polite" role="status">{toasts.map(t => <p key={t.id} className="toast glass">{t.text}</p>)}</div>`; caption (text before " — ") wrapped in `<strong>` coloured `--accent`.
  - `siege.css`: `.toasts` fixed bottom-right (above the mobile bottom sheet at `max-width: 899px`), column gap 8px, `pointer-events: none`; `.toast` uses `--glass-bg`, `1px solid var(--border-glass)`, `--text-primary`, 13px, radius matching `.notice`, fade-out keyframe over the last 600 ms of 4 s; `@media (prefers-reduced-motion: reduce)` disables the animation.

- [ ] **Step 2: Verify** (in `frontend/`): `node --test tests/alerts.test.mjs tests/sound.test.mjs tests/presentation.test.mjs && npm run build`. Expected: all pass; build emits `dist/siege.html`. Then `git checkout -- tsconfig.tsbuildinfo`.

- [ ] **Step 3: Diff check** — `git diff HEAD --stat` touches only `main.jsx` and `siege.css`; removed lines in `main.jsx` are only the `feat/fortress-sound` `sound.play` lines being replaced and lines split to insert statements.

- [ ] **Step 4: Browser check** against the local SQLite stack (same as the sound branch): extend the scratchpad Playwright script to (a) assert the toast text after demo case / claim / submit / approve / resolve, (b) assert `document.title` is `(1) Vigilance Fortress` after adding a demo case and `Vigilance Fortress` after claiming it, (c) grant notifications (`context.grantPermissions(["notifications"])`), stub `window.Notification` to record, turn on the bell, make the page report background (`document.hasFocus = () => false`), add a demo case and assert one notification recorded, (d) add a High demo case, wait ~65 s, and assert a reminder toast "Reminder — High case on Demo Bastion unclaimed for 5 min" and a horn. Expected: all pass, 0 page errors.

- [ ] **Step 5: Commit** `git add frontend/src/siege/main.jsx frontend/src/siege/siege.css && git commit -m "feat(fortress): tab count, notifications, unclaimed reminders and sound captions"`
