// A44 COL016 — discussion rubrics: a trainer defines weighted criteria for a topic, learners see them before they post, and the rubric turns criterion scores into the mark.
import { prisma } from "./prisma.js";
import { rubricProblems, rubricScore, type Criterion } from "./a44-col-rules.js";
import {
  fail,
  audit,
  j,
  topicCtx,
  mustTeachCourse,
  mustOpenCourse,
  asArray,
  type Actor,
} from "./a44-kit.js";

export const STARTER: Criterion[] = [
  { key: "content", label: "Accuracy and depth of content", max: 10, weight: 3 },
  { key: "evidence", label: "Use of sources or evidence", max: 5, weight: 2 },
  { key: "peers", label: "Quality of replies to peers", max: 5, weight: 2 },
  { key: "clarity", label: "Clarity and tone", max: 5, weight: 1 },
];
export async function set(actor: Actor, topicId: string, criteria: Criterion[]) {
  const t = await topicCtx(topicId);
  await mustTeachCourse(actor, t.courseId);
  const p = rubricProblems(criteria);
  if (p.length) fail(400, p[0]);
  const graded = await prisma.a44DiscussionGrade.count({ where: { topicId } });
  if (graded)
    fail(409, "Marks have been given; changing the rubric now would make them inconsistent.");
  await prisma.a44Topic.update({ where: { id: topicId }, data: { rubric: j(criteria) } });
  await audit(actor.id, "col.rubric.set", "A44Topic", topicId, { criteria: criteria.length });
  return { topicId, criteria };
}
export async function view(actor: Actor, topicId: string) {
  const t = await topicCtx(topicId);
  await mustOpenCourse(actor, t.courseId);
  const c = asArray<Criterion>(t.rubric);
  return {
    topicId,
    gradeMax: t.gradeMax,
    criteria: c,
    totalPoints: c.reduce((s, x) => s + x.max, 0),
  };
}
export async function preview(actor: Actor, topicId: string, scores: Record<string, number>) {
  const t = await topicCtx(topicId);
  await mustTeachCourse(actor, t.courseId);
  const c = asArray<Criterion>(t.rubric);
  if (!c.length) fail(400, "This topic has no rubric.");
  return rubricScore(c, scores, t.gradeMax);
}
export const starter = () => STARTER;
