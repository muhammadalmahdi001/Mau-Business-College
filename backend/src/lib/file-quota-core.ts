// A36 FIL006/007/008 — shared storage-usage maths and the single upload gate that the three quota services and the old upload routes use.
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import { quotaProblem, quotaStatus, type QuotaRule, type Usage } from "./a36-fil-rules.js";
const bytesOf = async (where: object) => {
  const ids = await prisma.mediaAsset.findMany({
    where,
    select: { id: true, sizeBytes: true },
    take: 50_000,
  });
  const live = ids.reduce((s, r) => s + r.sizeBytes, 0);
  const ver = ids.length
    ? await prisma.fileVersion.aggregate({
        where: { assetId: { in: ids.map((i) => i.id) } },
        _sum: { sizeBytes: true },
      })
    : { _sum: { sizeBytes: 0 } };
  return live + (ver._sum.sizeBytes ?? 0);
};
export const userUsage = (userId: string) => bytesOf({ ownerUserId: userId });
export const courseUsage = (courseId: string) => bytesOf({ courseId });
export async function globalUsage() {
  const a = await prisma.mediaAsset.aggregate({ _sum: { sizeBytes: true } });
  const v = await prisma.fileVersion.aggregate({ _sum: { sizeBytes: true } });
  return (a._sum.sizeBytes ?? 0) + (v._sum.sizeBytes ?? 0);
}
export const rulesOf = async (): Promise<QuotaRule[]> =>
  (await prisma.fileQuotaRule.findMany({ take: 5000 })).map((r) => ({
    scope: r.scope,
    scopeId: r.scopeId,
    maxMb: r.maxMb,
  }));
/** Called by every upload route BEFORE the bytes are streamed. Throws 413 with a readable reason when any allowance would be exceeded. */
export async function enforceUpload(
  userId: string,
  courseId: string | null,
  incomingBytes: number,
) {
  const rules = await rulesOf();
  if (!rules.length) return;
  const usage: Usage = {
    global: await globalUsage(),
    user: await userUsage(userId),
    course: courseId ? await courseUsage(courseId) : null,
  };
  const bad = quotaProblem(rules, usage, incomingBytes, userId, courseId);
  if (bad) fail(413, bad);
}
export { quotaStatus };
