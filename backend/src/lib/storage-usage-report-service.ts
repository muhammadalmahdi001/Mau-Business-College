// A36 FIL028 — storage usage reporting: totals by file type and category, the 20 biggest users and courses, space wasted by duplicates, recovery-bin size, and the three allowance statuses. Admins see everything; a trainer sees their own courses; anyone can see their own use.
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import {
  summariseUsage,
  humanSize,
  groupDuplicates,
  wastedBytes,
  type UsageRow,
} from "./a36-fil-rules.js";
import { FILE_OVERSIGHT, type Actor } from "./file-core.js";
import { globalQuotaStatus } from "./file-global-quota-service.js";
import { userQuotaStatus } from "./file-user-quota-service.js";
const rowsFor = async (where: object): Promise<UsageRow[]> => {
  const assets = await prisma.mediaAsset.findMany({
    where,
    select: { id: true, ownerUserId: true, courseId: true, kind: true, sizeBytes: true },
    take: 50_000,
  });
  const cat = new Map(
    (
      await prisma.fileMeta.findMany({
        where: { assetId: { in: assets.map((a) => a.id) } },
        select: { assetId: true, category: true },
      })
    ).map((m) => [m.assetId, m.category]),
  );
  return assets.map((a) => ({
    ownerUserId: a.ownerUserId,
    courseId: a.courseId,
    kind: a.kind,
    sizeBytes: a.sizeBytes,
    category: cat.get(a.id) ?? "other",
  }));
};
export async function collegeUsageReport(actor: Actor) {
  if (!FILE_OVERSIGHT.includes(actor.role))
    return fail(403, "Only administrators and oversight staff can see college-wide usage.");
  const s = summariseUsage(await rowsFor({}), 20);
  const bin = await prisma.fileMeta.findMany({
    where: { deletedAt: { not: null } },
    select: { assetId: true },
    take: 5000,
  });
  const binBytes = bin.length
    ? ((
        await prisma.mediaAsset.aggregate({
          where: { id: { in: bin.map((b) => b.assetId) } },
          _sum: { sizeBytes: true },
        })
      )._sum.sizeBytes ?? 0)
    : 0;
  const dupRows = await prisma.mediaAsset.findMany({
    where: { sha256: { not: null } },
    select: { sha256: true, sizeBytes: true },
    take: 20_000,
  });
  const dup = wastedBytes(groupDuplicates(dupRows));
  return {
    ...s,
    totalHuman: humanSize(s.totalBytes),
    recoveryBinBytes: binBytes,
    duplicateWasteBytes: dup,
    allowance: await globalQuotaStatus(),
  };
}
export async function courseUsageReport(actor: Actor, courseId: string) {
  const { canTeachCourse } = await import("./course-access.js");
  if (!FILE_OVERSIGHT.includes(actor.role) && !(await canTeachCourse(actor, courseId)))
    return fail(403, "You don't teach this course.");
  const s = summariseUsage(await rowsFor({ courseId }), 20);
  return { courseId, ...s, totalHuman: humanSize(s.totalBytes) };
}
export async function myUsageReport(actor: Actor) {
  const s = summariseUsage(await rowsFor({ ownerUserId: actor.id }), 20);
  return {
    files: s.files,
    totalHuman: humanSize(s.totalBytes),
    byKind: s.byKind,
    byCategory: s.byCategory,
    allowance: await userQuotaStatus(actor),
  };
}
