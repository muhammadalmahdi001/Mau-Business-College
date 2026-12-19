// A31 CBA005 — simulated workplace assignments: create, submit, sign off (feeds competency evidence + record).
import { prisma } from "./prisma.js";
import { mayAssess } from "./curriculum-map-rules.js"; // A31 CMP017
import { logCompetencyStatus } from "./competency-status-history.js"; // A31 CMP019
import { assertScope, scopedIds } from "./access-scope-service.js"; // A31 ACL028
import {
  canSubmit,
  checkAssignment,
  checkSignOff,
  checkSubmission,
  isLate,
  levelAfterSignOff,
  studentView,
  type AssignmentInput,
} from "./workplace-assignment-rules.js";

const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};
const MANAGERS = new Set([
  "SUPER_ADMIN",
  "PROGRAMME_COORDINATOR",
  "DEPARTMENT_HEAD",
  "EXAMINATION_OFFICER",
]);

export async function createAssignment(input: AssignmentInput, actorId: string) {
  const bad = checkAssignment(input);
  if (bad) fail(400, bad);
  const c = await prisma.competency.findUnique({
    where: { id: input.competencyId },
    select: { id: true, programmeId: true },
  });
  if (!c) fail(400, "That competency does not exist.");
  await assertScope(actorId, "programme", c!.programmeId, "manage"); // A31 ACL004/028: scoped staff only act inside their programmes
  if (input.checklistAssessmentId) {
    const ch = await prisma.practicalChecklist.findUnique({
      where: { assessmentId: input.checklistAssessmentId },
      select: { competencyId: true },
    });
    if (!ch) fail(400, "That practical checklist does not exist.");
    if (ch!.competencyId && ch!.competencyId !== input.competencyId)
      fail(400, "That checklist assesses a different competency.");
  }
  return prisma.workplaceAssignment.create({
    data: {
      competencyId: input.competencyId,
      title: input.title.trim(),
      brief: input.brief.trim(),
      workplaceContext: input.workplaceContext?.trim() || null,
      dueAt: input.dueAt ?? null,
      checklistAssessmentId: input.checklistAssessmentId ?? null,
      simulationSessionRef: input.simulationSessionRef ?? null,
      createdById: actorId,
    },
  });
}

export async function listForStaff(actorId: string, role: string) {
  const limit = await scopedIds(actorId, "programme"); // A31 ACL028: row-level restriction
  const inScope = limit
    ? {
        competencyId: {
          in: (
            await prisma.competency.findMany({
              where: { programmeId: { in: limit } },
              select: { id: true },
            })
          ).map((c) => c.id),
        },
      }
    : {};
  const where = { ...(MANAGERS.has(role) ? {} : { createdById: actorId }), ...inScope };
  const rows = await prisma.workplaceAssignment.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  const waiting = await prisma.workplaceSubmission.groupBy({
    by: ["assignmentId"],
    where: { assignmentId: { in: rows.map((r) => r.id) }, status: "submitted" },
    _count: { _all: true },
  });
  const w = new Map(waiting.map((x) => [x.assignmentId, x._count._all]));
  return rows.map((r) => ({ ...r, waiting: w.get(r.id) ?? 0 }));
}

export async function submissionsFor(assignmentId: string, actorId: string, role: string) {
  const a = await prisma.workplaceAssignment.findUnique({ where: { id: assignmentId } });
  if (!a) fail(404, "Assignment not found.");
  if (!MANAGERS.has(role) && a!.createdById !== actorId) fail(403, "This is not your assignment.");
  const subs = await prisma.workplaceSubmission.findMany({
    where: { assignmentId },
    orderBy: { submittedAt: "desc" },
    take: 200,
  });
  const students = await prisma.student.findMany({
    where: { id: { in: [...new Set(subs.map((s) => s.studentId))] } },
    select: { id: true, fullName: true, studentNumber: true },
  });
  const m = new Map(students.map((s) => [s.id, s]));
  return subs.map((s) => ({
    ...s,
    studentName: m.get(s.studentId)?.fullName ?? "Unknown",
    studentNumber: m.get(s.studentId)?.studentNumber ?? "",
  }));
}

async function studentOf(userId: string) {
  const s = await prisma.student.findFirst({
    where: { userId },
    select: { id: true, programmeId: true },
  });
  if (!s) fail(403, "No student record for this account.");
  return s!;
}

