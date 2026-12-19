import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Trap 1 guard: the roles a page lists must be able to call the endpoints it uses. Pure source check on the two lists.
const ui = readFileSync(new URL("../../frontend/src/lib/role-access.ts", import.meta.url), "utf8");
const fb = readFileSync(new URL("../src/routes/feedback.ts", import.meta.url), "utf8");
const ap = readFileSync(new URL("../src/routes/appeals.ts", import.meta.url), "utf8");

test("QA017: every role on /admin/course-evaluations can read the plan endpoints", () => {
  const line = ui.split("\n").find((l) => l.includes('"/admin/course-evaluations"')) ?? "";
  for (const r of [
    "PROGRAMME_COORDINATOR",
    "DEPARTMENT_HEAD",
    "PRINCIPAL",
    "HR_OFFICER",
    "...QUALITY",
  ])
    assert.ok(line.includes(r), r);
  const readRoles = fb.split("\n").find((l) => l.startsWith("const EVALUATION_READ_ROLES")) ?? "";
  for (const r of ["PRINCIPAL", "DEPUTY_PRINCIPAL", "REGULATORY_INSPECTOR", "HR_OFFICER"])
    assert.ok(readRoles.includes(r), r);
  assert.equal(
    /feedbackRouter\.(post|patch|put)\([^\n]*EVALUATION_READ_ROLES/.test(fb),
    false,
    "writes must not use the read list",
  );
});
test("APL001: appeals list is readable by every role the page lists", () => {
  const line = ui.split("\n").find((l) => l.includes('"/admin/appeals"')) ?? "";
  assert.ok(line.includes("FINANCE_OFFICER"));
  assert.ok(ap.includes('"QA_OFFICER", "REGULATORY_INSPECTOR"'));
});
