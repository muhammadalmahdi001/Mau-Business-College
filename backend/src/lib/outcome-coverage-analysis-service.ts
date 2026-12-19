// A34 TRN032 — learning-outcome coverage analysis: how well a course's assessments (quiz questions and rubric-free assignments) cover the unit's learning outcomes, by marks, per assessment and overall; names outcomes never assessed and ones barely assessed.
import { prisma } from "./prisma.js";
import { coverageReport } from "./a33-qbn-rules.js";
import { canViewCourseAsStaff } from "./course-access.js";
import { fail } from "./a34-kit.js";

type Actor = { id: string; role: string };
export async function courseCoverage(courseId: string, actor: Actor, minSharePercent = 5) {
  if (!(await canViewCourseAsStaff(actor, courseId)))
    fail(403, "You can't see this course's analysis.");
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: { id: true, title: true, unitId: true },
  });
  if (!course) return fail(404, "Course not found.");
  const outcomes = await prisma.learningOutcome.findMany({
    where: { unitId: course.unitId },
    select: { id: true, code: true, description: true },
    orderBy: { code: "asc" },
    take: 200,
  });
  const assessments = await prisma.assessment.findMany({
    where: { courseId, isDraft: false },
    select: { id: true, title: true, type: true, totalMarks: true },
    take: 100,
  });
  const links = await prisma.assessmentQuestion.findMany({
    where: { assessmentId: { in: assessments.map((a) => a.id) } },
    select: {
      assessmentId: true,
      marks: true,
      question: { select: { learningOutcomeId: true, marks: true } },
    },
  });
  const rows = links.map((l) => ({
    assessmentId: l.assessmentId,
    outcomeId: l.question.learningOutcomeId,
    marks: l.marks ?? l.question.marks,
  }));
  const overall = coverageReport(
    outcomes.map((o) => ({ id: o.id, code: o.code })),
    rows,
    minSharePercent,
  );
  const per = assessments.map((a) => {
    const r = coverageReport(
      outcomes.map((o) => ({ id: o.id, code: o.code })),
      rows.filter((x) => x.assessmentId === a.id),
      0,
    );
    return {
      assessmentId: a.id,
      title: a.title,
      type: a.type,
      outcomesAssessed: outcomes.length - r.uncovered.length,
      unlinkedMarks: rows
        .filter((x) => x.assessmentId === a.id && !x.outcomeId)
        .reduce((s, x) => s + x.marks, 0),
    };
  });
  const desc = new Map(outcomes.map((o) => [o.code, o.description]));
  return {
    course: course.title,
    outcomes: outcomes.length,
    assessments: per,
    ...overall,
    uncoveredDetail: (overall as { uncovered: string[] }).uncovered.map((c) => ({
      code: c,
      description: desc.get(c) ?? "",
    })),
    unlinkedMarks: rows.filter((x) => !x.outcomeId).reduce((s, x) => s + x.marks, 0),
  };
}
