// A32 GRD024 — grade import in two steps: upload a CSV for a validated preview, then apply the batch (all rows, or only the valid ones).
import { prisma } from "./prisma.js";
import {
  importCommitProblem,
  parseGradeCsv,
  validateImportRows,
  type ImportRow,
} from "./grade-ops-rules.js";
import { assessmentGate } from "./grade-lock.js";

const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};

export async function previewImport(
  assessmentId: string,
  csv: string,
  actor: { id: string; role: string },
) {
  const gate = await assessmentGate({ id: actor.id, role: actor.role }, assessmentId);
  if (!gate.ok) return fail(gate.status, gate.message);
  const a = await prisma.assessment.findUnique({
    where: { id: assessmentId },
    select: {
      totalMarks: true,
      courseId: true,
      resultsApprovedAt: true,
      course: { select: { unitId: true } },
    },
  });
  if (!a) return fail(404, "Assessment not found.");
  const parsed = parseGradeCsv(csv);
  if (parsed.problem) fail(400, parsed.problem);
  const enrol = await prisma.enrollment.findMany({
    where: { unitId: a.course.unitId, status: { not: "withdrawn" } },
    select: { student: { select: { studentNumber: true, userId: true } } },
    take: 5000,
  });
  const graded = await prisma.submission.findMany({
    where: { assessmentId, score: { not: null } },
    select: { studentUserId: true },
    take: 5000,
  });
  const gradedSet = new Set(graded.map((g) => g.studentUserId));
  const { ok, errors } = validateImportRows(parsed.rows, {
    totalMarks: a.totalMarks,
    enrolled: new Set(enrol.map((e) => e.student.studentNumber)),
    alreadyGraded: new Set(
      enrol.filter((e) => gradedSet.has(e.student.userId)).map((e) => e.student.studentNumber),
    ),
    resultsApproved: !!a.resultsApprovedAt,
  });
  const batch = await prisma.gradeImportBatch.create({
    data: {
      assessmentId,
      uploadedById: actor.id,
      rowCount: parsed.rows.length,
      okCount: ok.length,
      errorCount: errors.length,
      rows: ok as unknown as object,
      errors: errors as unknown as object,
    },
  });
  await prisma.auditLog.create({
    data: {
      userId: actor.id,
      action: "GRADE_IMPORT_PREVIEWED",
      entityType: "GradeImportBatch",
      entityId: batch.id,
      metadata: { rows: parsed.rows.length, errors: errors.length },
    },
  });
  return {
    id: batch.id,
    rowCount: batch.rowCount,
    okCount: batch.okCount,
    errorCount: batch.errorCount,
    errors: errors.slice(0, 100),
  };
}
export async function commitImport(
  batchId: string,
  allowPartial: boolean,
  actor: { id: string; role: string },
) {
  const b = await prisma.gradeImportBatch.findUnique({ where: { id: batchId } });
  if (!b) return fail(404, "Import not found.");
  const bad = importCommitProblem(b, allowPartial);
  if (bad) fail(409, bad);
  const gate = await assessmentGate({ id: actor.id, role: actor.role }, b.assessmentId);
  if (!gate.ok) return fail(gate.status, gate.message);
  const rows = b.rows as unknown as ImportRow[];
  const students = await prisma.student.findMany({
    where: { studentNumber: { in: rows.map((r) => r.studentNumber) } },
    select: { studentNumber: true, userId: true },
  });
  const uid = new Map(students.map((s) => [s.studentNumber, s.userId]));
  let applied = 0;
  for (const r of rows) {
    const userId = uid.get(r.studentNumber);
    if (!userId || r.score === null) continue;
    const existing = await prisma.submission.findFirst({
      where: { assessmentId: b.assessmentId, studentUserId: userId },
      orderBy: { submittedAt: "desc" },
      select: { id: true },
    });
    const data = {
      score: r.score,
      feedback: r.feedback,
      gradedById: actor.id,
      gradedAt: new Date(),
    };
    if (existing) await prisma.submission.update({ where: { id: existing.id }, data });
    else
      await prisma.submission.create({
        data: {
          ...data,
          assessmentId: b.assessmentId,
          studentUserId: userId,
          textAnswer: "(marks imported — no submission on the platform)",
        },
      });
    applied++;
  }
  await prisma.gradeImportBatch.update({
    where: { id: batchId },
    data: { status: "committed", committedAt: new Date() },
  });
  await prisma.auditLog.create({
    data: {
      userId: actor.id,
      action: "GRADE_IMPORT_APPLIED",
      entityType: "GradeImportBatch",
      entityId: batchId,
      metadata: { applied },
    },
  });
  return { applied, skippedWithErrors: b.errorCount };
}
export async function listImports(assessmentId?: string) {
  return prisma.gradeImportBatch.findMany({
    where: assessmentId ? { assessmentId } : {},
    select: {
      id: true,
      assessmentId: true,
      status: true,
      rowCount: true,
      okCount: true,
      errorCount: true,
      createdAt: true,
      committedAt: true,
    },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
}
