// A33 EXM016 — automatic submission at the deadline: a sweep finds open sessions past their time (plus any accommodation extra time) and submits the saved answers, even when the candidate never comes back.
import { prisma } from "./prisma.js";
import { sessionExpired } from "./a33-exam-rules.js";
import { recordTimedOutAttempt } from "./exam-service.js";
import { notify } from "./a33-kit.js";
import { graceSecondsForSitting, inGraceWindow } from "./quiz-disconnection-service.js"; // A34 QUIZ057

export async function sweepExpiredSessions(now = new Date(), limit = 100) {
  const open = await prisma.examSession.findMany({
    where: { endedAt: null, assessment: { durationMinutes: { not: null } } },
    include: { assessment: { select: { id: true, title: true, durationMinutes: true } } },
    orderBy: { startedAt: "asc" },
    take: 500,
  });
  let examined = 0,
    submitted = 0;
  const details: { assessmentId: string; userId: string; marked: boolean }[] = [];
  for (const s of open) {
    examined++;
    const acc = await prisma.examAccommodation
      .findUnique({
        where: {
          assessmentId_studentUserId: {
            assessmentId: s.assessmentId,
            studentUserId: s.studentUserId,
          },
        },
        select: { extraTimeMinutes: true, status: true },
      })
      .catch(() => null);
    const grace = await graceSecondsForSitting(s.assessmentId, s.studentUserId).catch(() => 0); // A34 QUIZ057: drops extend the deadline
    if (
      !sessionExpired({
        startedAt: s.startedAt,
        durationMinutes: s.assessment.durationMinutes,
        extraMinutes: (acc && acc.status === "approved" ? acc.extraTimeMinutes : 0) + grace / 60,
        now,
      })
    )
      continue;
    if (await inGraceWindow(s.assessmentId, s.studentUserId, s.startedAt, now).catch(() => false))
      continue; // A34 QUIZ057: never auto-submit inside a live grace window
    if (
      await prisma.submission.count({
        where: {
          assessmentId: s.assessmentId,
          studentUserId: s.studentUserId,
          submittedAt: { gte: s.startedAt },
        },
      })
    ) {
      await prisma.examSession.update({ where: { id: s.id }, data: { endedAt: now } });
      continue;
    }
    try {
      const r = await recordTimedOutAttempt(s.assessmentId, s.studentUserId);
      submitted++;
      details.push({ assessmentId: s.assessmentId, userId: s.studentUserId, marked: r.marked });
      await notify(
        s.studentUserId,
        `Time is up: ${s.assessment.title}`,
        r.marked
          ? "Your saved answers were submitted automatically."
          : "No answers had been saved, so the attempt was recorded as blank.",
      );
    } catch (e) {
      console.error("[exam-auto-submit]", s.id, e);
    }
    if (submitted >= limit) break;
  }
  if (submitted > 0)
    await prisma.examAutoSubmitRun.create({
      data: { examined, submitted, details: details as unknown as object },
    });
  return { examined, submitted };
}
export const autoSubmitHistory = () =>
  prisma.examAutoSubmitRun.findMany({ orderBy: { ranAt: "desc" }, take: 30 });
let timer: NodeJS.Timeout | null = null;
export function startExamAutoSubmit(): boolean {
  if (timer || process.env.EXAM_AUTOSUBMIT_ENABLED === "false") return false;
  timer = setInterval(
    () => void sweepExpiredSessions().catch((e) => console.error("[exam-auto-submit]", e)),
    60_000,
  );
  timer.unref?.();
  return true;
}
export function stopExamAutoSubmit() {
  if (timer) clearInterval(timer);
  timer = null;
}
