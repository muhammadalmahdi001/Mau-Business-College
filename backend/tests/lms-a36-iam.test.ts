import test from "node:test";
import assert from "node:assert/strict";
import * as R from "../src/lib/a36-iam-rules.ts";

const now = new Date("2026-12-20T09:00:00Z");
const DAY = 86_400_000;
test("IAM013/014: e-mail link and phone code rules", () => {
  assert.equal(
    R.emailTokenProblem({ usedAt: null, expiresAt: new Date(now.getTime() + 1000) }, now),
    null,
  );
  assert.match(R.emailTokenProblem({ usedAt: now, expiresAt: now }, now)!, /already used/);
  assert.match(
    R.emailTokenProblem({ usedAt: null, expiresAt: new Date(now.getTime() - 1) }, now)!,
    /expired/,
  );
  assert.match(R.resendProblem(new Date(now.getTime() - 60_000), now)!, /Wait/);
  assert.equal(R.resendProblem(null, now), null);
  assert.equal(
    R.loginGate({ requireEmail: true, emailVerified: false, role: "STUDENT" }),
    "EMAIL_UNVERIFIED",
  );
  assert.equal(
    R.loginGate({ requireEmail: true, emailVerified: false, role: "SUPER_ADMIN" }),
    null,
  );
  assert.equal(R.loginGate({ requireEmail: false, emailVerified: false, role: "STUDENT" }), null);
  assert.equal(R.normaliseKePhone("0712 345 678"), "+254712345678");
  assert.equal(R.normaliseKePhone("+254112345678"), "+254112345678");
  assert.equal(R.normaliseKePhone("0812345678"), null);
  assert.equal(R.normaliseKePhone("12345"), null);
  assert.equal(R.newOtp().length, 6);
  assert.notEqual(R.otpHash("u1", "123456", "s"), R.otpHash("u2", "123456", "s"));
  assert.match(
    R.otpProblem({ expiresAt: new Date(now.getTime() - 1), attempts: 0, verifiedAt: null }, now)!,
    /expired/,
  );
  assert.match(
    R.otpProblem({ expiresAt: new Date(now.getTime() + 1e5), attempts: 5, verifiedAt: null }, now)!,
    /Too many/,
  );
  assert.equal(R.otpRequestProblem(4), null);
  assert.match(R.otpRequestProblem(5)!, /too many/);
});
test("IAM018: TOTP matches RFC 6238 vectors, replay refused, secrets sealed", () => {
  const secret = R.base32(Buffer.from("12345678901234567890"));
  assert.equal(R.totp(secret, 59_000, 30, 8), "94287082");
  assert.equal(R.totp(secret, 1_111_111_109_000, 30, 8), "07081804");
  assert.equal(R.totp(secret, 2_000_000_000_000, 30, 8), "69279037");
  const code = R.totp(secret, now.getTime());
  const step = R.verifyTotp(secret, code, now.getTime(), null)!;
  assert.ok(step > 0);
  assert.equal(R.verifyTotp(secret, code, now.getTime(), step), null);
  assert.ok(
    R.verifyTotp(secret, R.totp(secret, now.getTime() - 30_000), now.getTime(), null) !== null,
  );
  assert.equal(
    R.verifyTotp(secret, R.totp(secret, now.getTime() - 120_000), now.getTime(), null),
    null,
  );
  assert.equal(R.verifyTotp(secret, "12ab56", now.getTime(), null), null);
  const sealed = R.sealSecret(secret, "jwt-secret");
  assert.notEqual(sealed, secret);
  assert.equal(R.openSecret(sealed, "jwt-secret"), secret);
  assert.equal(R.openSecret(sealed, "other"), null);
  assert.match(
    R.otpauthUrl("Measur", "a@b.co", secret),
    /^otpauth:\/\/totp\/Measur:a%40b\.co\?secret=/,
  );
  const codes = R.newRecoveryCodes();
  assert.equal(codes.length, 8);
  const hashes = codes.map(R.sha256);
  const left = R.useRecoveryCode(hashes, codes[0].toLowerCase().replace("-", ""))!;
  assert.equal(left.length, 7);
  assert.equal(R.useRecoveryCode(left, codes[0]), null);
  assert.equal(R.useRecoveryCode(hashes, "nope"), null);
  assert.match(
    R.challengeProblem({ expiresAt: new Date(now.getTime() - 1), usedAt: null, attempts: 0 }, now)!,
    /expired/,
  );
  assert.match(
    R.challengeProblem(
      { expiresAt: new Date(now.getTime() + 1e5), usedAt: null, attempts: 5 },
      now,
    )!,
    /Too many/,
  );
  assert.equal(
    R.challengeProblem(
      { expiresAt: new Date(now.getTime() + 1e5), usedAt: null, attempts: 0 },
      now,
    ),
    null,
  );
});
test("SEC052: admin MFA enforcement gate", () => {
  const off = { enforced: false, graceDays: 14, startedAt: null },
    on = { enforced: true, graceDays: 14, startedAt: new Date(now.getTime() - 5 * DAY) },
    past = { enforced: true, graceDays: 14, startedAt: new Date(now.getTime() - 20 * DAY) };
  assert.equal(R.mfaGate(off, { role: "SUPER_ADMIN", mfaConfirmed: false }, now), "ok");
  assert.equal(R.mfaGate(on, { role: "STUDENT", mfaConfirmed: false }, now), "ok");
  assert.equal(R.mfaGate(on, { role: "SUPER_ADMIN", mfaConfirmed: false }, now), "grace");
  assert.equal(
    R.mfaGate(past, { role: "SUPER_ADMIN", mfaConfirmed: false }, now),
    "setup_required",
  );
  assert.equal(R.mfaGate(off, { role: "STUDENT", mfaConfirmed: true }, now), "code_required");
  assert.equal(R.graceLeftDays(on, now), 9);
  assert.equal(R.graceLeftDays(past, now), 0);
  assert.match(R.enforcementProblem(100)!, /0 to 90/);
  assert.equal(R.enforcementProblem(0), null);
});
test("IAM021/022: session limit keeps the newest", () => {
  const live = [1, 2, 3, 4, 5].map((i) => ({
    id: `s${i}`,
    lastSeenAt: new Date(now.getTime() - (6 - i) * 1000),
  }));
  assert.deepEqual(R.sessionsToRevoke(live, 5), ["s1"]);
  assert.deepEqual(R.sessionsToRevoke(live, 3), ["s1", "s2", "s3"]);
  assert.deepEqual(R.sessionsToRevoke(live.slice(0, 2), 5), []);
  assert.deepEqual(R.sessionsToRevoke(live, 1).length, 5);
  assert.match(R.maxSessionsProblem(0)!, /1 and 20/);
  assert.equal(R.maxSessionsProblem(5), null);
  assert.equal(
    R.sessionLive({ revokedAt: null, expiresAt: new Date(now.getTime() + 1) }, now),
    true,
  );
  assert.equal(
    R.sessionLive({ revokedAt: now, expiresAt: new Date(now.getTime() + 1) }, now),
    false,
  );
  assert.match(R.revokeProblem(null, "u")!, /not found/);
  assert.match(R.revokeProblem({ userId: "other", revokedAt: null }, "u")!, /not found/);
  assert.match(R.revokeProblem({ userId: "u", revokedAt: now }, "u")!, /already/);
  assert.equal(R.revokeProblem({ userId: "u", revokedAt: null }, "u"), null);
});
test("IAM036: temporary accounts", () => {
  assert.match(R.tempAccountProblem(new Date(now.getTime() - 1), now, "STUDENT")!, /future/);
  assert.match(R.tempAccountProblem(new Date(now.getTime() + 400 * DAY), now, "STUDENT")!, /year/);
  assert.match(
    R.tempAccountProblem(new Date(now.getTime() + DAY), now, "SUPER_ADMIN")!,
    /Privileged/,
  );
  assert.equal(R.tempAccountProblem(new Date(now.getTime() + 30 * DAY), now, "TRAINER"), null);
  const t = (d: number, w: Date | null = null, e: Date | null = null) => ({
    expiresAt: new Date(now.getTime() + d * DAY),
    warnedAt: w,
    expiredAt: e,
  });
  assert.equal(R.tempAction(t(10), now), "none");
  assert.equal(R.tempAction(t(2), now), "warn");
  assert.equal(R.tempAction(t(2, now), now), "none");
  assert.equal(R.tempAction(t(-1), now), "expire");
  assert.equal(R.tempAction(t(-1, null, now), now), "none");
  assert.match(
    R.extendProblem(3, new Date(now.getTime() + 9 * DAY), new Date(now.getTime() + 5 * DAY), now)!,
    /three times/,
  );
  assert.match(
    R.extendProblem(0, new Date(now.getTime() + 4 * DAY), new Date(now.getTime() + 5 * DAY), now)!,
    /later/,
  );
  assert.equal(
    R.extendProblem(1, new Date(now.getTime() + 9 * DAY), new Date(now.getTime() + 5 * DAY), now),
    null,
  );
});
test("IAM039/037: notices and password policy", () => {
  const s = { onNewDevice: true, onEveryLogin: false, onFailedAttempts: true };
  assert.equal(R.loginNoticeWanted(s, ["new_device"]), true);
  assert.equal(R.loginNoticeWanted(s, []), false);
  assert.equal(R.loginNoticeWanted({ ...s, onEveryLogin: true }, []), true);
  assert.equal(R.loginNoticeWanted({ ...s, onNewDevice: false }, ["new_device"]), false);
  assert.equal(R.failedNoticeWanted(s, 3), true);
  assert.equal(R.failedNoticeWanted(s, 2), false);
  assert.match(R.loginNoticeText(["new_device"], "1.2.3.4", "Chrome", now), /haven't seen/);
  assert.match(R.policyConfigProblem({ minLength: 5 })!, /8 to 64/);
  assert.equal(R.policyConfigProblem({ minLength: 12, minClasses: 3, maxAgeDays: 90 }), null);
  assert.deepEqual(R.mergePolicy({ minLength: 14, junk: 1, maxAgeDays: "x" }), {
    ...R.DEFAULT_POLICY,
    minLength: 14,
  });
  assert.equal(R.passwordExpired(new Date(now.getTime() - 100 * DAY), 90, now), true);
  assert.equal(R.passwordExpired(new Date(now.getTime() - 100 * DAY), 0, now), false);
});
test("IAM031/032: archive guard and duplicates", () => {
  const base = {
    actorId: "a",
    targetId: "t",
    targetRole: "STUDENT",
    activeSuperAdmins: 2,
    alreadyArchived: false,
    reason: "Left the college",
  };
  assert.equal(R.archiveProblem(base), null);
  assert.match(R.archiveProblem({ ...base, reason: "x" })!, /reason/);
  assert.match(R.archiveProblem({ ...base, targetId: "a" })!, /own/);
  assert.match(R.archiveProblem({ ...base, alreadyArchived: true })!, /already/);
  assert.match(
    R.archiveProblem({ ...base, targetRole: "SUPER_ADMIN", activeSuperAdmins: 1 })!,
    /last active super admin/,
  );
  assert.equal(R.lev("kitten", "sitting"), 3);
  assert.equal(R.nameSimilarity("John Kamau", "Kamau John"), 1);
  const a = { id: "1", email: "john.kamau@x.com", phone: "0712345678", name: "John Kamau" },
    b = { id: "2", email: "johnkamau2@y.com", phone: "+254712345678", name: "Kamau John" },
    c = { id: "3", email: "mary@x.com", phone: null, name: "Mary Wanjiru" };
  const ab = R.duplicateSignals(a, b);
  assert.ok(R.isLikelyDuplicate(ab.score));
  assert.ok(ab.reasons.includes("same phone number"));
  assert.equal(R.isPossibleDuplicate(R.duplicateSignals(a, c).score), false);
});
test("IAM041/042/045: delegation, recovery, visibility", () => {
  const ok = {
    delegatorRole: "ICT_ADMIN",
    delegatorId: "a",
    delegateId: "b",
    actions: ["unlock_account"],
    expiresAt: new Date(now.getTime() + DAY),
  };
  assert.equal(R.delegationProblem(ok, now), null);
  assert.match(R.delegationProblem({ ...ok, delegateId: "a" }, now)!, /yourself/);
  assert.match(R.delegationProblem({ ...ok, delegatorRole: "STUDENT" }, now)!, /administrators/i);
  assert.ok(R.delegationProblem({ ...ok, actions: ["delete_everything"] }, now));
  assert.ok(R.delegationProblem({ ...ok, expiresAt: new Date(now.getTime() - 1) }, now));
  const d = {
    revokedAt: null,
    expiresAt: new Date(now.getTime() + DAY),
    actions: ["unlock_account"],
  };
  assert.equal(R.delegationActive(d, "unlock_account", now), true);
  assert.equal(R.delegationActive(d, "reset_password", now), false);
  assert.equal(R.delegationActive({ ...d, revokedAt: now }, "unlock_account", now), false);
  assert.match(R.delegatedTargetProblem("SUPER_ADMIN", "t", "b")!, /privileged/i);
  assert.match(R.delegatedTargetProblem("STUDENT", "b", "b")!, /own/);
  assert.equal(R.delegatedTargetProblem("STUDENT", "t", "b"), null);
  const all = Object.fromEntries(R.RECOVERY_CHECKS.map((c) => [c, true]));
  assert.equal(
    R.recoveryRequestProblem({
      checks: all,
      reason: "Lost phone and e-mail access, came in person",
      targetRole: "STUDENT",
      openForTarget: 0,
    }),
    null,
  );
  assert.match(
    R.recoveryRequestProblem({
      checks: { ...all, id_document_seen: false },
      reason: "Lost phone and e-mail access, came in person",
      targetRole: "STUDENT",
      openForTarget: 0,
    })!,
    /identity check/,
  );
  assert.match(
    R.recoveryDecisionProblem({ status: "pending", requestedById: "x" }, "x", "REGISTRAR")!,
    /second person/,
  );
  assert.equal(
    R.recoveryDecisionProblem({ status: "pending", requestedById: "x" }, "y", "REGISTRAR"),
    null,
  );
  assert.match(
    R.recoveryDecisionProblem({ status: "completed", requestedById: "x" }, "y", "REGISTRAR")!,
    /already/,
  );
  assert.equal(R.recoveryExpired(new Date(now.getTime() - 25 * 3_600_000), now), true);
  const pw = R.tempPassword();
  assert.ok(
    pw.length >= 12 &&
      /[A-Z]/.test(pw) &&
      /[a-z]/.test(pw) &&
      /\d/.test(pw) &&
      /[!@#$%&*]/.test(pw),
  );
  const v = {
    level: "my_courses",
    showEmail: false,
    showPhone: false,
    showPhoto: true,
    showLastSeen: false,
  };
  assert.equal(R.visibleFields(v, { self: true, staff: false, sharesCourse: false }).email, true);
  assert.equal(R.visibleFields(v, { self: false, staff: false, sharesCourse: true }).name, true);
  assert.equal(R.visibleFields(v, { self: false, staff: false, sharesCourse: true }).email, false);
  assert.equal(R.visibleFields(v, { self: false, staff: false, sharesCourse: false }).name, true);
  assert.equal(R.visibleFields(v, { self: false, staff: false, sharesCourse: false }).photo, false);
  assert.equal(
    R.visibleFields({ ...v, level: "private" }, { self: false, staff: false, sharesCourse: true })
      .name,
    false,
  );
  assert.equal(
    R.visibleFields({ ...v, level: "private" }, { self: false, staff: true, sharesCourse: false })
      .email,
    true,
  );
  assert.match(R.visibilityProblem("secret")!, /one of/);
});
