// A35 FDB016 — feedback moderation: hide an abusive comment (course evaluation comment or survey answer) with a recorded reason, restore it, and a queue of comments that look abusive. Hidden comments disappear from every summary and export; the original is kept for the audit trail. (Pattern: forum-moderation-service.)
import { prisma } from "./prisma.js";
import { MODERATOR_ROLES, SOURCE_TYPES, abuseHints, moderationProblem } from "./a35-fdb-rules.js";
import { audit, fail } from "./a35-kit.js";

type Actor = { id: string; role: string };
export async function moderate(
  sourceType: string,
  sourceId: string,
  status: string,
  reason: string | null,
  actor: Actor,
) {
  if (!(MODERATOR_ROLES as readonly string[]).includes(actor.role))
    fail(403, "You can't moderate feedback.");
  if (!(SOURCE_TYPES as readonly string[]).includes(sourceType))
    fail(400, `Source must be one of: ${SOURCE_TYPES.join(", ")}.`);
  const bad = moderationProblem(status, reason);
  if (bad) fail(400, bad);
  if (sourceType === "course_feedback") {
    const f = await prisma.courseFeedback.findUnique({
      where: { id: sourceId },
      select: { comment: true },
    });
    if (!f) return fail(404, "Feedback not found.");
    if (!f.comment) fail(409, "That feedback has no comment to moderate.");
  } else {
    const a = await prisma.surveyAnswer.findUnique({
      where: { id: sourceId },
      select: { valueText: true },
    });
    if (!a) return fail(404, "Answer not found.");
    if (!a.valueText) fail(409, "That answer has no text to moderate.");
    await prisma.surveyAnswer.update({
      where: { id: sourceId },
      data: { hidden: status === "hidden" },
    });
  }
  const row = await prisma.feedbackModeration.upsert({
    where: { sourceType_sourceId: { sourceType, sourceId } },
    create: { sourceType, sourceId, status, reason: reason?.trim() ?? null, moderatorId: actor.id },
    update: {
      status,
      reason: reason?.trim() ?? null,
      moderatorId: actor.id,
      createdAt: new Date(),
    },
  });
  await audit(actor.id, `FEEDBACK_${status.toUpperCase()}`, sourceType, sourceId, {
    reason: reason ?? null,
  });
  return row;
}
/** Ids hidden by a moderator, for filtering any list or summary. */
export async function hiddenIds(sourceType: string, ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  return new Set(
    (
      await prisma.feedbackModeration.findMany({
        where: { sourceType, sourceId: { in: ids }, status: "hidden" },
        select: { sourceId: true },
      })
    ).map((r) => r.sourceId),
  );
}
/** Comments nobody has looked at yet that contain abusive wording or were flagged. */
export async function moderationQueue(actor: Actor, courseId?: string) {
  if (!(MODERATOR_ROLES as readonly string[]).includes(actor.role))
    fail(403, "You can't moderate feedback.");
  const [fb, ans] = await Promise.all([
    prisma.courseFeedback.findMany({
      where: { comment: { not: null }, ...(courseId ? { courseId } : {}) },
      select: { id: true, courseId: true, comment: true, rating: true, createdAt: true },
      orderBy: { createdAt: "desc" },
      take: 500,
    }),
    prisma.surveyAnswer.findMany({
      where: {
        valueText: { not: null },
        hidden: false,
        ...(courseId
          ? {
              surveyId: {
                in: (
                  await prisma.survey.findMany({ where: { courseId }, select: { id: true } })
                ).map((s) => s.id),
              },
            }
          : {}),
      },
      select: { id: true, surveyId: true, valueText: true },
      orderBy: { id: "desc" },
      take: 500,
    }),
  ]);
  const seen = new Map(
    (
      await prisma.feedbackModeration.findMany({
        where: { sourceId: { in: [...fb.map((f) => f.id), ...ans.map((a) => a.id)] } },
        select: { sourceType: true, sourceId: true, status: true },
      })
    ).map((m) => [`${m.sourceType}:${m.sourceId}`, m.status]),
  );
  const items = [
    ...fb.map((f) => ({
      sourceType: "course_feedback",
      sourceId: f.id,
      courseId: f.courseId,
      text: f.comment!,
      hints: abuseHints(f.comment!),
      state: seen.get(`course_feedback:${f.id}`) ?? "new",
    })),
    ...ans.map((a) => ({
      sourceType: "survey_answer",
      sourceId: a.id,
      courseId: null as string | null,
      text: a.valueText!,
      hints: abuseHints(a.valueText!),
      state: seen.get(`survey_answer:${a.id}`) ?? "new",
    })),
  ];
  // No author and no timestamps are returned: a moderator judges the words, not the person.
  return items
    .filter((i) => (i.hints.length && i.state === "new") || i.state === "flagged")
    .slice(0, 200);
}
