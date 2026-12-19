// A35 FDB024 — student learning-experience report: one page for the learner (and, on request, their trainer or counsellor) joining the ratings they gave, the surveys they have or haven't answered, their goals (STU010), self-assessment (STU035) and reflections (STU034), with plain next steps.
import { prisma } from "./prisma.js";
import { hasAnswered, isInAudience } from "./survey-core.js";
import { experienceReport } from "./a35-fdb-rules.js";
import { audit, fail, studentOf } from "./a35-kit.js";

export async function myExperienceReport(userId: string) {
  const st = await studentOf(userId);
  const [fb, surveys, goals, selfs, refl] = await Promise.all([
    prisma.courseFeedback.findMany({
      where: { studentId: st.id },
      select: { type: true, rating: true, courseId: true },
      take: 200,
    }),
    prisma.survey.findMany({
      where: {
        isTemplate: false,
        kind: { in: ["satisfaction", "course", "custom"] },
        status: "open",
      },
      orderBy: { createdAt: "desc" },
      take: 60,
    }),
    prisma.learningGoal.findMany({
      where: { studentUserId: userId },
      select: { status: true },
      take: 200,
    }),
    prisma.selfAssessment.findMany({
      where: { studentUserId: userId },
      select: { rating: true },
      take: 500,
    }),
    prisma.learnerReflection.count({ where: { studentUserId: userId } }),
  ]);
  let answered = 0,
    open = 0;
  for (const s of surveys) {
    if (!(await isInAudience(s, userId))) continue;
    if (await hasAnswered(s, userId)) answered++;
    else open++;
  }
  const mineByUser = await prisma.surveyResponse.findMany({
    where: { userId },
    select: { id: true, surveyId: true },
    take: 200,
  });
  const nums = mineByUser.length
    ? await prisma.surveyAnswer.findMany({
        where: { responseId: { in: mineByUser.map((m) => m.id) }, valueNum: { not: null } },
        select: { valueNum: true, surveyId: true },
        take: 1000,
      })
    : [];
  const ratings = [
    ...fb.map((f) => ({ label: `${f.type} rating`, value: f.rating })),
    ...nums
      .filter((n) => n.valueNum! <= 5)
      .map((n) => ({ label: "survey rating", value: n.valueNum! })),
  ];
  const selfAvg = selfs.length
    ? Math.round((selfs.reduce((s, x) => s + x.rating, 0) / selfs.length) * 100) / 100
    : null;
  return experienceReport({
    surveysAnswered: answered + mineByUser.length,
    surveysOpen: open,
    ratings,
    goals: { total: goals.length, achieved: goals.filter((g) => g.status === "achieved").length },
    selfAssessment: { average: selfAvg, n: selfs.length },
    reflections: refl,
  });
}
/** A trainer who teaches the learner may read the same report only after the learner has shared a reflection with them; here, only a counsellor or the learner's own request for a copy. */
export async function reportFor(studentUserId: string, actor: { id: string; role: string }) {
  if (actor.id === studentUserId) return myExperienceReport(studentUserId);
  if (!["COUNSELLOR", "SUPER_ADMIN", "PRINCIPAL", "REGISTRAR"].includes(actor.role))
    fail(403, "Only the learner and student-support staff can read this report.");
  await audit(actor.id, "EXPERIENCE_REPORT_READ", "Student", studentUserId);
  return myExperienceReport(studentUserId);
}
