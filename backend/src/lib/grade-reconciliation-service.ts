// A32 GRD025 — reconciliation of recorded marks against approval, publication and attempt rules for an assessment.
import { prisma } from "./prisma.js";
import { reconcileGrades } from "./grade-ops-rules.js";

export async function reconcileAssessment(assessmentId: string) {
  const a = await prisma.assessment.findUnique({
    where: { id: assessmentId },
    select: {
      id: true,
      title: true,
      totalMarks: true,
      resultsPublished: true,
      resultsApprovedAt: true,
      maxAttempts: true,
    },
  });
  if (!a) throw Object.assign(new Error("Assessment not found."), { status: 404 });
  const subs = await prisma.submission.findMany({
    where: { assessmentId, isDraft: false },
    select: { id: true, studentUserId: true, score: true, gradedAt: true, gradedById: true },
    take: 5000,
  });
  const issues = reconcileGrades(subs, a);
  return { assessmentId, title: a.title, checked: subs.length, issues };
}
export async function reconcileCourse(courseId: string) {
  const list = await prisma.assessment.findMany({
    where: { courseId },
    select: { id: true },
    take: 100,
  });
  const out = [];
  for (const a of list) out.push(await reconcileAssessment(a.id));
  return { courseId, assessments: out, totalIssues: out.reduce((n, x) => n + x.issues.length, 0) };
}
