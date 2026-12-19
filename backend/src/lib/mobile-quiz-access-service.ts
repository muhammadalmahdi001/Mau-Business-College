// A43 MOB007 — mobile quiz access: a trimmed quiz payload (one question per screen, no answer keys), open/close window and time limit, with the interrupted-attempt snapshot so a call or dropped signal does not lose answers.
import { prisma } from "./prisma.js";
import { mustSeeCourse } from "./a43-mob-access.js";
import { fail, type Actor } from "./a43-kit.js";
export async function list(actor: Actor, courseId: string, now = new Date()) {
  await mustSeeCourse(actor, courseId);
  const rows = await prisma.assessment.findMany({
    where: { courseId, isDraft: false },
    orderBy: { opensAt: "desc" },
    take: 100,
    select: {
      id: true,
      title: true,
      type: true,
      totalMarks: true,
      durationMinutes: true,
      opensAt: true,
      closesAt: true,
    },
  });
  return rows.map((a) => ({
    ...a,
    state:
      a.opensAt && now < a.opensAt
        ? "not_open"
        : a.closesAt && now > a.closesAt
          ? "closed"
          : "open",
  }));
}
export async function open(actor: Actor, assessmentId: string, now = new Date()) {
  const a = await prisma.assessment.findUnique({
    where: { id: assessmentId },
    select: {
      id: true,
      title: true,
      courseId: true,
      durationMinutes: true,
      opensAt: true,
      closesAt: true,
      totalMarks: true,
    },
  });
  if (!a) return fail(404, "Quiz not found.");
  await mustSeeCourse(actor, a.courseId);
  if (a.opensAt && now < a.opensAt) fail(409, `Opens ${a.opensAt.toISOString().slice(0, 16)} UTC.`);
  if (a.closesAt && now > a.closesAt) fail(409, "This quiz has closed.");
  const snap = await prisma.a43AssessmentSnapshot.findUnique({
    where: { userId_assessmentId: { userId: actor.id, assessmentId } },
  });
  return {
    id: a.id,
    title: a.title,
    minutes: a.durationMinutes,
    totalMarks: a.totalMarks,
    resume: snap
      ? {
          answers: snap.answers,
          currentIndex: snap.currentIndex,
          remainingSeconds: snap.remainingSeconds,
          savedAt: snap.savedAt,
        }
      : null,
    layout: "one_per_screen",
    answerKeysIncluded: false,
  };
}
