import assert from "node:assert/strict";
import test from "node:test";
import { caseEvents, createNotifier, dueReminders, shouldNotify, tabTitle, toastText } from "../src/siege/alerts.js";

const me = {id: "m1", role: "analyst"}, rev = {id: "r1", role: "reviewer"};
const MIN = 60000, T0 = Date.parse("2026-12-22T10:00:00.000Z");
const c = (id, status = "New", priority = "High", extra = {}) =>
  ({id, status, priority, owner_id: "m2", first: "2026-12-22T10:00:00.000Z", endpoint_name: "lab-gateway-01", source_ip: "192.0.2.10", ...extra});

test("caseEvents gives one entry per new case with its sound", () => {
  const ev = caseEvents([], [c("a"), c("b", "New", "Critical")], me);
  assert.deepEqual(ev.map(e => [e.type, e.sound, e.case.id]), [["new", "horn", "a"], ["new", "dragon", "b"]]);
});

test("caseEvents is empty on first load", () => assert.deepEqual(caseEvents(null, [c("a")], me), []));

test("caseEvents review entry only for a reviewer who is not the owner", () => {
  assert.deepEqual(caseEvents([c("a", "In Investigation")], [c("a", "Awaiting Review")], rev).map(e => e.sound), ["bell"]);
  assert.deepEqual(caseEvents([c("a", "In Investigation")], [c("a", "Awaiting Review")], me), []);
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
  const list = [c("a"), c("b", "New", "Medium"), c("d", "In Investigation")];
  dueReminders(list, T0, me, seen, {baseline: true});
  assert.deepEqual(dueReminders(list, T0 + 5 * MIN, me, seen).map(r => r.case.id), ["a"]);
  const s2 = new Map();
  dueReminders([c("a")], T0, rev, s2, {baseline: true});
  assert.deepEqual(dueReminders([c("a")], T0 + 5 * MIN, rev, s2), []);
});

test("reminders: several due at once are all returned", () => {
  const seen = new Map();
  const list = [c("a"), c("b", "New", "Critical"), c("d")];
  dueReminders(list, T0, me, seen, {baseline: true});
  assert.equal(dueReminders(list, T0 + 5 * MIN, me, seen).length, 3);
});

test("reminders: claiming stops them and forgets the case", () => {
  const seen = new Map();
  dueReminders([c("a")], T0, me, seen, {baseline: true});
  assert.deepEqual(dueReminders([c("a", "In Investigation")], T0 + 5 * MIN, me, seen), []);
  assert.equal(seen.has("a"), false);
});

test("reminders: bad or missing first time is ignored", () => {
  const seen = new Map();
  const list = [c("a", "New", "High", {first: null}), c("b", "New", "High", {first: "nonsense"})];
  dueReminders(list, T0, me, seen, {baseline: true});
  assert.deepEqual(dueReminders(list, T0 + 30 * MIN, me, seen), []);
});

test("reminders: no viewer means none", () =>
  assert.deepEqual(dueReminders([c("a")], T0 + 30 * MIN, null, new Map()), []));

test("tabTitle counts New for analysts, review queue for reviewers", () => {
  assert.equal(tabTitle([c("a"), c("b"), c("d", "In Investigation")], me), "(2) Vigilance Fortress");
  assert.equal(tabTitle([c("a", "Awaiting Review"), c("b", "Awaiting Review", "High", {owner_id: "r1"})], rev), "(1) Vigilance Fortress");
  assert.equal(tabTitle([c("d", "In Investigation")], me), "Vigilance Fortress");
  assert.equal(tabTitle([c("a")], null), "Vigilance Fortress");
});

test("toastText matches the spec copy", () => {
  const k = c("a");
  assert.equal(toastText("horn", {case: k}), "War horn — new High case on lab-gateway-01 from 192.0.2.10");
  assert.equal(toastText("dragon", {case: c("b", "New", "Critical", {source_ip: null})}), "Dragon roar — new Critical case on lab-gateway-01 from unknown source");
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
  assert.equal(toastText("reminder", {case: c("b", "New", "Critical"), minutes: 10}), "Reminder — Critical case on lab-gateway-01 unclaimed for 10 min");
  assert.equal(toastText("reminder", {cases: [k, k, k]}), "Reminder — 3 cases still unclaimed");
  assert.equal(toastText("buzz"), null);
});

test("toastText without case details does not crash", () => {
  assert.equal(toastText("horn"), "War horn — new case");
  assert.equal(toastText("sword"), "Sword drawn — you claimed the case");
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
  const store = new Map();
  const storage = {getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v)};
  const made = [];
  class Fake { static permission = "granted"; constructor(title, opts) { this.title = title; this.opts = opts; made.push(this); } close() {} }
  const n = createNotifier({NotificationApi: Fake, storage});
  assert.equal(n.enabled(), false);
  n.setEnabled(true);
  assert.equal(store.get("fortress-notify"), "on");
  assert.equal(createNotifier({NotificationApi: Fake, storage}).enabled(), true);
  let clicked = 0;
  n.notify("Fortress", "body", () => clicked++);
  assert.equal(made.length, 1);
  assert.equal(made[0].opts.body, "body");
  made[0].onclick();
  assert.equal(clicked, 1);
  class Boom { static permission = "granted"; constructor() { throw new Error("x"); } }
  createNotifier({NotificationApi: Boom, storage}).notify("t", "b");
});

test("notifier: no notification without granted permission", () => {
  const made = [];
  class Pending { static permission = "default"; constructor() { made.push(this); } }
  createNotifier({NotificationApi: Pending, storage: null}).notify("t", "b");
  assert.equal(made.length, 0);
});

test("notifier: request returns the browser's answer and survives a throwing prompt", async () => {
  class Asks { static permission = "default"; static requestPermission() { Asks.permission = "granted"; return Promise.resolve("granted"); } }
  assert.equal(await createNotifier({NotificationApi: Asks, storage: null}).request(), "granted");
  class Throws { static permission = "default"; static requestPermission() { throw new Error("x"); } }
  assert.equal(await createNotifier({NotificationApi: Throws, storage: null}).request(), "default");
});
