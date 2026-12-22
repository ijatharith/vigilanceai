import assert from "node:assert/strict";
import test from "node:test";
import { attackActivity, span } from "../src/siege/activity.js";

const NOW = Date.parse("2026-12-22T12:00:00.000Z");
const minutesAgo = (m) => new Date(NOW - m * 60000).toISOString();

test("span reads like a person would say it", () => {
  assert.equal(span(20 * 1000), "under a minute");
  assert.equal(span(2 * 60000), "2 min");
  assert.equal(span(59 * 60000), "59 min");
  assert.equal(span(3 * 3600000), "3 h");
  assert.equal(span(3 * 86400000), "3 days");
  assert.equal(span(-5000), "under a minute");
});

test("no recorded attempts gives no label", () => {
  assert.equal(attackActivity({last_attempt: null}, NOW), null);
  assert.equal(attackActivity(null, NOW), null);
});

test("an attempt in the last five minutes is still active, with the rate", () => {
  const a = attackActivity({last_attempt: minutesAgo(2), attempts_per_minute: 14, context_checked: minutesAgo(0.2)}, NOW);
  assert.equal(a.state, "active");
  assert.equal(a.label, "Still active");
  assert.equal(a.detail, "Last attempt 2 min ago · 14 per minute");
  assert.equal(a.stale, false);
});

test("five to thirty minutes of silence is quiet", () => {
  const a = attackActivity({last_attempt: minutesAgo(12), attempts_per_minute: null, context_checked: minutesAgo(1)}, NOW);
  assert.equal(a.state, "quiet");
  assert.equal(a.label, "Quiet for 12 min");
  assert.equal(a.detail, "Last attempt 12 min ago");
});

test("over thirty minutes of silence is stopped", () => {
  const a = attackActivity({last_attempt: minutesAgo(180), attempts_per_minute: 3.5, context_checked: minutesAgo(1)}, NOW);
  assert.equal(a.state, "stopped");
  assert.equal(a.label, "Stopped");
  assert.equal(a.detail, "Last attempt 3 h ago · 3.5 per minute");
});

test("an old Wazuh check is flagged, because newer attempts may be missing", () => {
  const old = attackActivity({last_attempt: minutesAgo(40), context_checked: minutesAgo(35)}, NOW);
  assert.equal(old.stale, true);
  assert.equal(old.checked, "Wazuh checked 35 min ago");
  const never = attackActivity({last_attempt: minutesAgo(40), context_checked: null}, NOW);
  assert.equal(never.stale, true);
  assert.equal(never.checked, "Wazuh not checked yet");
});
