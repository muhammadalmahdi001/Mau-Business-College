// A33 CBA033 — evidence retention controls: a retention period per programme and legal holds on single items; a run removes files and links from old evidence that is not held and logs the count.
import { prisma } from "./prisma.js";
import { evidenceRetentionDue, holdProblem, retentionMonthsProblem } from "./a33-cba-rules.js";
import { audit, fail } from "./a33-kit.js";

export async function setProgrammeRetention(
  programmeId: string,
  retainMonths: number,
  actorId: string,
) {
  const bad = retentionMonthsProblem(retainMonths);
  if (bad) fail(400, bad);
  if (!(await prisma.programme.findUnique({ where: { id: programmeId }, select: { id: true } })))
    fail(404, "Programme not found.");
  const row = await prisma.evidenceRetentionPolicy.upsert({
    where: { programmeId },
    create: { programmeId, retainMonths, setById: actorId },
    update: { retainMonths, setById: actorId, updatedAt: new Date() },
  });
  await audit(actorId, "EVIDENCE_RETENTION_SET", "EvidenceRetentionPolicy", row.id, {
    retainMonths,
  });
  return row;
}
export async function placeHold(evidenceId: string, reason: string, actorId: string) {
  if (
    !(await prisma.competencyEvidence.findUnique({
      where: { id: evidenceId },
      select: { id: true },
    }))
  )
    return fail(404, "Evidence not found.");
  const bad = holdProblem({
    reason,
    alreadyHeld: !!(await prisma.evidenceHold.findFirst({
      where: { evidenceId, releasedAt: null },
      select: { id: true },
    })),
  });
  if (bad) fail(409, bad);
  const row = await prisma.evidenceHold.create({
    data: { evidenceId, reason: reason.trim(), placedById: actorId },
  });
  await audit(actorId, "EVIDENCE_HOLD_PLACED", "EvidenceHold", row.id);
  return row;
}
export async function releaseHold(id: string, actorId: string) {
  const h = await prisma.evidenceHold.findUnique({ where: { id } });
  if (!h || h.releasedAt) return fail(404, "Active hold not found.");
  await audit(actorId, "EVIDENCE_HOLD_RELEASED", "EvidenceHold", id);
  return prisma.evidenceHold.update({ where: { id }, data: { releasedAt: new Date() } });
}
export async function runEvidenceRetention(programmeId: string, dryRun: boolean, actorId: string) {
  const p = await prisma.evidenceRetentionPolicy.findUnique({ where: { programmeId } });
  if (!p) return fail(404, "This programme has no retention policy.");
  const now = new Date();
  const items = await prisma.competencyEvidence.findMany({
    where: {
      competency: { programmeId },
      submittedAt: { lt: new Date(now.getTime() - 36 * 30 * 86_400_000) },
      OR: [{ fileAssetIds: { isEmpty: false } }, { evidenceUrl: { not: null } }],
    },
    select: { id: true, submittedAt: true },
    take: 5000,
  });
  const held = new Set(
    (
      await prisma.evidenceHold.findMany({
        where: { evidenceId: { in: items.map((i) => i.id) }, releasedAt: null },
        select: { evidenceId: true },
      })
    ).map((h) => h.evidenceId),
  );
  const due = items.filter((i) =>
    evidenceRetentionDue(i.submittedAt, p.retainMonths, now, held.has(i.id)),
  );
  if (!dryRun && due.length)
    await prisma.competencyEvidence.updateMany({
      where: { id: { in: due.map((d) => d.id) } },
      data: {
        fileAssetIds: [],
        evidenceUrl: null,
        description: "[removed under the retention policy]",
      },
    });
  await audit(
    actorId,
    dryRun ? "EVIDENCE_RETENTION_DRY_RUN" : "EVIDENCE_RETENTION_APPLIED",
    "EvidenceRetentionPolicy",
    p.id,
    { affected: due.length, held: held.size },
  );
  return { affected: due.length, heldBack: held.size, dryRun };
}
export const listHolds = (evidenceId?: string) =>
  prisma.evidenceHold.findMany({
    where: { releasedAt: null, ...(evidenceId ? { evidenceId } : {}) },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
