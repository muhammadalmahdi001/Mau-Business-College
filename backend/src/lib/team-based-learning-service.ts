// A44 COL033 — team-based learning activities: staff define phases (individual readiness, team readiness, application) with weights, record scores per person or per team, and learners see their blended result and the team gain.
import { prisma } from "./prisma.js";
import { tblPhaseProblems, tblResult, teamGain } from "./a44-col-rules.js";
import {
  fail,
  audit,
  j,
  mustTeachCourse,
  mustOpenCourse,
  teachesCourse,
  asArray,
  type Actor,
} from "./a44-kit.js";

type Phase = { key: string; title: string; weight: number };
export const DEFAULT_PHASES: Phase[] = [
  { key: "individual_readiness", title: "Individual readiness test", weight: 30 },
  { key: "team_readiness", title: "Team readiness test", weight: 30 },
  { key: "application", title: "Application exercise", weight: 40 },
];
export async function create(
  actor: Actor,
  courseId: string,
  title: string,
  phases: Phase[] = DEFAULT_PHASES,
) {
  await mustTeachCourse(actor, courseId);
  if (title.trim().length < 3) fail(400, "Give the activity a title.");
  const p = tblPhaseProblems(phases);
  if (p.length) fail(400, p[0]);
  const a = await prisma.a44TeamActivity.create({
    data: { courseId, title: title.trim(), phases: j(phases), createdById: actor.id },
  });
  await audit(actor.id, "col.tbl.create", "A44TeamActivity", a.id, { courseId });
  return a;
}
export async function open(actor: Actor, activityId: string) {
  const a = await prisma.a44TeamActivity.findUnique({ where: { id: activityId } });
  if (!a) return fail(404, "Activity not found.");
  await mustTeachCourse(actor, a.courseId);
  if (a.status !== "draft") fail(409, "Already opened.");
  return prisma.a44TeamActivity.update({ where: { id: a.id }, data: { status: "open" } });
}
export async function record(
  actor: Actor,
  activityId: string,
  input: { groupId: string; phase: string; score: number; userId?: string },
) {
  const a = await prisma.a44TeamActivity.findUnique({ where: { id: activityId } });
  if (!a) return fail(404, "Activity not found.");
  await mustTeachCourse(actor, a.courseId);
  if (a.status !== "open") fail(409, "Open the activity before recording scores.");
  const phases = asArray<Phase>(a.phases);
  if (!phases.some((p) => p.key === input.phase)) fail(400, "Unknown phase.");
  if (input.score < 0 || input.score > 100) fail(400, "Scores are 0 to 100.");
  const g = await prisma.a44Group.findUnique({ where: { id: input.groupId } });
  if (!g || g.courseId !== a.courseId) return fail(404, "That group is not in this course.");
  if (
    input.userId &&
    !(await prisma.a44GroupMember.findFirst({
      where: { groupId: g.id, userId: input.userId, status: "active" },
    }))
  )
    fail(400, "That person is not in the group.");
  return prisma.a44TeamScore.create({
    data: {
      activityId,
      groupId: g.id,
      userId: input.userId ?? null,
      phase: input.phase,
      score: input.score,
    },
  });
}
export async function myResult(actor: Actor, activityId: string) {
  const a = await prisma.a44TeamActivity.findUnique({ where: { id: activityId } });
  if (!a) return fail(404, "Activity not found.");
  await mustOpenCourse(actor, a.courseId);
  const m = await prisma.a44GroupMember.findFirst({
    where: {
      userId: actor.id,
      status: "active",
      groupId: {
        in: (
          await prisma.a44Group.findMany({ where: { courseId: a.courseId }, select: { id: true } })
        ).map((g) => g.id),
      },
    },
  });
  if (!m) return { activity: a.title, inTeam: false };
  const scores = await prisma.a44TeamScore.findMany({ where: { activityId } });
  const r = tblResult(asArray<Phase>(a.phases), scores, actor.id, m.groupId);
  const ind = scores.filter(
    (s) => s.groupId === m.groupId && s.phase === "individual_readiness" && s.userId,
  );
  const team = scores
    .filter((s) => s.groupId === m.groupId && s.phase === "team_readiness" && !s.userId)
    .pop();
  const avg = ind.length ? ind.reduce((s, x) => s + x.score, 0) / ind.length : null;
  return {
    activity: a.title,
    inTeam: true,
    ...r,
    gain: avg != null && team ? teamGain(avg, team.score) : null,
  };
}
export async function summary(actor: Actor, activityId: string) {
  const a = await prisma.a44TeamActivity.findUnique({ where: { id: activityId } });
  if (!a) return fail(404, "Activity not found.");
  if (!(await teachesCourse(actor, a.courseId))) fail(403, "Not allowed.");
  const scores = await prisma.a44TeamScore.findMany({ where: { activityId } });
  return asArray<Phase>(a.phases).map((p) => {
    const v = scores.filter((s) => s.phase === p.key).map((s) => s.score);
    return {
      phase: p.key,
      title: p.title,
      weight: p.weight,
      entries: v.length,
      average: v.length ? Math.round((v.reduce((x, y) => x + y, 0) / v.length) * 10) / 10 : null,
    };
  });
}
