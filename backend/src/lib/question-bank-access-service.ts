// A33 QBN030 — question bank access permissions: per-unit view / author / review grants for named staff on top of the role defaults; canAuthorInUnit is wired into question creation.
import { prisma } from "./prisma.js";
import { accessGrantProblem, levelAllows } from "./a33-qbn-rules.js";
import { audit, fail } from "./a33-kit.js";
import { taughtUnitIds } from "./curriculum-coverage-db.js";

export async function grantBankAccess(
  unitId: string,
  userId: string,
  level: string,
  actorId: string,
) {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
  if (!u || !(await prisma.unit.findUnique({ where: { id: unitId }, select: { id: true } })))
    return fail(404, "User or unit not found.");
  const bad = accessGrantProblem({ level, granteeRole: u.role });
  if (bad) fail(400, bad);
  const live = await prisma.questionBankAccess.findFirst({
    where: { unitId, userId, level, revokedAt: null },
    select: { id: true },
  });
  if (live) fail(409, "That access is already granted.");
  const row = await prisma.questionBankAccess.create({
    data: { unitId, userId, level, grantedById: actorId },
  });
  await audit(actorId, "BANK_ACCESS_GRANTED", "QuestionBankAccess", row.id, { level });
  return row;
}
export async function revokeBankAccess(id: string, actorId: string) {
  const r = await prisma.questionBankAccess.findUnique({ where: { id } });
  if (!r || r.revokedAt) return fail(404, "Active grant not found.");
  await audit(actorId, "BANK_ACCESS_REVOKED", "QuestionBankAccess", id);
  return prisma.questionBankAccess.update({ where: { id }, data: { revokedAt: new Date() } });
}
export const listBankAccess = (unitId: string) =>
  prisma.questionBankAccess.findMany({
    where: { unitId, revokedAt: null },
    orderBy: { createdAt: "desc" },
  });
export async function hasBankAccess(
  userId: string,
  unitId: string,
  need: "view" | "author" | "review",
) {
  return (
    await prisma.questionBankAccess.findMany({ where: { unitId, userId, revokedAt: null } })
  ).some((g) => levelAllows(g.level, need));
}
/** Role default (examination officer, super admin, the unit's trainer) or an explicit author grant. */
export async function canAuthorInUnit(
  actor: { id: string; role: string },
  unitId: string,
): Promise<boolean> {
  if (actor.role === "EXAMINATION_OFFICER" || actor.role === "SUPER_ADMIN") return true;
  if (actor.role === "TRAINER" && (await taughtUnitIds(actor.id)).has(unitId)) return true;
  return hasBankAccess(actor.id, unitId, "author");
}
