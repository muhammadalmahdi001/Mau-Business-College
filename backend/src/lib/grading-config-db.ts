// A6b (CRS027) — database side of the grading configuration. Rules live in grading-config.ts.
import { prisma } from "./prisma.js";
import type { WeightContext } from "./grading-config.js";

export async function loadWeightContext(
  courseId: string,
): Promise<(WeightContext & { usedCategories: string[] }) | null> {
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: { id: true, archivedAt: true },
  });
  if (!course) return null;
  const [approvedAssessments, assessments, assignments] = await Promise.all([
    prisma.assessment.count({ where: { courseId, resultsApprovedAt: { not: null } } }),
    prisma.assessment.findMany({ where: { courseId, isDraft: false }, select: { type: true } }),
    prisma.assignment.findMany({
      where: { courseId, status: "PUBLISHED" },
      select: { category: true },
    }),
  ]);
  return {
    archivedAt: course.archivedAt,
    approvedAssessments,
    usedCategories: [
      ...assessments.map((a) => String(a.type)),
      ...assignments.map((a) => a.category),
    ],
  };
}
