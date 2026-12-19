// A33 QBN014 — question reuse tracking: which assessments and courses used a question, how many candidates sat it, when it was last used; plus the most reused questions in a unit.
import { prisma } from "./prisma.js";
import { reuseSummary } from "./a33-qbn-rules.js";
import { questionOf } from "./a33-kit.js";

export async function reuseFor(questionId: string) {
  await questionOf(questionId);
  const links = await prisma.assessmentQuestion.findMany({
    where: { questionId },
    select: {
      assessment: {
        select: {
          id: true,
          title: true,
          courseId: true,
          scheduledAt: true,
          _count: { select: { submissions: true } },
        },
      },
    },
  });
  const uses = links.map((l) => ({
    assessmentId: l.assessment.id,
    courseId: l.assessment.courseId,
    at: l.assessment.scheduledAt,
    sat: l.assessment._count.submissions,
  }));
  return {
    ...reuseSummary(uses),
    uses: links.map((l) => ({
      assessmentId: l.assessment.id,
      title: l.assessment.title,
      sat: l.assessment._count.submissions,
      at: l.assessment.scheduledAt,
    })),
  };
}
export async function mostReused(unitId: string, limit = 20) {
  const qs = await prisma.question.findMany({
    where: { unitId, archivedAt: null },
    select: { id: true, prompt: true, _count: { select: { assessmentLinks: true } } },
    orderBy: { assessmentLinks: { _count: "desc" } },
    take: Math.min(100, limit),
  });
  return qs.map((q) => ({
    id: q.id,
    prompt: q.prompt.slice(0, 120),
    assessments: q._count.assessmentLinks,
  }));
}
