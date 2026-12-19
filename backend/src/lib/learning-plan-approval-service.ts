// A46 AI095 — approval of AI-generated learning content and plans: every AI draft that learners will read (study plans, flashcards, glossaries, summaries, notes, worked examples, comparisons, translations, progress notes, lesson drafts) waits in a queue until a trainer or coordinator for that course approves it, edits it or rejects it with a reason. Approved items are published to the course; the learner is told when a personal plan is ready.
import * as K from "./a46-ai-kit.js";
import { approvable, approvalTransition, reviewProblem, isPlanType } from "./a46-ai2-rules.js";

const KIND_OF: Record<string, string> = {
  flashcards: "flashcards",
  glossary: "glossary",
  revision_summary: "revision_summary",
  notes: "notes",
  worked_example: "worked_example",
  comparison: "comparison",
  translation: "translation",
  learning_plan: "learning_plan",
  study_plan: "study_plan",
  adaptive_plan: "learning_plan",
  progress_summary: "progress_summary",
};
const mustReview = async (actor: K.Actor, courseId: string | null) => {
  if (!(K.REVIEW_CODES as readonly string[]).includes(actor.role))
    K.fail(403, "Only trainers and course staff can review AI drafts.");
  if (courseId) await K.mustTeachCourse(actor, courseId);
};
export async function queue(
  actor: K.Actor,
  q: { courseId?: string; status?: string; mine?: boolean } = {},
) {
  if (!(K.REVIEW_CODES as readonly string[]).includes(actor.role))
    K.fail(403, "Only trainers and course staff can review AI drafts.");
  if (q.courseId) await K.mustTeachCourse(actor, q.courseId);
  const rows = await K.prisma.a46AiApproval.findMany({
    where: {
      kind: "plan",
      status: q.status ?? "draft",
      ...(q.courseId ? { courseId: q.courseId } : {}),
      ...(q.mine || actor.role === "TRAINER"
        ? { OR: [{ requestedById: actor.id }, ...(q.courseId ? [{ courseId: q.courseId }] : [])] }
        : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  return rows.map((r) => ({
    id: r.id,
    code: r.code,
    contentType: r.contentType,
    title: r.title,
    courseId: r.courseId,
    status: r.status,
    requestedById: r.requestedById,
    createdAt: r.createdAt,
    blockers: approvable(r.contentType, r.draft),
  }));
}
export async function open(actor: K.Actor, id: string) {
  const r = await load(id);
  await mustReview(actor, r.courseId);
  return { ...r, blockers: approvable(r.contentType, r.draft) };
}
async function load(id: string) {
  const r = await K.prisma.a46AiApproval.findUnique({ where: { id } });
  if (!r || r.kind !== "plan") return K.fail(404, "Draft not found.");
  return r;
}
/** Approve (optionally with edits), reject (reason needed) or withdraw. Approving publishes; nothing else makes a draft visible to learners. */
export async function decide(
  actor: K.Actor,
  id: string,
  i: { decision: "approved" | "rejected" | "withdrawn"; note?: string; draft?: unknown },
) {
  const r = await load(id);
  const bad = approvalTransition(r.status, i.decision);
  if (bad) return K.fail(409, bad);
  if (i.decision === "withdrawn") {
    if (r.requestedById !== actor.id)
      return K.fail(403, "Only the person who asked for the draft can withdraw it.");
    return K.prisma.a46AiApproval.update({
      where: { id },
      data: { status: "withdrawn", decidedAt: new Date(), reviewerId: actor.id },
    });
  }
  await mustReview(actor, r.courseId);
  const p = reviewProblem({
    reviewerId: actor.id,
    requestedById: r.requestedById,
    to: i.decision,
    note: i.note,
    fourEyes: false,
    contentType: r.contentType,
  });
  if (p) return K.fail(400, p);
  if (i.decision === "rejected") {
    const row = await K.prisma.a46AiApproval.update({
      where: { id },
      data: {
        status: "rejected",
        note: i.note ?? null,
        reviewerId: actor.id,
        decidedAt: new Date(),
      },
    });
    await K.audit(actor.id, "ai.plan.reject", "A46AiApproval", id, {});
    return row;
  }
  const draft = i.draft ?? r.draft;
  const blockers = approvable(r.contentType, draft);
  if (blockers.length)
    return K.fail(422, `It cannot be approved yet: ${blockers.slice(0, 3).join(" ")}`);
  let appliedRef: string | null = null;
  const kind = KIND_OF[r.contentType];
  if (kind && r.courseId) {
    const lang =
      r.contentType === "translation" ? String((draft as { lang?: string }).lang ?? "en") : "en";
    const c = await K.prisma.a46AiContent.create({
      data: {
        kind,
        courseId: r.courseId,
        title: r.title,
        lang,
        payload: K.j(draft),
        approvalId: id,
        publishedById: actor.id,
      },
    });
    appliedRef = `content:${c.id}`;
  }
  const row = await K.prisma.a46AiApproval.update({
    where: { id },
    data: {
      status: "approved",
      draft: K.j(draft),
      note: i.note ?? null,
      reviewerId: actor.id,
      decidedAt: new Date(),
      appliedRef,
    },
  });
  if (r.forUserId)
    await K.notify(
      r.forUserId,
      "Your study plan is ready",
      `${r.title} was reviewed by your trainer and is now available.`,
    );
  await K.audit(actor.id, "ai.plan.approve", "A46AiApproval", id, {
    contentType: r.contentType,
    edited: !!i.draft,
  });
  return row;
}
/** Approved plans addressed to the learner. */
export async function mine(actor: K.Actor) {
  return K.prisma.a46AiApproval.findMany({
    where: { kind: "plan", forUserId: actor.id, status: "approved" },
    orderBy: { decidedAt: "desc" },
    take: 30,
    select: {
      id: true,
      title: true,
      contentType: true,
      draft: true,
      disclosure: true,
      decidedAt: true,
    },
  });
}
export async function stats(actor: K.Actor, courseId?: string) {
  await mustReview(actor, courseId ?? null);
  const g = await K.prisma.a46AiApproval.groupBy({
    by: ["status", "contentType"],
    where: { kind: "plan", ...(courseId ? { courseId } : {}) },
    _count: { _all: true },
  });
  return g
    .filter((x) => isPlanType(x.contentType))
    .map((x) => ({ status: x.status, contentType: x.contentType, count: x._count._all }));
}
