import { test } from "node:test";
import assert from "node:assert/strict";
import {
  flagCaseDescription,
  flagEscalationProblem,
  flagMarker,
} from "../src/lib/integrity-case-rules";

test("description carries marker, severity and an advisory caveat", () => {
  const d = flagCaseDescription(
    { id: "f1", flagType: "tab_switch", severity: "critical", details: "12 tab changes" },
    "Unit 3 Test",
    "see log",
  );
  assert.ok(d.startsWith(flagMarker("f1")));
  assert.match(d, /critical/);
  assert.match(d, /not a finding/);
  assert.match(d, /Reviewer note: see log/);
  assert.ok(d.length >= 10);
});
test("only case-opening roles may escalate", () => {
  assert.equal(flagEscalationProblem("TRAINER"), null);
  assert.equal(flagEscalationProblem("EXAMINATION_OFFICER"), null);
  assert.ok(flagEscalationProblem("DEPARTMENT_HEAD"));
  assert.ok(flagEscalationProblem("STUDENT"));
});
