// A36 FIL006 — college-wide file storage allowance. The ICT office sets one ceiling; uploads are refused once the store would pass it, and the status shows how close it is.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { quotaRuleProblem } from "./a36-fil-rules.js";
import { globalUsage, quotaStatus } from "./file-quota-core.js";
import { FILE_ADMIN, type Actor } from "./file-core.js";
export async function setGlobalQuota(actor: Actor, maxMb: number) {
  if (!FILE_ADMIN.includes(actor.role))
    return fail(403, "Only the ICT office can set the college allowance.");
  const bad = quotaRuleProblem("global", null, maxMb);
  if (bad) return fail(400, bad);
  const cur = await prisma.fileQuotaRule.findFirst({ where: { scope: "global" } });
  const row = cur
    ? await prisma.fileQuotaRule.update({
        where: { id: cur.id },
        data: { maxMb, updatedById: actor.id, updatedAt: new Date() },
      })
    : await prisma.fileQuotaRule.create({
        data: { scope: "global", maxMb, updatedById: actor.id },
      });
  await audit(actor.id, "FILE_QUOTA_GLOBAL_SET", "FileQuotaRule", row.id, { maxMb });
  return row;
}
export async function clearGlobalQuota(actor: Actor) {
  if (!FILE_ADMIN.includes(actor.role)) return fail(403, "Only the ICT office can do this.");
  const r = await prisma.fileQuotaRule.deleteMany({ where: { scope: "global" } });
  await audit(actor.id, "FILE_QUOTA_GLOBAL_CLEARED", "FileQuotaRule", "global");
  return { removed: r.count };
}
export async function globalQuotaStatus() {
  const r = await prisma.fileQuotaRule.findFirst({ where: { scope: "global" } });
  return quotaStatus(r?.maxMb ?? null, await globalUsage());
}
