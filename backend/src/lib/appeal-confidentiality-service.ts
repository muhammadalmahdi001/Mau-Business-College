// A40 APL015 — appeal confidentiality. Sensitive appeals (harassment, medical, misconduct) can be marked confidential with a reason: only the appellant, the assigned reviewers, the registrar, the examination office, the principal and the super admin can see the content; everyone else sees a redacted row. `redactList` is applied to the appeal list route.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import {
  CONFIDENTIAL_VIEW_ROLES,
  canViewConfidential,
  confidentialityProblem,
  redact,
} from "./a40-apl-rules.js";
type Actor = { id: string; role: string };
export async function mark(actor: Actor, appealId: string, reason: string) {
  if (!CONFIDENTIAL_VIEW_ROLES.includes(actor.role)) return fail(403, "Not allowed.");
  const bad = confidentialityProblem(reason);
  if (bad) return fail(400, bad);
  if (!(await prisma.appeal.findUnique({ where: { id: appealId }, select: { id: true } })))
    return fail(404, "Appeal not found.");
  const row = await prisma.appealConfidentiality.upsert({
    where: { appealId },
    create: { appealId, reason: reason.trim(), markedById: actor.id },
    update: { reason: reason.trim(), markedById: actor.id },
  });
  await audit(actor.id, "APPEAL_MARKED_CONFIDENTIAL", "Appeal", appealId, {});
  return row;
}
export async function lift(actor: Actor, appealId: string) {
  if (!["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL"].includes(actor.role))
    return fail(403, "Not allowed.");
  const r = await prisma.appealConfidentiality.deleteMany({ where: { appealId } });
  if (r.count) await audit(actor.id, "APPEAL_CONFIDENTIALITY_LIFTED", "Appeal", appealId, {});
  return { lifted: r.count > 0 };
}
export async function canSee(user: Actor, appealId: string) {
  const [a, conf, cases] = await Promise.all([
    prisma.appeal.findUnique({
      where: { id: appealId },
      select: { student: { select: { userId: true } } },
    }),
    prisma.appealConfidentiality.findUnique({ where: { appealId } }),
    prisma.appealCase.findMany({ where: { appealId }, select: { reviewerUserId: true }, take: 10 }),
  ]);
  if (!a) return false;
  if (!conf) return true;
  return canViewConfidential(user, {
    studentUserId: a.student.userId,
    reviewerIds: cases.map((c) => c.reviewerUserId),
  });
}
export async function redactList<T extends { id: string; student?: { userId?: string } | unknown }>(
  user: Actor,
  rows: T[],
): Promise<T[]> {
  if (!rows.length) return rows;
  const ids = rows.map((r) => r.id),
    [conf, cases] = await Promise.all([
      prisma.appealConfidentiality.findMany({
        where: { appealId: { in: ids } },
        select: { appealId: true },
      }),
      prisma.appealCase.findMany({
        where: { appealId: { in: ids } },
        select: { appealId: true, reviewerUserId: true },
      }),
    ]);
  const secret = new Set(conf.map((c) => c.appealId));
  if (!secret.size) return rows;
  return rows.map((r) => {
    if (!secret.has(r.id)) return r;
    const owner = (r.student as { userId?: string } | undefined)?.userId ?? "";
    return canViewConfidential(user, {
      studentUserId: owner,
      reviewerIds: cases.filter((c) => c.appealId === r.id).map((c) => c.reviewerUserId),
    })
      ? r
      : (redact(r as never) as T);
  });
}
export const flagged = async (actor: { role: string }) =>
  CONFIDENTIAL_VIEW_ROLES.includes(actor.role)
    ? await prisma.appealConfidentiality.findMany({
        orderBy: { createdAt: "desc" },
        take: 100,
        select: { appealId: true, createdAt: true },
      })
    : fail(403, "Not allowed.");
