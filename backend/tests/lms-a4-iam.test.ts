// Batch A4 — IAM/ACL: session revocation, role hierarchy for provisioning, role-scope probe, identity matching, portal routing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluateAccountState } from "../src/lib/account-state.js";
import { canManageRole } from "../src/lib/account-provisioning.js";
import { roleAllowedForScope } from "../src/lib/role-scope-rules.js";
import {
  canAccessPath,
  portalHomeForRole,
  rolePortal,
} from "../../frontend/src/lib/role-access.ts";
import { tokenExpired } from "../../frontend/src/lib/session.ts";

const ALL_ROLES = [
  "SUPER_ADMIN",
  "BOARD_MEMBER",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "REGISTRAR",
  "FINANCE_OFFICER",
  "ACCOUNTANT",
  "HR_OFFICER",
  "QA_OFFICER",
  "ICT_ADMIN",
  "LIBRARIAN",
  "ADMISSIONS_OFFICER",
  "EXAMINATION_OFFICER",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
  "TRAINER",
  "COUNSELLOR",
  "CAREER_OFFICER",
  "ATTACHMENT_OFFICER",
  "STUDENT",
  "APPLICANT",
  "ALUMNUS",
  "EXTERNAL_EXAMINER",
  "EMPLOYER",
  "AUDITOR",
  "REGULATORY_INSPECTOR",
];

test("tokens issued before sessionsValidFrom are revoked; newer ones and untouched accounts are fine", () => {
  const acct = (v: Date | null) => ({ isActive: true, role: "TRAINER", sessionsValidFrom: v });
  const at = new Date("2026-10-15T10:00:00Z");
  const sec = Math.floor(at.getTime() / 1000);
  assert.equal(evaluateAccountState("TRAINER", acct(null), sec - 999), "OK");
  assert.equal(evaluateAccountState("TRAINER", acct(at), sec - 1), "REVOKED");
  assert.equal(evaluateAccountState("TRAINER", acct(at), sec), "OK"); // the token issued with the change itself survives
  assert.equal(evaluateAccountState("TRAINER", acct(at), sec + 60), "OK");
  assert.equal(evaluateAccountState("TRAINER", acct(at), undefined), "REVOKED"); // no iat cannot be proven newer
  assert.equal(evaluateAccountState("TRAINER", { isActive: false, role: "TRAINER" }), "INACTIVE");
  assert.equal(
    evaluateAccountState("TRAINER", { isActive: true, role: "STUDENT" }),
    "ROLE_CHANGED",
  );
  assert.equal(evaluateAccountState("TRAINER", null), "MISSING");
});

test("an ICT admin cannot create or suspend a super admin or another ICT admin", () => {
  assert.equal(canManageRole("ICT_ADMIN", "SUPER_ADMIN"), false);
  assert.equal(canManageRole("ICT_ADMIN", "ICT_ADMIN"), false);
  assert.equal(canManageRole("ICT_ADMIN", "TRAINER"), true);
  assert.equal(canManageRole("SUPER_ADMIN", "SUPER_ADMIN"), true);
  for (const r of ALL_ROLES.filter((r) => !["SUPER_ADMIN", "ICT_ADMIN"].includes(r)))
    assert.equal(canManageRole(r, "TRAINER"), false, r);
});

test("role-permissions/check is open to every role; management routes stay admin-only", () => {
  for (const r of ALL_ROLES)
    assert.equal(roleAllowedForScope(r, "/role-permissions/check"), true, r);
  assert.equal(roleAllowedForScope("STUDENT", "/role-permissions"), false);
  assert.equal(roleAllowedForScope("TRAINER", "/role-permissions/abc"), false);
  assert.equal(roleAllowedForScope("ICT_ADMIN", "/role-permissions"), true);
});

test("every one of the 26 roles lands on a portal page it is allowed to open", () => {
  for (const r of ALL_ROLES) {
    const home = portalHomeForRole(r);
    assert.notEqual(home, "/login", `${r} has no portal home`);
    assert.ok(rolePortal(r) !== null, `${r} has no portal`);
    if (r !== "APPLICANT") assert.equal(canAccessPath(r, home), true, `${r} cannot open ${home}`);
  }
});

test("client-side expiry check reads the exp claim", () => {
  const mk = (exp?: number) =>
    `h.${Buffer.from(JSON.stringify(exp === undefined ? {} : { exp })).toString("base64url")}.s`;
  const now = Date.UTC(2026, 9, 15);
  assert.equal(tokenExpired(mk(now / 1000 - 1), now), true);
  assert.equal(tokenExpired(mk(now / 1000 + 600), now), false);
  assert.equal(tokenExpired(null, now), true);
  assert.equal(tokenExpired("garbage", now), true);
});

import { decideGrading, MARKS_LOCKED_MESSAGE } from "../src/lib/grade-rules.js";
test("grading: trainers only on their own courses; nobody edits an approved mark directly", () => {
  const open = { resultsApprovedAt: null as Date | null };
  assert.deepEqual(decideGrading({ role: "TRAINER", teaches: true, ...open }), { ok: true });
  assert.deepEqual(decideGrading({ role: "TRAINER", teaches: false, ...open }), {
    ok: false,
    status: 403,
    message: "You don't teach this course.",
    code: "NOT_YOUR_COURSE",
  });
  assert.deepEqual(decideGrading({ role: "EXAMINATION_OFFICER", teaches: false, ...open }), {
    ok: true,
  });
  for (const role of ["TRAINER", "EXAMINATION_OFFICER", "SUPER_ADMIN"]) {
    assert.deepEqual(decideGrading({ role, teaches: true, resultsApprovedAt: new Date() }), {
      ok: false,
      status: 409,
      message: MARKS_LOCKED_MESSAGE,
      code: "RESULTS_APPROVED",
    });
  }
});

import { enrollmentGrantsAccess } from "../src/lib/enrolment-rules.ts";
test("withdrawn students lose course access; completed and failed students keep it", () => {
  for (const s of ["in_progress", "completed", "failed", null, undefined])
    assert.equal(enrollmentGrantsAccess(s), true, String(s));
  assert.equal(enrollmentGrantsAccess("withdrawn"), false);
  assert.equal(enrollmentGrantsAccess("Withdrawn"), false);
});

import { mergeActivity, percent, assignmentVisible } from "../src/lib/dashboard-rules.ts";
test("dashboard rules: newest-first activity, safe percentages, hidden drafts", () => {
  const d = (n: number) => new Date(2026, 9, n);
  const out = mergeActivity(
    [
      [{ type: "submitted", title: "a", at: d(1) }],
      [
        { type: "graded", title: "b", at: d(5) },
        { type: "lesson_completed", title: "c", at: d(3) },
      ],
    ],
    2,
  );
  assert.deepEqual(
    out.map((x) => x.title),
    ["b", "c"],
  );
  assert.equal(percent(1, 3), 33);
  assert.equal(percent(0, 0), 0);
  assert.equal(percent(5, 4), 100);
  const now = d(10);
  assert.equal(assignmentVisible({ status: "DRAFT", releaseAt: null }, now), false);
  assert.equal(assignmentVisible({ status: "PUBLISHED", releaseAt: d(11) }, now), false);
  assert.equal(assignmentVisible({ status: "PUBLISHED", releaseAt: d(9) }, now), true);
});
