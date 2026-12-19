import { prisma } from "./prisma.js";
import { getPassMarkPercent, getGradeBands } from "./settings.js";
import { entriesForStudent, finalCourseGrade } from "./course-final-grade.js";
import { gradesVisibleAt } from "./assignment-access.js";

// ---------------------------------------------------------------------------
// RG025 — Results processing.
//
// Before this, an assessment's results being approved (RG026/RG027) never
// produced anything a transcript, academic-standing check, or graduation
// audit could actually read: Enrollment.finalGrade was written only by the
// credit-transfer "CR" shortcut (RG008). An ordinary unit's grade stayed
// null forever, so RG020's transcript would show a blank grade column for
// every real unit a student completed. This module is the missing pipeline:
// it aggregates every APPROVED assessment's marks-weighted score for a
// course, resolves each student's current in-progress Enrollment for that
// course's unit, and writes finalGrade + completed/failed status.
//
// It is deliberately conservative: it only finalizes a unit once every
// non-draft assessment on the course has resultsApprovedAt set (no partial/
// premature grade from only the CATs and not the final exam), and it never
// overwrites an Enrollment that already has a finalGrade unless explicitly
// forced (results-approval.ts's manual endpoint, used by a registrar/exam
// officer for a genuine re-run after a late amendment).
// ---------------------------------------------------------------------------

export type CourseProcessingStatus = {
  courseId: string;
  unitCode: string;
  unitTitle: string;
  totalAssessments: number;
  approvedAssessments: number;
  readyToFinalize: boolean;
  alreadyFinalizedCount: number;
};

export async function getCourseProcessingStatus(
  courseId: string,
): Promise<CourseProcessingStatus | null> {
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    include: { unit: true, assessments: { where: { isDraft: false } } },
  });
  if (!course) return null;

  const approved = course.assessments.filter((a) => a.resultsApprovedAt);
  const finalized = await prisma.enrollment.count({
    where: { unitId: course.unitId, finalGrade: { not: null } },
  });

  return {
    courseId: course.id,
    unitCode: course.unit.code,
    unitTitle: course.unit.title,
    totalAssessments: course.assessments.length,
    approvedAssessments: approved.length,
    readyToFinalize: course.assessments.length > 0 && approved.length === course.assessments.length,
    alreadyFinalizedCount: finalized,
  };
}

// Real, current pass rate over whatever has already been finalized for a
// unit — used by the Examination Board flagged-results view (RG029). Not
// the same as academic standing (RG014), which looks at a student across
// every unit; this is one unit's own pass rate.
export async function getCoursePassRate(
  courseId: string,
): Promise<{ studentsCovered: number; passRate: number | null }> {
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: { unitId: true },
  });
  if (!course) return { studentsCovered: 0, passRate: null };

  const finalized = await prisma.enrollment.findMany({
    where: { unitId: course.unitId, finalGrade: { not: null } },
    select: { status: true },
  });
  if (finalized.length === 0) return { studentsCovered: 0, passRate: null };

  const passed = finalized.filter((e) => e.status === "completed").length;
  return { studentsCovered: finalized.length, passRate: (passed / finalized.length) * 100 };
}

export type FinalizeResult = {
  finalized: number;
  skippedNoEnrollment: number;
  skippedAlreadyFinal: number;
};

export async function finalizeCourseResults(
  courseId: string,
  opts: { force?: boolean; onlyStudentUserIds?: string[] } = {},
): Promise<FinalizeResult> {
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    include: { assessments: { where: { isDraft: false }, include: { submissions: true } } },
  });
  if (!course) throw new Error("Course not found.");

  const approved = course.assessments.filter((a) => a.resultsApprovedAt);
  if (approved.length === 0 || approved.length !== course.assessments.length) {
    // Not every assessment on this course has approved results yet —
    // nothing to finalize. Not an error: this is the normal state for a
    // course mid-semester.
    return { finalized: 0, skippedNoEnrollment: 0, skippedAlreadyFinal: 0 };
  }

  // A8 (GRD003/GRD010): the grade is worked out exactly as the gradebook shows it — category weights applied, assignments
  // included, several attempts reduced by the assessment's grading method, work never handed in counted as zero.
  const [assignments, weightRows] = await Promise.all([
    prisma.assignment.findMany({
      where: { courseId, status: "PUBLISHED" },
      include: {
        submissions: { where: { isDraft: false }, select: { studentUserId: true, score: true } },
      },
    }),
    prisma.gradeWeight.findMany({ where: { courseId } }),
  ]);
  const weights = Object.fromEntries(weightRows.map((w) => [w.category, w.weightPercent]));
  const now = new Date();
  const finalAssessments = approved.map((a) => ({
    category: a.type as string,
    totalMarks: a.totalMarks,
    gradingMethod: a.gradingMethod,
    submissions: a.submissions.map((s) => ({
      studentUserId: s.studentUserId,
      score: s.score,
      submittedAt: s.submittedAt,
    })),
  }));
  const finalAssignments = assignments.map((a) => ({
    category: a.category,
    totalMarks: a.totalMarks,
    dueAt: a.dueAt,
    competencyBased: !!a.competencyBased,
    released: gradesVisibleAt(a, now),
    submissions: a.submissions.map((s) => ({ studentUserId: s.studentUserId, score: s.score })),
  }));

  // Only students with at least one mark (or hand-in) are finalized, as before; the rest stay in progress.
  const candidates = new Set<string>();
  for (const a of finalAssessments)
    for (const s of a.submissions)
      if (s.score !== null && s.score !== undefined) candidates.add(s.studentUserId);
  for (const a of finalAssignments)
    for (const s of a.submissions)
      if (s.score !== null && s.score !== undefined) candidates.add(s.studentUserId);

  if (opts.onlyStudentUserIds)
    for (const id of [...candidates])
      if (!opts.onlyStudentUserIds.includes(id)) candidates.delete(id);

  let finalized = 0;
  let skippedNoEnrollment = 0;
  let skippedAlreadyFinal = 0;

  const passMark = await getPassMarkPercent();
  const bands = await getGradeBands();
  for (const studentUserId of candidates) {
    const grade = finalCourseGrade(
      entriesForStudent(studentUserId, finalAssessments, finalAssignments, now),
      weights,
      bands,
    );
    if (!grade) continue;

    const student = await prisma.student.findUnique({ where: { userId: studentUserId } });
    if (!student) {
      skippedNoEnrollment++;
      continue;
    }

    const enrollment = await prisma.enrollment.findFirst({
      // A forced re-run (after an amendment) has to find the enrollment that was already closed as completed/failed;
      // looking only for "in_progress" meant the recompute silently skipped every student it was meant to correct.
      where: {
        studentId: student.id,
        unitId: course.unitId,
        status: { in: opts.force ? ["in_progress", "completed", "failed"] : ["in_progress"] },
      },
      orderBy: { createdAt: "desc" },
    });
    if (!enrollment) {
      skippedNoEnrollment++;
      continue;
    }
    if (enrollment.finalGrade && !opts.force) {
      skippedAlreadyFinal++;
      continue;
    }

    const percent = grade.percent;
    const letter = grade.letter;
    const passed = percent >= passMark;

    await prisma.enrollment.update({
      where: { id: enrollment.id },
      data: { finalGrade: letter, status: passed ? "completed" : "failed" },
    });
    finalized++;
  }

  return { finalized, skippedNoEnrollment, skippedAlreadyFinal };
}
