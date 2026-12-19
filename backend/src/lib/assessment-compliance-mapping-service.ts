// A37 REG007 — requirement-to-assessment mapping. Assessments (exams, CATs, assignments, practicals) can be mapped to the regulatory requirements they evidence — for example moderation, assessment
// integrity or competency-based assessment — using the register's mapping table. For a unit, the coverage view shows which assessments carry at least the required number of requirements and which
// carry none, so QA can see unassessed obligations before an inspection.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { assessmentCoverage } from "./a37-reg-rules.js";
import { mayRead, mayWrite, requirementOrFail } from "./reg-core-37.js";
export async function map(
  actor: { id: string; role: string },
  assessmentId: string,
  requirementId: string,
  note?: string,
) {
  if (!mayWrite(actor.role)) return fail(403, "Not allowed.");
  const a =
    (await prisma.assessment.findUnique({
      where: { id: assessmentId },
      select: { id: true, title: true },
    })) ?? fail(404, "Assessment not found.");
  await requirementOrFail(requirementId);
  if (
    await prisma.complianceMapping.findUnique({
      where: {
        requirementId_targetType_targetId: {
          requirementId,
          targetType: "assessment",
          targetId: assessmentId,
        },
      },
    })
  )
    return fail(409, "Already mapped.");
  const row = await prisma.complianceMapping.create({
    data: {
      requirementId,
      targetType: "assessment",
      targetId: assessmentId,
      targetLabel: a.title,
      note: note?.trim() || null,
      createdById: actor.id,
    },
  });
  await audit(actor.id, "COMPLIANCE_ASSESSMENT_MAPPED", "ComplianceRequirement", requirementId, {
    assessmentId,
  });
  return row;
}
export async function unmap(
  actor: { id: string; role: string },
  assessmentId: string,
  requirementId: string,
) {
  if (!mayWrite(actor.role)) return fail(403, "Not allowed.");
  const r = await prisma.complianceMapping.deleteMany({
    where: { requirementId, targetType: "assessment", targetId: assessmentId },
  });
  if (!r.count) return fail(404, "No such mapping.");
  await audit(actor.id, "COMPLIANCE_ASSESSMENT_UNMAPPED", "ComplianceRequirement", requirementId, {
    assessmentId,
  });
  return { removed: true };
}
export async function forAssessment(actor: { id: string; role: string }, assessmentId: string) {
  const a =
    (await prisma.assessment.findUnique({
      where: { id: assessmentId },
      select: {
        id: true,
        title: true,
        course: { select: { trainer: { select: { userId: true } } } },
      },
    })) ?? fail(404, "Assessment not found.");
  if (!mayRead(actor.role) && a.course?.trainer?.userId !== actor.id)
    return fail(403, "Not allowed.");
  const ms = await prisma.complianceMapping.findMany({
    where: { targetType: "assessment", targetId: assessmentId },
    take: 100,
  });
  return {
    assessment: a.title,
    requirements: await prisma.complianceRequirement.findMany({
      where: { id: { in: ms.map((m) => m.requirementId) } },
      select: { id: true, regulator: true, requirement: true, status: true },
      take: 100,
    }),
  };
}
export async function unitCoverage(actor: { role: string }, unitId: string, required = 1) {
  if (!mayRead(actor.role)) return fail(403, "Not allowed.");
  const as = await prisma.assessment.findMany({
      where: { course: { unitId } },
      select: { id: true, title: true },
      take: 500,
    }),
    ms = await prisma.complianceMapping.groupBy({
      by: ["targetId"],
      where: { targetType: "assessment", targetId: { in: as.map((a) => a.id) } },
      _count: { _all: true },
    });
  const n = new Map(ms.map((m) => [m.targetId, m._count._all]));
  const cov = assessmentCoverage(
    as.map((a) => ({ id: a.id, mapped: n.get(a.id) ?? 0 })),
    required,
  );
  return { ...cov, uncovered: as.filter((a) => cov.gaps.includes(a.id)) };
}
