import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { mitreName, ruleInfo, ruleSummary, RULES } from "../src/siege/rules.js";

// Rule IDs the backend collects (store.py TRIGGERS and CONTEXT), read from source so a new rule can't slip through without a guide entry.
const store = readFileSync(new URL("../../backend/app/siege/store.py", import.meta.url), "utf8");
const collected = [...new Set([...store.matchAll(/"(57\d\d)"/g)].map(m => m[1]))];

test("every rule the backend collects has a full guide entry", () => {
  assert.ok(collected.length >= 9, "expected to find the collected rule IDs in store.py");
  for (const id of collected) {
    const info = RULES[id];
    assert.ok(info, `missing guide entry for rule ${id}`);
    for (const field of ["title", "wazuh", "meaning", "example", "check"]) assert.ok(info[field]?.length > 10, `rule ${id} needs ${field}`);
    assert.ok(["failure", "success", "alarm"].includes(info.kind), `rule ${id} kind`);
  }
});

test("levels match the official Wazuh sshd ruleset", () => {
  const official = {5710: 5, 5712: 10, 5715: 3, 5716: 5, 5718: 5, 5719: 10, 5720: 10, 5760: 5, 5763: 10};
  for (const [id, level] of Object.entries(official)) assert.equal(RULES[id].level, level, `rule ${id}`);
});

test("an unknown rule gets a fallback that says where to look it up", () => {
  const info = ruleInfo("9999");
  assert.equal(info.unknown, true);
  assert.match(info.title, /9999/);
  assert.match(info.meaning, /Wazuh/);
  assert.equal(ruleInfo(5760).title, RULES["5760"].title);
});

test("ruleSummary counts each rule, alarms first, then the most frequent", () => {
  const ev = [{rule: "5760"}, {rule: "5760"}, {rule: "5715"}, {rule: "5763"}, {rule: "5760"}, {rule: "5710"}];
  assert.deepEqual(ruleSummary(ev).map(r => [r.rule, r.count]), [["5763", 1], ["5760", 3], ["5710", 1], ["5715", 1]]);
  assert.deepEqual(ruleSummary([]), []);
});

test("MITRE technique IDs have readable names", () => {
  assert.equal(mitreName("T1110.001"), "Brute Force: Password Guessing");
  assert.equal(mitreName("T0000"), "T0000");
});
