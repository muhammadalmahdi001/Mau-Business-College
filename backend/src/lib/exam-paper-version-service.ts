// A33 EXM011 — paper version control: immutable snapshots of an assessment's questions and marks, two-person approval, diff between versions, and an export that consumes an approved export request.
import { coverageBlock } from "./exam-coverage-validation-service.js"; // A33 QBN035
import { prisma } from "./prisma.js";
import {
  diffPapers,
  paperHash,
  versionApproveProblem,
  type PaperSnapshot,
} from "./a33-registry-rules.js";
import { audit, fail } from "./a33-kit.js";
import { consumeExport } from "./exam-export-control-service.js";
import { logExamAccess } from "./exam-access-log-service.js";

async function snapshotOf(assessmentId: string): Promise<PaperSnapshot> {
  const a = await prisma.assessment.findUnique({
    where: { id: assessmentId },
    select: {
      title: true,
      totalMarks: true,
      durationMinutes: true,
      questionLinks: {
        select: {
          questionId: true,
          marks: true,
          order: true,
          question: { select: { marks: true } },
        },
        orderBy: { order: "asc" },
      },
    },
  });
  if (!a) return fail(404, "Assessment not found.");
  return {
    title: a.title,
    totalMarks: a.totalMarks,
    durationMinutes: a.durationMinutes,
    questions: a.questionLinks.map((l) => ({
      id: l.questionId,
      marks: l.marks ?? l.question.marks ?? 0,
    })),
  };
}
export async function createPaperVersion(
  assessmentId: string,
  label: string | null,
  actorId: string,
) {
  const snap = await snapshotOf(assessmentId);
  if (!snap.questions.length) fail(409, "The paper has no questions yet.");
  const hash = paperHash(snap);
  const latest = await prisma.examPaperVersion.findFirst({
    where: { assessmentId },
    orderBy: { version: "desc" },
  });
  if (latest && latest.contentHash === hash)
    fail(409, `Nothing has changed since version ${latest.version}.`);
  const row = await prisma.examPaperVersion.create({
    data: {
      assessmentId,
      version: (latest?.version ?? 0) + 1,
      label: label?.trim() || null,
      contentHash: hash,
      snapshot: snap as unknown as object,
      createdById: actorId,
    },
  });
  await logExamAccess({
    assessmentId,
    userId: actorId,
    kind: "paper_version_created",
    detail: `v${row.version}`,
  });
  await audit(actorId, "EXAM_PAPER_VERSION_CREATED", "ExamPaperVersion", row.id);
  return row;
}
export async function approvePaperVersion(id: string, actorId: string) {
  const v = await prisma.examPaperVersion.findUnique({ where: { id } });
  if (!v) return fail(404, "Version not found.");
  const bad = versionApproveProblem(v, actorId);
  if (bad) fail(409, bad);
  const cur = await snapshotOf(v.assessmentId);
  if (paperHash(cur) !== v.contentHash)
    fail(409, "The paper changed after this version was taken; take a new version.");
  const uncovered = await coverageBlock(v.assessmentId);
  if (uncovered) fail(409, uncovered); // A33 QBN035
  await prisma.examPaperVersion.updateMany({
    where: { assessmentId: v.assessmentId, status: "approved" },
    data: { status: "superseded" },
  });
  await audit(actorId, "EXAM_PAPER_VERSION_APPROVED", "ExamPaperVersion", id);
  return prisma.examPaperVersion.update({
    where: { id },
    data: { status: "approved", approvedById: actorId, approvedAt: new Date() },
  });
}
export async function withdrawPaperVersion(id: string, actorId: string) {
  const v = await prisma.examPaperVersion.findUnique({ where: { id }, select: { status: true } });
  if (!v) return fail(404, "Version not found.");
  if (v.status === "withdrawn") fail(409, "Already withdrawn.");
  await audit(actorId, "EXAM_PAPER_VERSION_WITHDRAWN", "ExamPaperVersion", id);
  return prisma.examPaperVersion.update({ where: { id }, data: { status: "withdrawn" } });
}
export const listPaperVersions = (assessmentId: string) =>
  prisma.examPaperVersion.findMany({
    where: { assessmentId },
    orderBy: { version: "desc" },
    select: {
      id: true,
      version: true,
      label: true,
      status: true,
      contentHash: true,
      createdById: true,
      approvedById: true,
      approvedAt: true,
      createdAt: true,
    },
  });
export async function comparePaperVersions(aId: string, bId: string) {
  const [a, b] = await Promise.all([
    prisma.examPaperVersion.findUnique({ where: { id: aId } }),
    prisma.examPaperVersion.findUnique({ where: { id: bId } }),
  ]);
  if (!a || !b || a.assessmentId !== b.assessmentId)
    return fail(404, "Both versions must exist on the same assessment.");
  return {
    from: a.version,
    to: b.version,
    ...diffPapers(a.snapshot as unknown as PaperSnapshot, b.snapshot as unknown as PaperSnapshot),
  };
}
/** The paper export the A32 export control was waiting for: an approved, unused export request is consumed and the approved version is returned. */
export async function exportApprovedPaper(
  assessmentId: string,
  exportRequestId: string,
  userId: string,
) {
  const req = await prisma.examExportRequest.findUnique({
    where: { id: exportRequestId },
    select: { assessmentId: true },
  });
  if (!req || req.assessmentId !== assessmentId)
    fail(404, "That export request is for a different assessment.");
  const v = await prisma.examPaperVersion.findFirst({
    where: { assessmentId, status: "approved" },
    orderBy: { version: "desc" },
  });
  if (!v) fail(409, "No approved paper version exists to export.");
  await consumeExport(exportRequestId, userId);
  return { version: v!.version, hash: v!.contentHash, paper: v!.snapshot };
}
