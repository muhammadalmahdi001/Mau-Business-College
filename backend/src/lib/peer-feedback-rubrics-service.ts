// A44 COL025 — peer-feedback rubrics: a trainer defines criteria for peer feedback, learners score a classmate (never themselves, once each), and each person sees an anonymous average per criterion.
import { prisma } from "./prisma.js";
import {
  rubricProblems,
  rubricScore,
  peerTotals,
  mayReviewPeer,
  type Criterion,
} from "./a44-col-rules.js";
import {
  fail,
  audit,
  notify,
  j,
  mustTeachCourse,
  mustOpenCourse,
  enrolledUserIds,
  asArray,
  asObj,
  type Actor,
} from "./a44-kit.js";

export async function create(
  actor: Actor,
  courseId: string,
  input: { title: string; criteria: Criterion[]; topicId?: string },
) {
  await mustTeachCourse(actor, courseId);
  const p = rubricProblems(input.criteria);
  if (p.length) fail(400, p[0]);
  if (input.title.trim().length < 3) fail(400, "Give the rubric a title.");
  return prisma.a44PeerRubric.create({
    data: {
      courseId,
      topicId: input.topicId ?? null,
      title: input.title.trim(),
      criteria: j(input.criteria),
      createdById: actor.id,
    },
  });
}
export async function forCourse(actor: Actor, courseId: string) {
  await mustOpenCourse(actor, courseId);
  return prisma.a44PeerRubric.findMany({
    where: { courseId },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
}
export async function submit(
  actor: Actor,
  rubricId: string,
  revieweeId: string,
  scores: Record<string, number>,
  comment?: string,
) {
  const r = await prisma.a44PeerRubric.findUnique({ where: { id: rubricId } });
  if (!r) return fail(404, "Rubric not found.");
  await mustOpenCourse(actor, r.courseId);
  if (!mayReviewPeer(actor.id, revieweeId)) fail(400, "You can't review yourself.");
  const users = await enrolledUserIds(r.courseId);
  if (!users.includes(actor.id) || !users.includes(revieweeId))
    fail(403, "Both people must be learners in this course.");
  const crit = asArray<Criterion>(r.criteria);
  const sc = rubricScore(crit, scores, 100);
  if (sc.missing.length) fail(400, `Score every criterion (missing ${sc.missing.join(", ")}).`);
  if (sc.over.length) fail(400, `Scores out of range: ${sc.over.join(", ")}.`);
  if (!comment || comment.trim().length < 10)
    fail(400, "Add a comment of at least 10 characters so the feedback is useful.");
  const f = await prisma.a44PeerFeedback.upsert({
    where: { rubricId_reviewerId_revieweeId: { rubricId, reviewerId: actor.id, revieweeId } },
    update: { scores: j(scores), comment, total: sc.percent },
    create: {
      rubricId,
      reviewerId: actor.id,
      revieweeId,
      scores: j(scores),
      comment,
      total: sc.percent,
    },
  });
  await notify(
    revieweeId,
    "You received peer feedback",
    `A classmate reviewed you using "${r.title}".`,
  );
  await audit(actor.id, "col.peer_feedback.submit", "A44PeerFeedback", f.id, { rubricId });
  return { id: f.id, percent: sc.percent };
}
/** What I received: averages and comments with no reviewer names. */
export async function received(actor: Actor, rubricId: string) {
  const r = await prisma.a44PeerRubric.findUnique({ where: { id: rubricId } });
  if (!r) return fail(404, "Rubric not found.");
  await mustOpenCourse(actor, r.courseId);
  const rows = await prisma.a44PeerFeedback.findMany({ where: { rubricId, revieweeId: actor.id } });
  return {
    ...peerTotals(
      asArray<Criterion>(r.criteria),
      rows.map((x) => ({
        reviewerId: x.reviewerId,
        scores: asObj(x.scores) as Record<string, number>,
      })),
    ),
    comments: rows.map((x) => x.comment).filter(Boolean),
  };
}
export async function toDo(actor: Actor, rubricId: string) {
  const r = await prisma.a44PeerRubric.findUnique({ where: { id: rubricId } });
  if (!r) return fail(404, "Rubric not found.");
  await mustOpenCourse(actor, r.courseId);
  const done = new Set(
    (
      await prisma.a44PeerFeedback.findMany({
        where: { rubricId, reviewerId: actor.id },
        select: { revieweeId: true },
      })
    ).map((x) => x.revieweeId),
  );
  return (await enrolledUserIds(r.courseId))
    .filter((u) => u !== actor.id)
    .map((u) => ({ revieweeId: u, done: done.has(u) }));
}
export async function coverage(actor: Actor, rubricId: string) {
  const r = await prisma.a44PeerRubric.findUnique({ where: { id: rubricId } });
  if (!r) return fail(404, "Rubric not found.");
  await mustTeachCourse(actor, r.courseId);
  const users = await enrolledUserIds(r.courseId);
  const rows = await prisma.a44PeerFeedback.findMany({ where: { rubricId } });
  return {
    learners: users.length,
    reviews: rows.length,
    withoutFeedback: users.filter((u) => !rows.some((x) => x.revieweeId === u)).length,
    withoutGiving: users.filter((u) => !rows.some((x) => x.reviewerId === u)).length,
  };
}
