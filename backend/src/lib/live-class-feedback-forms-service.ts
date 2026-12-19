// A43 LIVE034 — live-class feedback forms: after a class each learner rates audio, video, content, pace and participation once (1-5) with an optional comment; trainers and QA see averages, concerns and comments.
import { prisma } from "./prisma.js";
import { FEEDBACK_QUESTIONS, feedbackProblems, feedbackSummary } from "./a43-live-rules.js";
import { mustJoin, mustHost, joinStateOf } from "./a43-live-support.js";
import { fail, mustBeRole, QA_ROLES, type Actor } from "./a43-kit.js";
export const form = () => ({ questions: FEEDBACK_QUESTIONS, scale: "1 = poor, 5 = excellent" });
export async function submit(
  actor: Actor,
  sessionId: string,
  input: { ratings: Record<string, number>; comment?: string },
  now = new Date(),
) {
  const s = await mustJoin(actor, sessionId);
  if (actor.role !== "STUDENT") fail(403, "Feedback is given by learners.");
  if (joinStateOf(s, now) === "early")
    fail(409, "You can give feedback once the class has started.");
  const pr = feedbackProblems(input.ratings);
  if (pr.length) fail(400, pr.join(" "));
  if (
    await prisma.a43LiveFeedback.findUnique({
      where: { sessionId_userId: { sessionId, userId: actor.id } },
    })
  )
    fail(409, "You already gave feedback for this class.");
  await prisma.a43LiveFeedback.create({
    data: {
      sessionId,
      userId: actor.id,
      ratings: input.ratings,
      comment: input.comment?.trim().slice(0, 1000) || null,
    },
  });
  return { thanks: true };
}
export async function summary(actor: Actor, sessionId: string) {
  await mustHost(actor, sessionId);
  const rows = await prisma.a43LiveFeedback.findMany({ where: { sessionId }, take: 5000 });
  return {
    sessionId,
    ...feedbackSummary(
      rows.map((r) => ({ ratings: r.ratings as Record<string, number>, comment: r.comment })),
    ),
  };
}
export async function courseSummary(actor: Actor, courseId: string) {
  mustBeRole(actor, [...QA_ROLES, "TRAINER"], "For staff.");
  const ss = await prisma.liveClassSession.findMany({
    where: { courseId },
    select: { id: true, title: true, scheduledAt: true },
    orderBy: { scheduledAt: "desc" },
    take: 30,
  });
  const rows = await prisma.a43LiveFeedback.findMany({
    where: { sessionId: { in: ss.map((s) => s.id) } },
    take: 20000,
  });
  return ss
    .map((s) => ({
      sessionId: s.id,
      title: s.title,
      at: s.scheduledAt,
      ...feedbackSummary(
        rows
          .filter((r) => r.sessionId === s.id)
          .map((r) => ({ ratings: r.ratings as Record<string, number>, comment: null })),
      ),
    }))
    .filter((x) => x.responses > 0);
}
export async function haveIGiven(actor: Actor, sessionId: string) {
  await mustJoin(actor, sessionId);
  return {
    given: !!(await prisma.a43LiveFeedback.findUnique({
      where: { sessionId_userId: { sessionId, userId: actor.id } },
    })),
  };
}
