// A35 FDB004 — learning-resource feedback: usefulness plus a "broken / out of date / hard to use" flag on a lesson or library resource. A flag opens a QA resource-quality review (QA012) assigned to the quality officer with the lightest queue, so it is never just a comment.
import { prisma } from "./prisma.js";
import {
  ensureSurvey,
  questionsOf,
  submitResponse,
  summaryOf,
  secret,
  type Actor,
} from "./survey-core.js";
import { respondentKey } from "./a35-fdb-rules.js";
import { activeUsersWithRole, audit, fail, notify } from "./a35-kit.js";
import { loadSubject } from "./qa-review-core.js";

export const FLAG_REASONS = ["broken_link", "out_of_date", "hard_to_use", "wrong_content"] as const;
const FLAG_OPTION: Record<string, (typeof FLAG_REASONS)[number]> = {
  "Link or file is broken": "broken_link",
  "Content is out of date": "out_of_date",
  "Hard to read or use": "hard_to_use",
};
type RT = "lesson" | "library_resource";
async function resourceTitle(type: string, id: string) {
  if (!["lesson", "library_resource"].includes(type))
    fail(400, "Resource feedback covers lessons and library resources.");
  return (await loadSubject(type, id)).title;
}
export async function resourceForm(type: string, id: string, userId: string) {
  const title = await resourceTitle(type, id);
  const s = await ensureSurvey("resource", { targetType: type, targetId: id }, userId, {
    title: `Resource feedback: ${title}`,
  });
  return { surveyId: s.id, resource: { type, id, title }, questions: await questionsOf(s.id) };
}
async function lightestQaOfficer(): Promise<string | null> {
  const ids = await activeUsersWithRole("QA_OFFICER", 30);
  if (!ids.length) return null;
  const load = await Promise.all(
    ids.map(async (id) => ({
      id,
      n: await prisma.qaReview.count({ where: { reviewerId: id, status: "assigned" } }),
    })),
  );
  return load.sort((a, b) => a.n - b.n)[0].id;
}
export async function submitResourceFeedback(
  type: string,
  id: string,
  userId: string,
  answers: { questionId: string; value: unknown }[],
  extra: { reason?: string; detail?: string } = {},
) {
  const f = await resourceForm(type, id, userId);
  const res = await submitResponse(f.surveyId, userId, answers);
  const pick = f.questions.find((q) => q.type === "single");
  const chosen = answers.find((a) => a.questionId === pick?.id)?.value as string | undefined;
  const reason = extra.reason ?? (chosen ? FLAG_OPTION[chosen] : undefined);
  if (!reason) return { ...res, flagged: false };
  if (!(FLAG_REASONS as readonly string[]).includes(reason)) fail(400, "Unknown problem type.");
  const key = respondentKey(`${type}:${id}`, userId, secret());
  const existing = await prisma.resourceFlag.findUnique({
    where: {
      resourceType_resourceId_reporterKey: { resourceType: type, resourceId: id, reporterKey: key },
    },
  });
  if (existing) return { ...res, flagged: true, flagId: existing.id, alreadyFlagged: true };
  const flag = await prisma.resourceFlag.create({
    data: {
      resourceType: type,
      resourceId: id,
      reporterKey: key,
      reason,
      detail: extra.detail?.slice(0, 500) ?? null,
    },
  });
  const queued = await queueForReview(type as RT, id, flag.id);
  return { ...res, flagged: true, flagId: flag.id, reviewQueued: queued };
}
/** Opens one resource-quality review per resource while flags are open: more flags on the same resource don't create more reviews. */
async function queueForReview(type: RT, id: string, flagId: string): Promise<boolean> {
  const open = await prisma.qaReview.findFirst({
    where: { kind: "resource_quality", subjectType: type, subjectId: id, status: "assigned" },
  });
  if (open) {
    await prisma.resourceFlag.update({ where: { id: flagId }, data: { qaReviewId: open.id } });
    return false;
  }
  const reviewer = await lightestQaOfficer();
  if (!reviewer) return false;
  const subject = await loadSubject(type, id);
  const r = await prisma.qaReview.create({
    data: {
      kind: "resource_quality",
      subjectType: type,
      subjectId: id,
      subjectVersion: subject.version,
      reviewerId: reviewer,
      assignedById: reviewer,
      dueAt: new Date(Date.now() + 10 * 86_400_000),
    },
  });
  await prisma.resourceFlag.update({ where: { id: flagId }, data: { qaReviewId: r.id } });
  await notify(reviewer, "Learner flagged a resource", `${subject.title} — please review it.`);
  await audit(null, "RESOURCE_FLAG_REVIEW_QUEUED", "QaReview", r.id, {
    resourceType: type,
    resourceId: id,
  });
  return true;
}
export async function openFlags(actor: Actor, limit = 100) {
  if (
    !["QA_OFFICER", "SUPER_ADMIN", "PRINCIPAL", "LIBRARIAN", "DEPARTMENT_HEAD"].includes(actor.role)
  )
    fail(403, "You can't see resource flags.");
  const rows = await prisma.resourceFlag.groupBy({
    by: ["resourceType", "resourceId", "reason"],
    where: { status: "open" },
    _count: { _all: true },
  });
  return rows
    .slice(0, limit)
    .map((r) => ({
      resourceType: r.resourceType,
      resourceId: r.resourceId,
      reason: r.reason,
      reports: r._count._all,
    }))
    .sort((a, b) => b.reports - a.reports);
}
export async function resolveFlags(type: string, id: string, actor: Actor) {
  if (!["QA_OFFICER", "SUPER_ADMIN", "PRINCIPAL", "LIBRARIAN"].includes(actor.role))
    fail(403, "You can't resolve resource flags.");
  const r = await prisma.resourceFlag.updateMany({
    where: { resourceType: type, resourceId: id, status: "open" },
    data: { status: "resolved", resolvedAt: new Date() },
  });
  await audit(actor.id, "RESOURCE_FLAGS_RESOLVED", type, id, { count: r.count });
  return { resolved: r.count };
}
export async function resourceFeedbackSummary(type: string, id: string, actor: Actor) {
  const s = await prisma.survey.findFirst({
    where: { kind: "resource", targetType: type, targetId: id, isTemplate: false },
    orderBy: { createdAt: "asc" },
  });
  if (!s) return { responses: 0, questions: [], note: "No feedback yet." };
  return summaryOf(s.id, actor);
}
