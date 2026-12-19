// A35 EXT010 — competency evidence review: an examiner sees the competency evidence in their programme as anonymous cases (competency, description, the trainer's decision, number of files) and records a verdict — sufficient, insufficient or needs more, with a note when it isn't sufficient. Links and files are not opened to the examiner; student identity is never included.
import { prisma } from "./prisma.js";
import { evidenceVerdictProblem, anonCode } from "./a35-ext-rules.js";
import { gateFor, logAccess } from "./examiner-access-gate.js";
import { codeSecret } from "./examiner-sample-service.js";
import { audit, fail, notify } from "./a35-kit.js";

type Actor = { id: string; role: string };
async function programmeGrant(actor: Actor, programmeId: string) {
  if (actor.role !== "EXTERNAL_EXAMINER") fail(403, "Only external examiners use this.");
  const grants = await prisma.examinerAssignment.findMany({
    where: { examinerUserId: actor.id, status: "active" },
    take: 50,
  });
  for (const g of grants) {
    const pid =
      g.programmeId ??
      (g.courseId
        ? (
            await prisma.course.findUnique({
              where: { id: g.courseId },
              select: { unit: { select: { programmeId: true } } },
            })
          )?.unit?.programmeId
        : null);
    if (pid === programmeId) {
      const d = await gateFor(g, actor.id, g.courseId);
      await logAccess(actor.id, g, g.courseId, "evidence", "open", d.allowed, { programmeId });
      if (!d.allowed) fail(403, d.reason ?? "Not available.");
      return g;
    }
  }
  return fail(404, "Programme not found.");
}
export async function evidenceForReview(actor: Actor, programmeId: string) {
  const g = await programmeGrant(actor, programmeId);
  const rows = await prisma.competencyEvidence.findMany({
    where: { competency: { programmeId } },
    select: {
      id: true,
      description: true,
      status: true,
      fileAssetIds: true,
      submittedAt: true,
      studentId: true,
      reviewNote: true,
      competency: { select: { name: true } },
    },
    orderBy: { submittedAt: "desc" },
    take: 300,
  });
  const mine = await prisma.examinerEvidenceReview.findMany({
    where: { examinerUserId: actor.id, evidenceId: { in: rows.map((r) => r.id) } },
  });
  const v = new Map(mine.map((m) => [m.evidenceId, m]));
  return {
    assignmentId: g.id,
    cases: rows.map((r) => ({
      id: r.id,
      caseCode: anonCode(codeSecret(), actor.id, r.studentId),
      competency: r.competency.name,
      description: r.description,
      trainerDecision: r.status,
      trainerNote: r.reviewNote,
      files: r.fileAssetIds.length,
      submittedAt: r.submittedAt,
      myVerdict: v.get(r.id)?.verdict ?? null,
    })),
  };
}
export async function reviewEvidence(
  actor: Actor,
  evidenceId: string,
  verdict: string,
  note: string,
) {
  const bad = evidenceVerdictProblem(verdict, note);
  if (bad) fail(400, bad);
  const ev = await prisma.competencyEvidence.findUnique({
    where: { id: evidenceId },
    select: { id: true, competency: { select: { programmeId: true, name: true } } },
  });
  if (!ev) return fail(404, "Evidence not found.");
  const g = await programmeGrant(actor, ev.competency.programmeId);
  const row = await prisma.examinerEvidenceReview.upsert({
    where: { evidenceId_examinerUserId: { evidenceId, examinerUserId: actor.id } },
    create: {
      evidenceId,
      assignmentId: g.id,
      examinerUserId: actor.id,
      verdict,
      note: note.trim() || null,
    },
    update: { verdict, note: note.trim() || null },
  });
  await audit(actor.id, "examiner.evidence.review", "CompetencyEvidence", evidenceId, { verdict });
  if (verdict !== "sufficient")
    await notify(
      g.assignedById,
      "An examiner questioned competency evidence",
      `${ev.competency.name}: ${verdict.replace("_", " ")}`,
    );
  return row;
}
export async function evidenceReviewSummary(programmeId: string, actor: Actor) {
  if (
    ![
      "EXAMINATION_OFFICER",
      "REGISTRAR",
      "QA_OFFICER",
      "PRINCIPAL",
      "SUPER_ADMIN",
      "AUDITOR",
    ].includes(actor.role)
  )
    fail(403, "You can't see examiner evidence reviews.");
  const rows = await prisma.examinerEvidenceReview.findMany({
    where: {
      assignmentId: {
        in: (
          await prisma.examinerAssignment.findMany({
            where: {
              OR: [
                { programmeId },
                {
                  courseId: {
                    in: (
                      await prisma.course.findMany({
                        where: { unit: { programmeId } },
                        select: { id: true },
                        take: 2000,
                      })
                    ).map((c) => c.id),
                  },
                },
              ],
            },
            select: { id: true },
            take: 100,
          })
        ).map((a) => a.id),
      },
    },
    select: { verdict: true },
    take: 2000,
  });
  return {
    programmeId,
    total: rows.length,
    sufficient: rows.filter((r) => r.verdict === "sufficient").length,
    insufficient: rows.filter((r) => r.verdict === "insufficient").length,
    needsMore: rows.filter((r) => r.verdict === "needs_more").length,
  };
}
