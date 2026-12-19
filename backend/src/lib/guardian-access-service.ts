// A38 PRV026 — guardian access restrictions. A guardian is an observer-role account linked to one learner for named scopes only (attendance, grades, fees, timetable, conduct). The learner must have
// allowed guardian sharing (PRV007); counselling, medical, support-ticket and disciplinary-note records are never shareable. The registry verifies the link (a second person, not its creator);
// links expire, can be revoked by the learner or registry, and every check is one function: `may(guardian, learner, scope)`.
import { prisma } from "./prisma.js";
import { audit, fail, notify } from "./a35-kit.js";
import { DAY, GUARDIAN_SCOPES, guardianMay, guardianProblem } from "./a38-prv-rules.js";
import { mine as settings } from "./student-privacy-setting-service.js";
const OFFICE = ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL"];
export async function link(
  actor: { id: string; role: string },
  o: {
    studentUserId: string;
    guardianUserId: string;
    relationship: string;
    scopes: string[];
    days: number;
  },
) {
  if (!OFFICE.includes(actor.role)) return fail(403, "Not allowed.");
  const [g, s, set] = await Promise.all([
    prisma.user.findUnique({ where: { id: o.guardianUserId }, select: { role: true } }),
    prisma.student.findUnique({ where: { userId: o.studentUserId }, select: { id: true } }),
    settings(o.studentUserId),
  ]);
  if (!g) return fail(404, "Guardian account not found.");
  if (!s) return fail(404, "Learner not found.");
  const bad =
    guardianProblem({
      scopes: o.scopes,
      relationship: o.relationship,
      studentIsAdult: true,
      learnerConsented: set.shareWithGuardian,
      guardianRole: g.role,
    }) ?? (o.days < 1 || o.days > 365 ? "A link lasts 1 to 365 days." : null);
  if (bad) return fail(400, bad);
  if (
    await prisma.guardianLink.findFirst({
      where: { studentUserId: o.studentUserId, guardianUserId: o.guardianUserId, revokedAt: null },
    })
  )
    return fail(409, "Already linked.");
  const row = await prisma.guardianLink.create({
    data: {
      studentUserId: o.studentUserId,
      guardianUserId: o.guardianUserId,
      relationship: o.relationship.trim(),
      scopes: o.scopes as never,
      expiresAt: new Date(Date.now() + o.days * DAY),
      createdById: actor.id,
    },
  });
  await notify(
    o.studentUserId,
    "A guardian link was proposed",
    "It only starts once the registry verifies it. You can revoke it any time in your privacy settings.",
  );
  await audit(actor.id, "PRIVACY_GUARDIAN_LINKED", "GuardianLink", row.id, { scopes: o.scopes });
  return row;
}
export async function verify(actor: { id: string; role: string }, id: string, now = new Date()) {
  if (!OFFICE.includes(actor.role)) return fail(403, "Not allowed.");
  const l = await prisma.guardianLink.findUnique({ where: { id } });
  if (!l || l.revokedAt) return fail(404, "No active link.");
  if (l.createdById === actor.id) return fail(403, "A second person must verify the link.");
  if (l.verifiedAt) return fail(409, "Already verified.");
  if (!(await settings(l.studentUserId)).shareWithGuardian)
    return fail(409, "The learner has not allowed guardian sharing.");
  await prisma.guardianLink.update({ where: { id }, data: { verifiedAt: now } });
  await audit(actor.id, "PRIVACY_GUARDIAN_VERIFIED", "GuardianLink", id);
  return { id, verified: true };
}
export async function revoke(actor: { id: string; role: string }, id: string, now = new Date()) {
  const l = await prisma.guardianLink.findUnique({ where: { id } });
  if (!l) return fail(404, "No such link.");
  if (l.studentUserId !== actor.id && !OFFICE.includes(actor.role))
    return fail(403, "Not allowed.");
  await prisma.guardianLink.update({ where: { id }, data: { revokedAt: now } });
  await audit(actor.id, "PRIVACY_GUARDIAN_REVOKED", "GuardianLink", id);
  return { id, revoked: true };
}
export async function may(
  guardianUserId: string,
  studentUserId: string,
  scope: string,
  now = new Date(),
) {
  if (!GUARDIAN_SCOPES.includes(scope)) return false;
  const ls = await prisma.guardianLink.findMany({
    where: { guardianUserId, studentUserId },
    take: 5,
  });
  return ls.some((l) =>
    guardianMay(
      {
        scopes: l.scopes as string[],
        verifiedAt: l.verifiedAt,
        expiresAt: l.expiresAt,
        revokedAt: l.revokedAt,
      },
      scope,
      now,
    ),
  );
}
export const forLearner = (userId: string) =>
  prisma.guardianLink.findMany({
    where: { studentUserId: userId },
    orderBy: { createdAt: "desc" },
    take: 20,
  });
export const forGuardian = async (userId: string, now = new Date()) =>
  (
    await prisma.guardianLink.findMany({
      where: { guardianUserId: userId, revokedAt: null },
      take: 20,
    })
  )
    .filter((l) => l.verifiedAt && (!l.expiresAt || l.expiresAt > now))
    .map((l) => ({
      studentUserId: l.studentUserId,
      relationship: l.relationship,
      scopes: l.scopes,
    }));
