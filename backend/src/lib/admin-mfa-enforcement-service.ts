// A36 SEC052 — administrative MFA enforcement. The ICT office switches enforcement on with a grace period; privileged roles (super admin, ICT, principal, registrar, HR, finance, auditor) without two-step sign-in are reminded during the grace period, and after it the login route gives them a set-up-only step instead of a session (they enrol with a 6-digit code and receive their recovery codes, then sign in normally). A report lists who is still without it. The set-up step in the sign-in page could not be exercised in a browser here.
import { prisma } from "./prisma.js";
import { audit, fail, notify } from "./a35-kit.js";
import { PRIVILEGED } from "./access-review-rules.js";
import { challengeProblem, enforcementProblem, graceLeftDays, sha256 } from "./a36-iam-rules.js";
import {
  mfaEnforcement,
  readSetting,
  writeSetting,
  mintToken,
  openSession,
} from "./iam-signin-core.js";
import { beginSetup, confirmSetup } from "./mfa-totp-service.js";
export async function setEnforcement(
  actor: { id: string; role: string },
  enforced: boolean,
  graceDays: number,
  now = new Date(),
) {
  if (!["SUPER_ADMIN", "ICT_ADMIN"].includes(actor.role))
    return fail(403, "Only the ICT office can change this.");
  const bad = enforcementProblem(graceDays);
  if (bad) return fail(400, bad);
  const cur = await mfaEnforcement();
  await writeSetting(
    "iam.adminMfa",
    {
      enforced,
      graceDays,
      startedAt: enforced
        ? (cur.enforced && cur.startedAt ? cur.startedAt : now).toISOString()
        : null,
    },
    actor.id,
  );
  await audit(actor.id, "IAM_ADMIN_MFA_ENFORCEMENT", "SystemSetting", "iam.adminMfa", {
    enforced,
    graceDays,
  });
  return enforcementStatus(now);
}
export async function enforcementStatus(now = new Date()) {
  const e = await mfaEnforcement();
  return {
    enforced: e.enforced,
    graceDays: e.graceDays,
    startedAt: e.startedAt,
    graceDaysLeft: e.enforced ? graceLeftDays(e, now) : null,
  };
}
export async function withoutMfa(actor: { role: string }) {
  if (!["SUPER_ADMIN", "ICT_ADMIN", "AUDITOR", "PRINCIPAL"].includes(actor.role))
    return fail(403, "Not allowed.");
  const users = await prisma.user.findMany({
    where: { isActive: true, role: { in: [...PRIVILEGED] as never[] } },
    select: { id: true, email: true, role: true },
    take: 500,
  });
  const on = new Set(
    (
      await prisma.userMfa.findMany({
        where: { userId: { in: users.map((u) => u.id) }, confirmedAt: { not: null } },
        select: { userId: true },
      })
    ).map((m) => m.userId),
  );
  const missing = users.filter((u) => !on.has(u.id));
  return { privilegedAccounts: users.length, withMfa: users.length - missing.length, missing };
}
export async function remindMissing(actor: { id: string; role: string }) {
  const r = await withoutMfa(actor);
  const e = await enforcementStatus();
  for (const u of r.missing)
    await notify(
      u.id,
      "Turn on two-step sign-in",
      e.enforced
        ? `Administrator accounts need two-step sign-in. ${e.graceDaysLeft} day(s) left before you are asked to set it up at sign-in.`
        : "Please turn on two-step sign-in under your security settings.",
    );
  return { reminded: r.missing.length };
}
async function setupChallenge(token: string, now: Date) {
  const c = await prisma.mfaChallenge.findUnique({ where: { tokenHash: sha256(token) } });
  if (!c || c.kind !== "setup") return fail(400, "Sign in again.");
  const bad = challengeProblem(c, now);
  if (bad) return fail(400, bad);
  return c;
}
export async function beginForcedSetup(challenge: string, now = new Date()) {
  const c = await setupChallenge(challenge, now);
  const u = (await prisma.user.findUnique({ where: { id: c.userId }, select: { email: true } }))!;
  return beginSetup(c.userId, u.email);
}
export async function finishForcedSetup(
  challenge: string,
  code: string,
  ip?: string | null,
  ua?: string | null,
  now = new Date(),
) {
  const c = await setupChallenge(challenge, now);
  let out;
  try {
    out = await confirmSetup(c.userId, code, now.getTime());
  } catch (e) {
    await prisma.mfaChallenge.update({ where: { id: c.id }, data: { attempts: { increment: 1 } } });
    throw e;
  }
  await prisma.mfaChallenge.update({ where: { id: c.id }, data: { usedAt: now } });
  const u = (await prisma.user.findUnique({ where: { id: c.userId } }))!;
  const sid = await openSession(u.id, ip, ua, now);
  return { ...out, token: mintToken(u, sid, u.mustChangePassword), role: u.role };
}
export const _readGrace = () => readSetting("iam.adminMfa", null);
