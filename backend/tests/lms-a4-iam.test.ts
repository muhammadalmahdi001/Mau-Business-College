// Batch A4 — IAM/ACL: session revocation, role hierarchy for provisioning, role-scope probe, identity matching, portal routing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Role } from "@prisma/client";
import { evaluateAccountState } from "../src/lib/account-state.js";
import { canManageRole } from "../src/lib/account-provisioning.js";
import { roleAllowedForAnyScope, roleAllowedForScope } from "../src/lib/role-scope-rules.js";
import {
  canAccessPath,
  portalHomeForRole,
  rolePortal,
} from "../../frontend/src/lib/role-access.ts";
import { tokenExpired } from "../../frontend/src/lib/session.ts";
import { firstAuthorizedGrantRole, effectiveRoleNames } from "../src/lib/user-role-grants.js";
import { apiPermissionKey } from "../src/lib/user-access.js";
import { assertBudgetAccess } from "../src/lib/exec-common.js";
import { adminLinks } from "../../frontend/src/pages/admin/adminLinks.ts";
import { A18_LINKS } from "../../frontend/src/lib/a18-links.ts";
import { groupNavLinks } from "../../frontend/src/lib/nav-groups.ts";
import { mergeNavLinks } from "../../frontend/src/lib/nav-links.ts";
import {
  canSeeFeaturePage,
  featurePagePathsForRole,
} from "../../frontend/src/lib/feature-visibility.ts";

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
  "OBSERVER",
];

test("the frontend role set matches every persisted role", () => {
  assert.deepEqual([...ALL_ROLES].sort(), Object.values(Role).sort());
});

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

test("staff provisioning cannot create privileged identities outside Super Admin", () => {
  assert.equal(canManageRole("ICT_ADMIN", "SUPER_ADMIN"), false);
  assert.equal(canManageRole("ICT_ADMIN", "ICT_ADMIN"), false);
  assert.equal(canManageRole("ICT_ADMIN", "TRAINER"), true);
  assert.equal(canManageRole("SUPER_ADMIN", "SUPER_ADMIN"), true);
  assert.equal(canManageRole("HR_OFFICER", "TRAINER"), true);
  assert.equal(canManageRole("HR_OFFICER", "PRINCIPAL"), false);
  assert.equal(canManageRole("HR_OFFICER", "SUPER_ADMIN"), false);
  for (const r of ALL_ROLES.filter((r) => !["SUPER_ADMIN", "ICT_ADMIN", "HR_OFFICER"].includes(r)))
    assert.equal(canManageRole(r, "TRAINER"), false, r);
});

test("role-permissions/check is open to every role; management routes stay admin-only", () => {
  for (const r of ALL_ROLES)
    assert.equal(roleAllowedForScope(r, "/role-permissions/check"), true, r);
  assert.equal(roleAllowedForScope("STUDENT", "/role-permissions"), false);
  assert.equal(roleAllowedForScope("TRAINER", "/role-permissions/abc"), false);
  assert.equal(roleAllowedForScope("ICT_ADMIN", "/role-permissions"), true);
});

test("every one of the 27 roles lands on a portal page it is allowed to open", () => {
  for (const r of ALL_ROLES) {
    const home = portalHomeForRole(r);
    assert.notEqual(home, "/login", `${r} has no portal home`);
    assert.ok(rolePortal(r) !== null, `${r} has no portal`);
    if (r !== "APPLICANT") assert.equal(canAccessPath(r, home), true, `${r} cannot open ${home}`);
  }
});

test("staff screens stay role-specific, with granted roles enabling their own screens", () => {
  assert.equal(canAccessPath("COUNSELLOR", "/admin/admissions"), false);
  assert.equal(canAccessPath("COUNSELLOR", "/admin/finance"), false);
  assert.equal(canAccessPath("COUNSELLOR", "/admin/service-requests"), false);
  assert.equal(canSeeFeaturePage("admin", "COUNSELLOR", "feedback"), false);
  assert.equal(
    canSeeFeaturePage(
      "admin",
      "COUNSELLOR",
      "feedback",
      ["COUNSELLOR", "QA_OFFICER"],
      [{ role: "QA_OFFICER", screenPaths: ["/admin/f/feedback"], apiPermissions: [] }],
    ),
    true,
  );
  assert.equal(canAccessPath("EXAMINATION_OFFICER", "/admin/finance"), false);
  assert.equal(
    canAccessPath("EXAMINATION_OFFICER", "/admin/finance", [
      "EXAMINATION_OFFICER",
      "FINANCE_OFFICER",
    ]),
    false,
  );
  assert.equal(
    canAccessPath("EXAMINATION_OFFICER", "/admin/finance", [
      "EXAMINATION_OFFICER",
      "FINANCE_OFFICER",
    ], [{ role: "FINANCE_OFFICER", screenPaths: ["/admin/finance"], apiPermissions: [] }]),
    true,
  );
  assert.equal(
    canAccessPath(
      "EXAMINATION_OFFICER",
      "/admin/finance",
      ["EXAMINATION_OFFICER", "FINANCE_OFFICER"],
      [{ role: "FINANCE_OFFICER", screenPaths: ["/admin/finance"], apiPermissions: [] }],
      ["/admin/finance"],
    ),
    false,
  );
  assert.equal(roleAllowedForScope("EXAMINATION_OFFICER", "/finance/balances"), false);
  assert.equal(
    roleAllowedForAnyScope(["EXAMINATION_OFFICER", "FINANCE_OFFICER"], "/finance/balances"),
    true,
  );
  assert.equal(roleAllowedForAnyScope(["COUNSELLOR"], "/finance/balances"), false);
});

