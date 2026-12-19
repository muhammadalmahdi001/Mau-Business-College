// A43 CNT054 — interactive diagrams and learning activities: matching, ordering, hotspot and flow-chart activities are authored with validation, played by learners and graded with feedback.
import { prisma } from "./prisma.js";
import { validateActivity, gradeActivity, type Activity } from "./a43-cnt-rules.js";
import { mustTeachLesson, mustSeeLesson, isStaffRole, fail, type Actor } from "./a43-kit.js";
export async function create(
  actor: Actor,
  lessonId: string,
  input: { title: string; spec: Activity },
) {
  await mustTeachLesson(actor, lessonId);
  const p = validateActivity(input.spec);
  if (p.length) fail(400, p.join(" "));
  const position = await prisma.a43LessonActivity.count({ where: { lessonId } });
  return prisma.a43LessonActivity.create({
    data: {
      lessonId,
      kind: input.spec.kind,
      title: input.title.slice(0, 150),
      spec: input.spec as never,
      position,
      createdById: actor.id,
    },
  });
}
/** What a learner receives: answers are shuffled or stripped so the key is not in the page. */
export async function forLearner(actor: Actor, lessonId: string) {
  await mustSeeLesson(actor, lessonId);
  const rows = await prisma.a43LessonActivity.findMany({
    where: { lessonId },
    orderBy: { position: "asc" },
  });
  const staff = isStaffRole(actor.role);
  return rows.map((r) => {
    const s = r.spec as unknown as Activity;
    const view: Record<string, unknown> = staff
      ? { ...s }
      : s.kind === "match"
        ? {
            kind: s.kind,
            lefts: s.pairs?.map((p) => p.left),
            rights: [...(s.pairs?.map((p) => p.right) ?? [])].sort(),
          }
        : s.kind === "order"
          ? { kind: s.kind, items: [...(s.items ?? [])].sort((a, b) => a.localeCompare(b)) }
          : s.kind === "hotspot"
            ? { kind: s.kind, targets: s.spots?.map((x) => x.label) }
            : { kind: s.kind, nodes: s.nodes?.map((n) => ({ id: n.id, label: n.label })) };
    return { id: r.id, title: r.title, kind: r.kind, view };
  });
}
export async function attempt(actor: Actor, activityId: string, response: Record<string, unknown>) {
  const a = await prisma.a43LessonActivity.findUnique({ where: { id: activityId } });
  if (!a) return fail(404, "Activity not found.");
  await mustSeeLesson(actor, a.lessonId);
  const g = gradeActivity(a.spec as unknown as Activity, response);
  await prisma.a43ActivityAttempt.create({
    data: {
      activityId,
      userId: actor.id,
      score: g.score,
      maxScore: g.max,
      response: response as never,
    },
  });
  return {
    score: g.score,
    max: g.max,
    percent: g.max ? Math.round((g.score / g.max) * 100) : 0,
    feedback: g.detail,
  };
}
export async function results(actor: Actor, activityId: string) {
  const a = await prisma.a43LessonActivity.findUnique({ where: { id: activityId } });
  if (!a) return fail(404, "Activity not found.");
  await mustTeachLesson(actor, a.lessonId);
  const rows = await prisma.a43ActivityAttempt.findMany({ where: { activityId }, take: 5000 });
  const users = new Set(rows.map((r) => r.userId));
  const best = [...users].map((u) =>
    Math.max(
      ...rows.filter((r) => r.userId === u).map((r) => (r.maxScore ? r.score / r.maxScore : 0)),
    ),
  );
  return {
    attempts: rows.length,
    learners: users.size,
    averageBest: best.length
      ? Math.round((best.reduce((s, x) => s + x, 0) / best.length) * 100)
      : 0,
  };
}
