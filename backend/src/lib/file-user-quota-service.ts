// A36 FIL007 — per-user file allowance. A default for everyone (no user id) plus overrides for named people; a learner or trainer can see how much of theirs is used.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { quotaRuleProblem, pickRules } from "./a36-fil-rules.js";
import { rulesOf, userUsage, quotaStatus } from "./file-quota-core.js";
import { FILE_ADMIN, type Actor } from "./file-core.js";
export async function setUserQuota(actor: Actor, userId: string | null, maxMb: number) {
  if (!FILE_ADMIN.includes(actor.role))
    return fail(403, "Only the ICT office can set user allowances.");
  const bad = quotaRuleProblem("user", userId, maxMb);
  if (bad) return fail(400, bad);
  if (userId && !(await prisma.user.findUnique({ where: { id: userId }, select: { id: true } })))
    return fail(404, "User not found.");
  const cur = await prisma.fileQuotaRule.findFirst({ where: { scope: "user", scopeId: userId } });
  const row = cur
    ? await prisma.fileQuotaRule.update({
        where: { id: cur.id },
        data: { maxMb, updatedById: actor.id, updatedAt: new Date() },
      })
    : await prisma.fileQuotaRule.create({
        data: { scope: "user", scopeId: userId, maxMb, updatedById: actor.id },
      });
  await audit(actor.id, "FILE_QUOTA_USER_SET", "FileQuotaRule", row.id, { userId, maxMb });
  return row;
}
export async function clearUserQuota(actor: Actor, userId: string | null) {
  if (!FILE_ADMIN.includes(actor.role)) return fail(403, "Only the ICT office can do this.");
  const r = await prisma.fileQuotaRule.deleteMany({ where: { scope: "user", scopeId: userId } });
  await audit(actor.id, "FILE_QUOTA_USER_CLEARED", "FileQuotaRule", userId ?? "default");
  return { removed: r.count };
}
export async function userQuotaStatus(actor: Actor, userId?: string) {
  const target =
    userId && userId !== actor.id
      ? FILE_ADMIN.includes(actor.role)
        ? userId
        : fail(403, "You can only see your own allowance.")
      : actor.id;
  const rule = pickRules(await rulesOf(), target, null).user;
  return { userId: target, ...quotaStatus(rule?.maxMb ?? null, await userUsage(target)) };
}
export const listUserQuotas = async (actor: Actor) =>
  FILE_ADMIN.includes(actor.role)
    ? prisma.fileQuotaRule.findMany({
        where: { scope: "user" },
        orderBy: { updatedAt: "desc" },
        take: 200,
      })
    : fail(403, "Only the ICT office can list allowances.");
