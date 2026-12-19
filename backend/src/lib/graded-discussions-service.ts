// A44 COL015 — graded discussions: a trainer marks a topic as graded with a maximum and due date, sees a participation-based suggestion per learner, enters marks (or rubric scores) and learners see their own result.
import { prisma } from "./prisma.js";
import { participationMark, rubricScore, type Criterion } from "./a44-col-rules.js";
import {
  fail,
  audit,
  notify,
  j,
  topicCtx,
  mustTeachCourse,
  mustOpenCourse,
  enrolledUserIds,
  namesOf,
  asArray,
  type Actor,
} from "./a44-kit.js";

export async function enable(
  actor: Actor,
  topicId: string,
  o: { gradeMax: number; dueAt?: Date | null },
) {
  const t = await topicCtx(topicId);
  await mustTeachCourse(actor, t.courseId);
  if (!(o.gradeMax > 0 && o.gradeMax <= 1000))
    fail(400, "The maximum mark must be between 1 and 1000.");
  await prisma.a44Topic.update({
    where: { id: topicId },
    data: { graded: true, gradeMax: Math.round(o.gradeMax), dueAt: o.dueAt ?? null },
  });
  await audit(actor.id, "col.topic.grade_on", "A44Topic", topicId, o);
  return { topicId, graded: true, gradeMax: o.gradeMax };
}
async function postsByUser(topicId: string) {
  const metas = await prisma.a44PostMeta.findMany({
    where: { topicId, hidden: false },
    select: { postId: true },
    take: 3000,
  });
  const posts = await prisma.forumPost.findMany({
    where: { id: { in: metas.map((m) => m.postId) } },
    select: { authorId: true, body: true, parentId: true },
    take: 3000,
  });
  const by = new Map<string, { body: string; isReply: boolean }[]>();
  for (const p of posts) {
    const a = by.get(p.authorId) ?? [];
    a.push({ body: p.body, isReply: !!p.parentId });
    by.set(p.authorId, a);
  }
  return by;
}
export async function suggestions(
  actor: Actor,
  topicId: string,
  o = { minPosts: 1, minReplies: 2, minWords: 15 },
) {
  const t = await topicCtx(topicId);
  await mustTeachCourse(actor, t.courseId);
  if (!t.graded) fail(409, "Turn grading on for this topic first.");
  const by = await postsByUser(topicId);
  const users = await enrolledUserIds(t.courseId);
  const names = await namesOf(users);
  const grades = await prisma.a44DiscussionGrade.findMany({ where: { topicId } });
  const gm = new Map(grades.map((g) => [g.studentUserId, g]));
  return users
    .map((u) => {
      const s = participationMark(by.get(u) ?? [], o, t.gradeMax);
      return {
        userId: u,
        name: names.get(u) ?? "Learner",
        ...s,
        graded: gm.has(u),
        score: gm.get(u)?.score ?? null,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}
export async function grade(
  actor: Actor,
  topicId: string,
  studentUserId: string,
  input: { score?: number; rubricScores?: Record<string, number>; feedback?: string },
) {
  const t = await topicCtx(topicId);
  await mustTeachCourse(actor, t.courseId);
  if (!t.graded) fail(409, "This topic is not graded.");
  if (!(await enrolledUserIds(t.courseId)).includes(studentUserId))
    fail(400, "That learner is not in this course.");
  const crit = asArray<Criterion>(t.rubric);
  let score = input.score;
  let rs: Record<string, number> | null = null;
  if (input.rubricScores) {
    if (!crit.length) fail(400, "This topic has no rubric.");
    const r = rubricScore(crit, input.rubricScores, t.gradeMax);
    if (r.missing.length) fail(400, `Score every criterion (missing ${r.missing.join(", ")}).`);
    if (r.over.length) fail(400, `Scores out of range: ${r.over.join(", ")}.`);
    score = r.total;
    rs = input.rubricScores;
  }
  if (score == null || score < 0 || score > t.gradeMax)
    return fail(400, `Give a mark from 0 to ${t.gradeMax}.`);
  const g = await prisma.a44DiscussionGrade.upsert({
    where: { topicId_studentUserId: { topicId, studentUserId } },
    update: {
      score,
      rubricScores: j(rs ?? {}),
      feedback: input.feedback ?? null,
      graderId: actor.id,
      gradedAt: new Date(),
    },
    create: {
      topicId,
      studentUserId,
      score,
      rubricScores: j(rs ?? {}),
      feedback: input.feedback ?? null,
      graderId: actor.id,
    },
  });
  await notify(
    studentUserId,
    `Discussion graded: ${t.title}`,
    `You scored ${score} / ${t.gradeMax}.`,
  );
  await audit(actor.id, "col.discussion.grade", "A44DiscussionGrade", g.id, { score });
  return g;
}
export async function myResult(actor: Actor, topicId: string) {
  const t = await topicCtx(topicId);
  await mustOpenCourse(actor, t.courseId);
  if (!t.graded) return { graded: false };
  const g = await prisma.a44DiscussionGrade.findUnique({
    where: { topicId_studentUserId: { topicId, studentUserId: actor.id } },
  });
  return {
    graded: true,
    gradeMax: t.gradeMax,
    dueAt: t.dueAt,
    result: g
      ? { score: g.score, feedback: g.feedback, rubricScores: g.rubricScores, gradedAt: g.gradedAt }
      : null,
  };
}
export async function gradebook(actor: Actor, courseId: string) {
  await mustTeachCourse(actor, courseId);
  const ts = await prisma.a44Topic.findMany({ where: { courseId, graded: true }, take: 100 });
  const gs = await prisma.a44DiscussionGrade.findMany({
    where: { topicId: { in: ts.map((t) => t.id) } },
  });
  return ts.map((t) => {
    const rows = gs.filter((g) => g.topicId === t.id);
    return {
      topicId: t.id,
      title: t.title,
      gradeMax: t.gradeMax,
      graded: rows.length,
      average: rows.length
        ? Math.round((rows.reduce((s, r) => s + r.score, 0) / rows.length) * 10) / 10
        : null,
    };
  });
}
