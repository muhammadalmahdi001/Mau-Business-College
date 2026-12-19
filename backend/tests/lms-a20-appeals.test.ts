import test from "node:test";
import assert from "node:assert/strict";
import { appealRecipientRoles } from "../src/lib/exam-rules.js";

test("fee appeals go to finance and registrar", () => {
  assert.deepEqual(appealRecipientRoles("fee"), ["FINANCE_OFFICER", "REGISTRAR"]);
});
test("result appeals go to examination office and registrar", () => {
  assert.deepEqual(appealRecipientRoles("examination"), ["EXAMINATION_OFFICER", "REGISTRAR"]);
  assert.deepEqual(appealRecipientRoles("grade"), ["EXAMINATION_OFFICER", "REGISTRAR"]);
});
test("other appeal types still reach the registrar", () => {
  assert.ok(appealRecipientRoles("rpl").includes("REGISTRAR"));
  assert.ok(appealRecipientRoles("admission").includes("REGISTRAR"));
});
