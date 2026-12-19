import test from "node:test";
import assert from "node:assert/strict";
import * as R from "../src/lib/a37-iam-rules.ts";
import { roleAllowedForScope } from "../src/lib/role-scope-rules.ts";
const now = new Date("2027-01-20T09:00:00Z");
const DAY = 86_400_000;
test("IAM005/IAM007: course managers and assessors", () => {
  assert.equal(R.isCourseManager({ role: "TRAINER", managedCourses: 0 }), false);
  assert.equal(R.isCourseManager({ role: "TRAINER", managedCourses: 2 }), true);
  assert.equal(R.isCourseManager({ role: "DEPARTMENT_HEAD", managedCourses: 0 }), true);
  assert.equal(
    R.isAssessor({ role: "TRAINER", gradedSubmissions: 0, moderatedAssessments: 0 }),
    false,
  );
  assert.equal(
    R.isAssessor({ role: "TRAINER", gradedSubmissions: 5, moderatedAssessments: 0 }),
    true,
  );
  assert.equal(
    R.isAssessor({ role: "EXTERNAL_EXAMINER", gradedSubmissions: 0, moderatedAssessments: 0 }),
    true,
  );
  const p: R.StaffMfaPolicy = {
    courseManagers: true,
    assessors: false,
    graceDays: 14,
    startedAt: new Date(now.getTime() - 3 * DAY),
  };
  assert.equal(
    R.staffMfaGate(p, { courseManager: true, assessor: false, mfaConfirmed: false }, now),
    "grace",
  );
  assert.equal(
    R.staffMfaGate(
      p,
      { courseManager: true, assessor: false, mfaConfirmed: false },
      new Date(now.getTime() + 20 * DAY),
    ),
    "setup_required",
  );
  assert.equal(
    R.staffMfaGate(
      p,
      { courseManager: false, assessor: true, mfaConfirmed: false },
      new Date(now.getTime() + 20 * DAY),
    ),
    "ok",
  ); // assessors switch is off
  assert.equal(
    R.staffMfaGate(
      p,
      { courseManager: true, assessor: false, mfaConfirmed: true },
      new Date(now.getTime() + 20 * DAY),
    ),
    "ok",
  );
  assert.match(R.staffMfaPolicyProblem({ graceDays: 120 })!, /0 to 90/);
  assert.equal(R.staffMfaPolicyProblem({ graceDays: 7 }), null);
});
test("IAM016/IAM017: reset and recovery hardening", () => {
  assert.equal(R.resetIpProblem(9), null);
  assert.match(R.resetIpProblem(10)!, /Too many/);
  assert.equal(R.resetNeedsSecondFactor({ mfaConfirmed: true }), true);
  assert.equal(R.resetNeedsSecondFactor({ mfaConfirmed: false }), false);
  assert.match(R.resetBlockedByRecovery(1)!, /support recovery/);
  assert.equal(R.resetBlockedByRecovery(0), null);
  assert.equal(R.resetEmailStale(new Date(now.getTime() - DAY), now), true);
  assert.equal(R.resetEmailStale(now, new Date(now.getTime() - DAY)), false);
  assert.equal(R.resetEmailStale(now, null), false);
  assert.equal(R.recoveryWatchActive(new Date(now.getTime() - 3_600_000), now), true);
  assert.equal(R.recoveryWatchActive(new Date(now.getTime() - 4 * DAY), now), false);
  assert.equal(R.recoveryWatchActive(null, now), false);
  assert.deepEqual(R.recoveryContacts({ email: "a@b.org", phone: "+2547" }), ["a@b.org", "+2547"]);
});
test("IAM010: invitations", () => {
  const ok = {
    email: "x@y.org",
    role: "OBSERVER",
    inviterRole: "REGISTRAR",
    accountExists: false,
    openInvites: 0,
  };
  assert.equal(R.invitationProblem(ok), null);
  assert.match(R.invitationProblem({ ...ok, role: "TRAINER" })!, /cannot invite/);
  assert.match(
    R.invitationProblem({ ...ok, inviterRole: "HR_OFFICER", role: "SUPER_ADMIN" })!,
    /Only a super/,
  );
  assert.match(R.invitationProblem({ ...ok, accountExists: true })!, /already exists/);
  assert.match(R.invitationProblem({ ...ok, openInvites: 1 })!, /open invitation/);
  assert.match(R.invitationProblem({ ...ok, email: "nope" })!, /valid/);
  assert.equal(R.invitationProblem({ ...ok, inviterRole: "SUPER_ADMIN", role: "PRINCIPAL" }), null);
  assert.equal(R.inviteExpiry(now).getTime(), now.getTime() + 7 * DAY);
  assert.match(
    R.acceptProblem(
      { expiresAt: new Date(now.getTime() - 1), acceptedAt: null, revokedAt: null },
      now,
    )!,
    /expired/,
  );
  assert.match(
    R.acceptProblem(
      { expiresAt: new Date(now.getTime() + 1), acceptedAt: now, revokedAt: null },
      now,
    )!,
    /already/,
  );
  assert.match(
    R.acceptProblem(
      { expiresAt: new Date(now.getTime() + 1), acceptedAt: null, revokedAt: now },
      now,
    )!,
    /withdrawn/,
  );
  assert.notEqual(R.hashToken("a"), "a");
  assert.ok(R.newToken().length >= 40);
});
test("IAM009: observer scope", () => {
  assert.equal(R.observerPathAllowed("GET", "/observer/course/x"), true);
  assert.equal(R.observerPathAllowed("GET", "/registry-iam37/observer/my-grants"), true);
  assert.equal(R.observerPathAllowed("GET", "/registry-iam37/invitations"), false);
  assert.equal(R.observerPathAllowed("POST", "/registry-iam37/observers/grants"), false);
  assert.equal(R.observerPathAllowed("GET", "/students"), false);
  assert.equal(R.observerPathAllowed("POST", "/observer/course/x"), false);
  assert.equal(R.observerPathAllowed("POST", "/auth/logout"), true);
  assert.equal(R.observerPathAllowed("DELETE", "/auth/logout"), true);
  assert.equal(R.observerPathAllowed("GET", "/auth/me"), true);
  assert.equal(R.observerPathAllowed("GET", "/observerx"), false);
  assert.equal(roleAllowedForScope("OBSERVER", "/finance"), false);
  assert.match(
    R.observerGrantProblem({ scope: "course", expiresAt: new Date(now.getTime() + DAY) }, now)!,
    /Choose the course/,
  );
  assert.match(
    R.observerGrantProblem(
      { scope: "student", studentId: "s", expiresAt: new Date(now.getTime() + 400 * DAY) },
      now,
    )!,
    /365/,
  );
  assert.equal(
    R.observerGrantProblem(
      { scope: "student", studentId: "s", expiresAt: new Date(now.getTime() + 30 * DAY) },
      now,
    ),
    null,
  );
  assert.match(R.observerGrantProblem({ scope: "x", expiresAt: now }, now)!, /Scope/);
  assert.equal(
    R.grantActive({ expiresAt: new Date(now.getTime() + 1), revokedAt: null }, now),
    true,
  );
  assert.equal(
    R.grantActive({ expiresAt: new Date(now.getTime() + 1), revokedAt: now }, now),
    false,
  );
});
test("IAM044: onboarding and offboarding lists", () => {
  assert.ok(R.onboardingChecklist("TRAINER").some((t) => t.key === "licence"));
  assert.ok(R.onboardingChecklist("REGISTRAR").some((t) => t.key === "enrol_mfa"));
  assert.ok(!R.onboardingChecklist("STUDENT").some((t) => t.key === "enrol_mfa"));
  const off = R.offboardingChecklist("PRINCIPAL", { activeCourses: 2, openTickets: 1 }).map(
    (t) => t.key,
  );
  assert.deepEqual(off, [
    "end_sessions",
    "archive_account",
    "return_assets",
    "reassign_courses",
    "reassign_tickets",
    "review_access",
  ]);
  assert.equal(R.checklistComplete([{ status: "done" }, { status: "skipped" }]), true);
  assert.equal(R.checklistComplete([{ status: "open" }]), false);
  assert.equal(R.checklistComplete([]), false);
  assert.deepEqual(
    R.offboardingBlockers([
      { key: "reassign_courses", status: "open" },
      { key: "return_assets", status: "open" },
    ]),
    ["reassign_courses"],
  );
  assert.match(
    R.offboardingStartProblem({
      actorId: "a",
      targetId: "a",
      targetRole: "TRAINER",
      activeSuperAdmins: 2,
    })!,
    /yourself/,
  );
  assert.match(
    R.offboardingStartProblem({
      actorId: "a",
      targetId: "b",
      targetRole: "SUPER_ADMIN",
      activeSuperAdmins: 1,
    })!,
    /last/,
  );
  assert.equal(
    R.offboardingStartProblem({
      actorId: "a",
      targetId: "b",
      targetRole: "TRAINER",
      activeSuperAdmins: 1,
    }),
    null,
  );
});
test("IAM028: proof-of-work challenge", () => {
  assert.equal(R.challengeRequired({ recentFailures: 2, enabled: true }), false);
  assert.equal(R.challengeRequired({ recentFailures: 3, enabled: true }), true);
  assert.equal(R.challengeRequired({ recentFailures: 9, enabled: false }), false);
  assert.equal(R.powDifficulty(3), 14);
  assert.equal(R.powDifficulty(5), 18);
  assert.equal(R.powDifficulty(99), 22);
  const sol = R.solvePow("nonce123", 12)!;
  assert.ok(sol);
  assert.equal(R.powValid("nonce123", sol, 12), true);
  assert.equal(R.powValid("nonce124", sol, 12), false);
  assert.equal(R.powValid("nonce123", "bad value!", 12), false);
  const c = {
    expiresAt: new Date(now.getTime() + 1000),
    solvedAt: null,
    nonce: "nonce123",
    difficulty: 12,
  };
  assert.equal(R.powProblem(c, sol, now), null);
  assert.match(R.powProblem({ ...c, solvedAt: now }, sol, now)!, /already used/);
  assert.match(
    R.powProblem({ ...c, expiresAt: new Date(now.getTime() - 1) }, sol, now)!,
    /expired/,
  );
});
test("IAM029: logout fan-out", () => {
  const body = R.logoutPayload("u1", "s1", now);
  assert.deepEqual(JSON.parse(body), {
    event: "user.logout",
    userId: "u1",
    sid: "s1",
    at: now.toISOString(),
  });
  assert.match(R.signLogout(body, "k"), /^sha256=[0-9a-f]{64}$/);
  assert.notEqual(R.signLogout(body, "k"), R.signLogout(body, "k2"));
  assert.equal(R.logoutRetryDelayMs(1), 30_000);
  assert.equal(R.logoutRetryDelayMs(3), 120_000);
  assert.equal(R.logoutRetryDelayMs(30), 3_600_000);
  assert.equal(
    R.logoutTargetProblem({
      name: "Moodle",
      url: "https://moodle.example.org/logout",
      secretEnv: "MOODLE_LOGOUT_SECRET",
    }),
    null,
  );
  assert.match(R.logoutTargetProblem({ name: "M", url: "https://x", secretEnv: "A_B_C" })!, /name/);
  assert.match(
    R.logoutTargetProblem({ name: "Moodle", url: "http://x.org", secretEnv: "A_B_C" })!,
    /https/,
  );
  assert.match(
    R.logoutTargetProblem({ name: "Moodle", url: "https://localhost/x", secretEnv: "A_B_C" })!,
    /public/,
  );
  assert.match(
    R.logoutTargetProblem({ name: "Moodle", url: "https://x.org", secretEnv: "supersecretvalue" })!,
    /environment variable/,
  );
});
test("IAM019/IAM035: OIDC checks", () => {
  const idp: R.Idp = {
    issuer: "https://idp.example.org",
    clientId: "cid",
    authUrl: "https://idp.example.org/auth",
    scopes: ["openid", "email"],
    allowedDomains: ["college.ac.ke"],
    roleMap: { staff: "TRAINER", admins: "SUPER_ADMIN" },
    autoProvision: true,
    defaultRole: "OBSERVER",
  };
  const claims = {
    iss: idp.issuer,
    aud: "cid",
    exp: 2000,
    nonce: "n1",
    email: "a@college.ac.ke",
    email_verified: true,
    sub: "s",
  };
  assert.equal(R.claimsProblem(claims, idp, "n1", 1000), null);
  assert.match(R.claimsProblem({ ...claims, iss: "https://evil" }, idp, "n1", 1000)!, /issuer/);
  assert.match(R.claimsProblem({ ...claims, aud: ["x"] }, idp, "n1", 1000)!, /not issued/);
  assert.match(R.claimsProblem({ ...claims, exp: 900 }, idp, "n1", 1000)!, /expired/);
  assert.match(R.claimsProblem(claims, idp, "other", 1000)!, /matched/);
  assert.match(R.claimsProblem({ ...claims, email_verified: false }, idp, "n1", 1000)!, /verified/);
  assert.match(R.claimsProblem({ ...claims, email: "a@gmail.com" }, idp, "n1", 1000)!, /domain/);
  assert.equal(R.mapRole(["staff"], idp), "TRAINER");
  assert.equal(R.mapRole(["admins"], idp), "OBSERVER");
  assert.equal(R.mapRole(undefined, idp), "OBSERVER");
  const v = R.newPkceVerifier();
  const u = new URL(
    R.buildAuthUrl(idp, { redirectUri: "https://app/cb", state: "st", nonce: "n1", verifier: v }),
  );
  assert.equal(u.searchParams.get("code_challenge_method"), "S256");
  assert.equal(u.searchParams.get("code_challenge"), R.pkceChallenge(v));
  assert.equal(u.searchParams.get("scope"), "openid email");
  assert.equal(u.searchParams.get("state"), "st");
  assert.equal(R.domainAllowed("x@Any.org", []), true);
  assert.equal(R.domainAllowed("x@a.org", ["@A.org"]), true);
  assert.equal(
    R.idpProblem({
      name: "College",
      issuer: "https://i.org",
      clientId: "c",
      authUrl: "https://i.org/a",
      tokenUrl: "https://i.org/t",
      clientSecretEnv: "IDP_SECRET",
      defaultRole: "OBSERVER",
    }),
    null,
  );
  assert.match(
    R.idpProblem({
      name: "College",
      issuer: "http://i.org",
      clientId: "c",
      authUrl: "https://i.org/a",
      tokenUrl: "https://i.org/t",
      clientSecretEnv: "IDP_SECRET",
      defaultRole: "OBSERVER",
    })!,
    /https/,
  );
  assert.match(
    R.idpProblem({
      name: "College",
      issuer: "https://i.org",
      clientId: "c",
      authUrl: "https://i.org/a",
      tokenUrl: "https://i.org/t",
      clientSecretEnv: "IDP_SECRET",
      defaultRole: "SUPER_ADMIN",
    })!,
    /low-privilege/,
  );
  assert.match(R.stateProblem({ expiresAt: now, usedAt: null }, now)!, /expired/);
  assert.match(
    R.stateProblem({ expiresAt: new Date(now.getTime() + 1), usedAt: now }, now)!,
    /already/,
  );
});