export async function listForStudent(userId: string) {
  const st = await studentOf(userId);
  const comps = await prisma.competency.findMany({
    where: { programmeId: st.programmeId },
    select: { id: true },
  });
  const as = await prisma.workplaceAssignment.findMany({
    where: { competencyId: { in: comps.map((c) => c.id) }, isOpen: true },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  const subs = await prisma.workplaceSubmission.findMany({
    where: { studentId: st.id, assignmentId: { in: as.map((a) => a.id) } },
    orderBy: { attemptNo: "asc" },
  });
  return as.map((a) =>
    studentView(
      a,
      subs.filter((s) => s.assignmentId === a.id),
    ),
  );
}

export async function submit(
  userId: string,
  assignmentId: string,
  input: { narrative: string; evidenceUrl?: string | null; fileAssetIds?: string[] },
) {
  const st = await studentOf(userId);
  const a = await prisma.workplaceAssignment.findUnique({ where: { id: assignmentId } });
  if (!a || !a.isOpen) fail(404, "Assignment not found.");
  const comp = await prisma.competency.findFirst({
    where: { id: a!.competencyId, programmeId: st.programmeId },
    select: { id: true },
  });
  if (!comp) fail(403, "This assignment is not part of your programme.");
  const bad = checkSubmission(input);
  if (bad) fail(400, bad);
  const prior = await prisma.workplaceSubmission.findMany({
    where: { assignmentId, studentId: st.id },
    select: { status: true, attemptNo: true },
  });
  const no = canSubmit(prior);
  if (no) fail(409, no);
  const now = new Date();
  return prisma.workplaceSubmission.create({
    data: {
      assignmentId,
      studentId: st.id,
      attemptNo: prior.length ? Math.max(...prior.map((p) => p.attemptNo)) + 1 : 1,
      narrative: input.narrative.trim(),
      evidenceUrl: input.evidenceUrl?.trim() || null,
      fileAssetIds: input.fileAssetIds ?? [],
      late: isLate(a!.dueAt, now),
    },
  });
}

export async function signOff(
  submissionId: string,
  input: { outcome: string; feedback: string },
  assessorId: string,
  role: string,
) {
  const sub = await prisma.workplaceSubmission.findUnique({ where: { id: submissionId } });
  if (!sub) fail(404, "Submission not found.");
  const a = await prisma.workplaceAssignment.findUnique({ where: { id: sub!.assignmentId } });
  if (!a) fail(404, "Assignment not found.");
  if (!MANAGERS.has(role) && a!.createdById !== assessorId)
    fail(403, "Only the assignment's assessor can sign this off.");
  const named = (
    await prisma.competencyAssessor.findMany({
      where: { competencyId: a!.competencyId },
      select: { userId: true },
    })
  ).map((x) => x.userId);
  if (!mayAssess(named, assessorId, MANAGERS.has(role)))
    fail(403, "You are not an assigned assessor for this competency."); // A31 CMP017
  const comp = await prisma.competency.findUnique({
    where: { id: a!.competencyId },
    select: { programmeId: true },
  });
  if (comp) await assertScope(assessorId, "programme", comp.programmeId, "grade"); // A31 ACL004/007
  const bad = checkSignOff(input.outcome, input.feedback, sub!.status);
  if (bad) fail(409, bad);
  return prisma.$transaction(async (tx) => {
    let evidenceId: string | null = null;
    if (input.outcome === "competent") {
      const ev = await tx.competencyEvidence.create({
        data: {
          studentId: sub!.studentId,
          competencyId: a!.competencyId,
          description: `Workplace assignment: ${a!.title}. ${sub!.narrative}`.slice(0, 2000),
          evidenceUrl: sub!.evidenceUrl,
          fileAssetIds: sub!.fileAssetIds,
          status: "accepted",
          reviewedById: assessorId,
          reviewedAt: new Date(),
          reviewNote: input.feedback,
        },
      });
      evidenceId = ev.id;
      const rec = await tx.competencyRecord.findFirst({
        where: { studentId: sub!.studentId, competencyId: a!.competencyId },
      });
      await logCompetencyStatus(tx, {
        studentId: sub!.studentId,
        competencyId: a!.competencyId,
        from: rec?.level,
        to: rec ? levelAfterSignOff(rec.level) : "competent",
        by: assessorId,
        reason: "Workplace assignment signed off",
      }); // A31 CMP019
      if (rec)
        await tx.competencyRecord.update({
          where: { id: rec.id },
          data: {
            level: levelAfterSignOff(rec.level),
            trainerVerifiedById: assessorId,
            achievedAt: rec.achievedAt ?? new Date(),
          },
        });
      else
        await tx.competencyRecord.create({
          data: {
            studentId: sub!.studentId,
            competencyId: a!.competencyId,
            level: "competent",
            evidenceSummary: `Workplace assignment: ${a!.title}`,
            trainerVerifiedById: assessorId,
            achievedAt: new Date(),
          },
        });
    }
    const row = await tx.workplaceSubmission.update({
      where: { id: submissionId },
      data: {
        status: input.outcome,
        feedback: input.feedback.trim(),
        signedOffById: assessorId,
        signedOffAt: new Date(),
        evidenceId,
      },
    });
    await tx.auditLog.create({
      data: {
        userId: assessorId,
        action: `WORKPLACE_${input.outcome.toUpperCase()}`,
        entityType: "WorkplaceSubmission",
        entityId: submissionId,
      },
    });
    return row;
  });
}

export async function competencyChoices() {
  const rows = await prisma.competency.findMany({
    select: { id: true, name: true, programme: { select: { name: true } } },
    orderBy: { name: "asc" },
    take: 300,
  });
  return rows.map((c) => ({ id: c.id, name: c.name, programme: c.programme.name }));
}
