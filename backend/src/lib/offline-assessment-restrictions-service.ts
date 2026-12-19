// A44 MOB028 — offline assessment restrictions: practice quizzes may be answered offline and synced; exams, CATs, practicals and proctored sittings are online only; synced answer batches are accepted only if they fit the time allowed and arrive within 72 hours.
import { prisma } from "./prisma.js";
import {
  offlineDecision,
  offlineSubmissionProblems,
  offlineAttemptsLeft,
  type OfflineAssessment,
} from "./a44-mob-rules.js";
import { fail, audit, type Actor } from "./a44-kit.js";
import { canAccessCourseContent } from "./course-access.js";

async function load(
  assessmentId: string,
): Promise<{ a: OfflineAssessment & { courseId: string; title: string }; id: string }> {
  const a = await prisma.assessment.findUnique({ where: { id: assessmentId } });
  if (!a) return fail(404, "Assessment not found.");
  return {
    id: a.id,
    a: {
      courseId: a.courseId,
      title: a.title,
      type: a.type,
      builderType: a.builderType,
      durationMinutes: a.durationMinutes,
      maxAttempts: a.maxAttempts,
      proctored: a.builderType === "EXAMINATION",
      opensAt: a.opensAt ?? a.scheduledAt,
      closesAt: a.closesAt,
    },
  };
}
export async function check(actor: Actor, assessmentId: string, now = new Date()) {
  const { a } = await load(assessmentId);
  if (!(await canAccessCourseContent(actor, a.courseId))) fail(403, "You can't open this course.");
  const d = offlineDecision(a, now);
  return {
    assessmentId,
    title: a.title,
    type: a.type,
    ...d,
    durationMinutes: a.durationMinutes,
    attemptsAllowed: a.maxAttempts,
  };
}
export async function list(actor: Actor, courseId: string) {
  if (!(await canAccessCourseContent(actor, courseId))) fail(403, "You can't open this course.");
  const rows = await prisma.assessment.findMany({
    where: { courseId, isDraft: false },
    take: 100,
    orderBy: { title: "asc" },
  });
  return rows.map((a) => ({
    id: a.id,
    title: a.title,
    type: a.type,
    ...offlineDecision({
      type: a.type,
      builderType: a.builderType,
      durationMinutes: a.durationMinutes,
      maxAttempts: a.maxAttempts,
      proctored: false,
      opensAt: a.opensAt ?? a.scheduledAt,
      closesAt: a.closesAt,
    }),
  }));
}
/** Judges an offline answer batch before it is applied by the sync service. */
export async function judgeSync(
  actor: Actor,
  assessmentId: string,
  s: { startedAt: Date; finishedAt: Date },
  attemptsUsed: number,
  now = new Date(),
) {
  const { a } = await load(assessmentId);
  const d = offlineDecision(a, new Date(s.startedAt));
  if (!d.allowed) fail(409, d.reason);
  if (offlineAttemptsLeft(a.maxAttempts, attemptsUsed) < 1)
    fail(409, "No attempts left for this assessment.");
  const p = offlineSubmissionProblems({
    ...s,
    receivedAt: now,
    durationMinutes: a.durationMinutes,
  });
  if (p.length) {
    await audit(actor.id, "mob.offline_assessment.rejected", "Assessment", assessmentId, {
      problems: p,
    });
    fail(409, p[0]);
  }
  return { accepted: true, attemptsLeft: offlineAttemptsLeft(a.maxAttempts, attemptsUsed + 1) };
}
