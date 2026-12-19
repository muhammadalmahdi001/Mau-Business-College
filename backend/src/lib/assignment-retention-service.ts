// A33 ASN055 — assignment retention policies: per course or per assignment, work older than N months is anonymised (text and files removed, marks kept) unless a legal hold applies. Dry-run first; every run is logged.
import { prisma } from "./prisma.js";
import { isDueForRetention, retentionCutoff, retentionProblem } from "./a33-assignment-rules.js";
import { audit, fail } from "./a33-kit.js";

export async function setRetentionPolicy(
  input: {
    courseId?: string | null;
    assignmentId?: string | null;
    retainMonths: number;
    action: string;
    legalHold?: boolean;
  },
  actorId: string,
) {
  const bad = retentionProblem({
    retainMonths: input.retainMonths,
    action: input.action,
    hasCourse: !!input.courseId,
    hasAssignment: !!input.assignmentId,
  });
  if (bad) fail(400, bad);
  const where = input.courseId
    ? { courseId: input.courseId }
    : { assignmentId: input.assignmentId! };
  const existing = await prisma.assignmentRetentionPolicy.findFirst({ where });
  const data = {
    retainMonths: input.retainMonths,
    action: input.action,
    legalHold: input.legalHold ?? false,
    setById: actorId,
    updatedAt: new Date(),
  };
  const row = existing
    ? await prisma.assignmentRetentionPolicy.update({ where: { id: existing.id }, data })
    : await prisma.assignmentRetentionPolicy.create({ data: { ...where, ...data } });
  await audit(actorId, "ASSIGNMENT_RETENTION_SET", "AssignmentRetentionPolicy", row.id, data);
  return row;
}
export const listRetentionPolicies = () =>
  prisma.assignmentRetentionPolicy.findMany({ orderBy: { updatedAt: "desc" }, take: 200 });
export async function runRetention(policyId: string, dryRun: boolean, actorId: string) {
  const p = await prisma.assignmentRetentionPolicy.findUnique({ where: { id: policyId } });
  if (!p) return fail(404, "Policy not found.");
  if (p.legalHold) fail(409, "A legal hold is set on this policy; nothing can be removed.");
  const now = new Date();
  const ids = p.assignmentId
    ? [p.assignmentId]
    : (
        await prisma.assignment.findMany({ where: { courseId: p.courseId! }, select: { id: true } })
      ).map((a) => a.id);
  const due = (
    await prisma.submission.findMany({
      where: {
        assignmentId: { in: ids },
        submittedAt: { lt: retentionCutoff(p.retainMonths, now) },
        NOT: { textAnswer: "[removed under the retention policy]" },
      },
      select: { id: true, submittedAt: true },
      take: 5000,
    })
  ).filter((s) => isDueForRetention(s.submittedAt, p.retainMonths, now, p.legalHold));
  if (!dryRun && due.length)
    await prisma.submission.updateMany({
      where: { id: { in: due.map((d) => d.id) } },
      data: {
        textAnswer: "[removed under the retention policy]",
        fileUrl: null,
        fileAssetIds: [],
        feedbackAssetIds: [],
        annotations: undefined,
        ...(p.action === "anonymise" ? { similarityNote: null } : {}),
      },
    });
  const run = await prisma.assignmentRetentionRun.create({
    data: { policyId, affected: due.length, dryRun, ranById: actorId },
  });
  await audit(
    actorId,
    dryRun ? "ASSIGNMENT_RETENTION_DRY_RUN" : "ASSIGNMENT_RETENTION_APPLIED",
    "AssignmentRetentionPolicy",
    policyId,
    { affected: due.length },
  );
  return { runId: run.id, affected: due.length, dryRun };
}
export const retentionRuns = (policyId: string) =>
  prisma.assignmentRetentionRun.findMany({
    where: { policyId },
    orderBy: { ranAt: "desc" },
    take: 30,
  });