test("registrars and finance roles see their full assigned sidebar categories", () => {
  const groups = groupNavLinks("admin", mergeNavLinks(adminLinks, A18_LINKS));
  const allowedCount = (category: string, role: string) =>
    groups
      .find((group) => group.label === category)!
      .links.filter((link) => canAccessPath(role, link.to)).length;
  const categorySize = (category: string) =>
    groups.find((group) => group.label === category)!.links.length;

  assert.equal(allowedCount("Admissions & Registry", "REGISTRAR"), categorySize("Admissions & Registry"));
  assert.equal(allowedCount("Finance & Assets", "FINANCE_OFFICER"), categorySize("Finance & Assets"));
  assert.equal(allowedCount("Finance & Assets", "ACCOUNTANT"), categorySize("Finance & Assets"));
  assert.equal(canAccessPath("FINANCE_OFFICER", "/admin/exec-budget"), true);
  assert.doesNotThrow(() => assertBudgetAccess({ id: "finance-user", role: "FINANCE_OFFICER" }));
  assert.doesNotThrow(() => assertBudgetAccess({ id: "accountant-user", role: "ACCOUNTANT" }));
  assert.throws(() => assertBudgetAccess({ id: "counsellor-user", role: "COUNSELLOR" }));
});

test("generated admin pages are restricted to explicit effective roles", () => {
  assert.equal(canSeeFeaturePage("admin", "FINANCE_OFFICER", "finance-more"), false);
  assert.equal(canSeeFeaturePage("admin", "COUNSELLOR", "wellbeing"), true);
  assert.equal(canSeeFeaturePage("admin", "COUNSELLOR", "security-controls"), false);
  assert.equal(
    canSeeFeaturePage("student", "STUDENT", "library", [], [], ["/admin/f/library"]),
    false,
  );
  assert.equal(
    canSeeFeaturePage(
      "admin",
      "COUNSELLOR",
      "privacy",
      ["COUNSELLOR", "AUDITOR"],
      [{ role: "AUDITOR", screenPaths: ["/admin/f/privacy"], apiPermissions: [] }],
    ),
    true,
  );
  assert.equal(
    canSeeFeaturePage(
      "admin",
      "COUNSELLOR",
      "security-controls",
      ["COUNSELLOR", "ICT_ADMIN"],
      [{ role: "ICT_ADMIN", screenPaths: ["/admin/f/security-controls"], apiPermissions: [] }],
    ),
    true,
  );
  assert.ok(featurePagePathsForRole("admin", "QA_OFFICER").includes("/admin/f/quality-assurance"));
  assert.ok(!featurePagePathsForRole("admin", "FINANCE_OFFICER").includes("/admin/f/finance-more"));
  assert.ok(featurePagePathsForRole("admin", "ICT_ADMIN").includes("/admin/f/finance-more"));
});

test("persistent and temporary user grants respect revocation and expiry", () => {
  const now = new Date("2027-12-14T12:00:00.000Z");
  const grants = [
    { role: "FINANCE_OFFICER", expiresAt: null, revokedAt: null },
    {
      role: "QA_OFFICER",
      expiresAt: new Date("2027-12-15T12:00:00.000Z"),
      revokedAt: null,
    },
    {
      role: "REGISTRAR",
      expiresAt: new Date("2027-12-13T12:00:00.000Z"),
      revokedAt: null,
    },
    { role: "TRAINER", expiresAt: null, revokedAt: now },
  ];
  assert.deepEqual(effectiveRoleNames("EXAMINATION_OFFICER", grants, now), [
    "EXAMINATION_OFFICER",
    "FINANCE_OFFICER",
    "QA_OFFICER",
  ]);
  assert.equal(firstAuthorizedGrantRole(["QA_OFFICER"], grants, now), "QA_OFFICER");
  assert.equal(firstAuthorizedGrantRole(["REGISTRAR", "TRAINER"], grants, now), null);
  const scopedGrant = [
    {
      role: "FINANCE_OFFICER",
      expiresAt: null,
      revokedAt: null,
      apiPermissions: ["POST:/api/finance/{id}/balance-adjustments"],
    },
  ];
  const operation = "POST:/api/finance/{id}/balance-adjustments";
  assert.equal(firstAuthorizedGrantRole(["FINANCE_OFFICER"], scopedGrant, now, operation), "FINANCE_OFFICER");
  assert.equal(firstAuthorizedGrantRole(["FINANCE_OFFICER"], scopedGrant, now, "GET:/api/finance/{id}/balance-adjustments"), null);
  assert.equal(firstAuthorizedGrantRole(["FINANCE_OFFICER"], scopedGrant, now, "POST:/api/users"), null);
});

test("API access keys identify one contract route and match its path parameters", () => {
  assert.equal(
    apiPermissionKey("GET", "/api/users/role-grant-targets?take=5"),
    "GET:/api/users/role-grant-targets",
  );
  assert.equal(
    apiPermissionKey("GET", "/api/users/user-123/role-grants/"),
    "GET:/api/users/{id}/role-grants",
  );
  assert.equal(apiPermissionKey("POST", "/api/users/user-123/role-grants/unknown"), null);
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
