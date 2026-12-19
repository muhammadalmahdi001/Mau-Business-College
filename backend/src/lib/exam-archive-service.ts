// A33 EXM048 — archive a finished assessment: freeze a checksummed summary (versions, results, incidents, absences), optionally under legal hold. Refuses while holds or incidents are open.
import { prisma } from "./prisma.js";
import { archiveProblem, snapshotChecksum } from "./a33-registry-rules.js";
import { audit, fail } from "./a33-kit.js";

export async function archiveAssessment(
  assessmentId: string,
  legalHoldUntil: Date | null,
  actorId: string,
) {
  const a = await prisma.assessment.findUnique({
    where: { id: assessmentId },
    select: { title: true, courseId: true, totalMarks: true, resultsPublished: true },
  });
  if (!a) return fail(404, "Assessment not found.");
  const [already, openHolds, openIncidents] = await Promise.all([
    prisma.examArchive.findUnique({ where: { assessmentId }, select: { id: true } }),
    prisma.examResultHold.count({ where: { assessmentId, status: "active" } }),
    prisma.examIncident.count({
      where: { assessmentId, status: { in: ["open", "investigating"] } },
    }),
  ]);
  const bad = archiveProblem(
    {
      alreadyArchived: !!already,
      openHolds,
      openIncidents,
      resultsPublished: a.resultsPublished,
      legalHoldUntil,
    },
    new Date(),
  );
  if (bad) fail(409, bad);
  const [versions, subs, incidents, absences] = await Promise.all([
    prisma.examPaperVersion.findMany({
      where: { assessmentId },
      select: { version: true, status: true, contentHash: true },
    }),
    prisma.submission.findMany({ where: { assessmentId }, select: { score: true } }),
    prisma.examIncident.count({ where: { assessmentId } }),
    prisma.examAbsence.count({ where: { assessmentId } }),
  ]);
  const scores = subs.map((s) => s.score).filter((x): x is number => x !== null);
  const summary = {
    title: a.title,
    courseId: a.courseId,
    totalMarks: a.totalMarks,
    versions,
    candidates: subs.length,
    marked: scores.length,
    mean: scores.length
      ? Math.round((scores.reduce((x, y) => x + y, 0) / scores.length) * 100) / 100
      : null,
    incidents,
    absences,
    archivedAt: new Date().toISOString(),
  };
  const row = await prisma.examArchive.create({
    data: {
      assessmentId,
      summary: summary as unknown as object,
      checksum: snapshotChecksum(summary),
      legalHoldUntil,
      archivedById: actorId,
    },
  });
  await audit(actorId, "EXAM_ARCHIVED", "ExamArchive", row.id);
  return row;
}
export async function verifyArchive(assessmentId: string) {
  const r = await prisma.examArchive.findUnique({ where: { assessmentId } });
  if (!r) return fail(404, "This assessment is not archived.");
  return {
    intact: snapshotChecksum(r.summary) === r.checksum,
    checksum: r.checksum,
    legalHoldUntil: r.legalHoldUntil,
  };
}
export const listArchives = () =>
  prisma.examArchive.findMany({ orderBy: { createdAt: "desc" }, take: 200 });
