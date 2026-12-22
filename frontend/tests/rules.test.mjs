import assert from "node:assert/strict";
import test from "node:test";
import {ruleInfo} from "../src/siege/rules.js";

test("ruleInfo documents live Wazuh rule 40112 as high-importance SSH success", () => {
  const info = ruleInfo("40112");
  assert.equal(Boolean(info.unknown), false);
  assert.equal(info.kind, "success");
  assert.equal(info.level, 12);
  assert.ok(info.mitre.includes("T1078"));
});
