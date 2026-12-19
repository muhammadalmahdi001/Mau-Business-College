// A42 SKL — the practice engine shared by every skill service: authoring with answer-key validation, the learner view (key stripped), attempt submission (limits, time limit with accommodations, grading, mastery) and the access check.
import { prisma } from "./prisma.js";
import { fail, audit, mustBeStudent, mustBeRole, type Actor } from "./a42-kit.js";
import { canTeachCourse } from "./course-access.js";
import {
  KINDS,
  SKILL_OF_KIND,
  accessAdjustments,
  activityProblem,
  attemptState,
  configProblem,
  elapsedProblem,
  grade,
  publicConfig,
  scaled,
  updateMastery,
  type Kind,
} from "./a42-skl-rules.js";
const AUTHORS = [
  "TRAINER",
  "SUPER_ADMIN",
  "PROGRAMME_COORDINATOR",
  "DEPARTMENT_HEAD",
  "PRINCIPAL",
  "QA_OFFICER",
];
export async function author(
  actor: Actor,
  kind: Kind,
  i: {
    title: string;
    instructions: string;
    courseId?: string;
    unitId?: string;
    skill?: string;
    difficulty?: string;
    config: Record<string, unknown>;
    maxScore?: number;
    maxAttempts?: number;
    timeLimitMins?: number | null;
    publish?: boolean;
  },
) {
  mustBeRole(actor, AUTHORS, "Only trainers and programme staff can create practice activities.");
  const meta = {
    title: i.title,
    instructions: i.instructions,
    maxScore: i.maxScore ?? 10,
    maxAttempts: i.maxAttempts ?? 3,
    timeLimitMins: i.timeLimitMins ?? null,
    difficulty: i.difficulty ?? "medium",
  };
  const bad = activityProblem(meta) ?? configProblem(kind, i.config);
  if (bad) return fail(400, bad);
  if (i.courseId && actor.role === "TRAINER" && !(await canTeachCourse(actor, i.courseId)))
    return fail(403, "You don't teach this course.");
  const row = await prisma.practiceActivity.create({
    data: {
      kind,
      title: i.title.trim().slice(0, 160),
      instructions: i.instructions.trim().slice(0, 4000),
      courseId: i.courseId ?? null,
      unitId: i.unitId ?? null,
      skill: i.skill ?? SKILL_OF_KIND[kind],
      difficulty: meta.difficulty,
      config: i.config as object,
      maxScore: meta.maxScore,
      maxAttempts: meta.maxAttempts,
      timeLimitMins: meta.timeLimitMins,
      published: !!i.publish,
      createdById: actor.id,
    },
  });
  await audit(actor.id, "practice.create", "PracticeActivity", row.id, { kind });
  return { id: row.id, kind, published: row.published };
}
export async function loadActivity(id: string, kind?: Kind) {
  const a = await prisma.practiceActivity.findUnique({ where: { id } });
  if (!a || (kind && a.kind !== kind)) return fail(404, "Practice activity not found.");
  return a;
}
export async function mustManage(
  actor: Actor,
  a: { createdById: string; courseId: string | null },
) {
  if (
    a.createdById === actor.id ||
    ["SUPER_ADMIN", "PRINCIPAL", "QA_OFFICER", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD"].includes(
      actor.role,
    )
  )
    return;
  if (a.courseId && actor.role === "TRAINER" && (await canTeachCourse(actor, a.courseId))) return;
  return fail(403, "You can't change this activity.");
}
export async function setPublished(actor: Actor, id: string, published: boolean) {
  const a = await loadActivity(id);
  await mustManage(actor, a);
  const u = await prisma.practiceActivity.update({
    where: { id },
    data: { published, updatedAt: new Date() },
  });
  await audit(
    actor.id,
    published ? "practice.publish" : "practice.unpublish",
    "PracticeActivity",
    id,
  );
  return { id: u.id, published: u.published };
}
export async function list(
  actor: Actor,
  o: { kind?: Kind; skill?: string; courseId?: string } = {},
) {
  const staff = actor.role !== "STUDENT";
  const rows = await prisma.practiceActivity.findMany({
    where: {
      ...(staff ? {} : { published: true }),
      ...(o.kind ? { kind: o.kind } : {}),
      ...(o.skill ? { skill: o.skill } : {}),
      ...(o.courseId ? { courseId: o.courseId } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: {
      id: true,
      kind: true,
      title: true,
      skill: true,
      difficulty: true,
      maxScore: true,
      maxAttempts: true,
      timeLimitMins: true,
      published: true,
      courseId: true,
    },
  });
  return rows;
}
export async function forLearner(actor: Actor, id: string) {
  const st = await mustBeStudent(actor);
  const a = await loadActivity(id);
  if (!a.published) return fail(404, "Practice activity not found.");
  const [past, prof, prefs, acc] = await Promise.all([
    prisma.practiceAttempt.findMany({
      where: { activityId: id, studentId: st.id },
      orderBy: { attemptNo: "asc" },
      select: { attemptNo: true, finalScore: true, maxScore: true, submittedAt: true },
    }),
    prisma.accessibilityProfile.findUnique({ where: { userId: actor.id } }),
    prisma.userAccessibilityPreferences.findUnique({ where: { userId: actor.id } }),
    prisma.examAccommodation.findFirst({
      where: { studentUserId: actor.id, status: "approved" },
      orderBy: { extraTimeMinutes: "desc" },
      select: { extraTimeMinutes: true },
    }),
  ]);
  const extraPct = acc?.extraTimeMinutes
    ? Math.min(100, Math.round((acc.extraTimeMinutes / 60) * 25))
    : 0;
  const adj = accessAdjustments(
    {
      extraTimePct: extraPct,
      simplifiedUI: prof?.simplifiedUI,
      captions: prof?.captions,
      fontSize: prof?.fontSize ?? undefined,
      screenReader: prefs?.screenReaderOptimized,
      reducedMotion: prefs?.reducedMotion || prof?.reduceAnimations,
    },
    a.timeLimitMins,
  );
  return {
    id: a.id,
    kind: a.kind,
    title: a.title,
    instructions: a.instructions,
    skill: a.skill,
    difficulty: a.difficulty,
    maxScore: a.maxScore,
    config: publicConfig(a.kind, a.config as Record<string, unknown>),
    attempts: attemptState(a, past),
    adjustments: adj,
  };
}
export async function submit(
  actor: Actor,
  id: string,
  answers: Record<string, unknown>,
  startedAt?: Date,
  kind?: Kind,
  now = new Date(),
) {
  const st = await mustBeStudent(actor);
  const a = await loadActivity(id, kind);
  if (!a.published) return fail(404, "Practice activity not found.");
  if (JSON.stringify(answers ?? {}).length > 200_000) return fail(413, "That answer is too large.");
  const past = await prisma.practiceAttempt.findMany({
    where: { activityId: id, studentId: st.id },
    orderBy: { attemptNo: "asc" },
    select: { attemptNo: true, finalScore: true, maxScore: true, submittedAt: true },
  });
  const state = attemptState(a, past);
  if (!state.canAttempt) return fail(409, `You have used all ${a.maxAttempts} attempts.`);
  const acc = await prisma.examAccommodation.findFirst({
    where: { studentUserId: actor.id, status: "approved" },
    orderBy: { extraTimeMinutes: "desc" },
    select: { extraTimeMinutes: true },
  });
  const mult =
    1 +
    (acc?.extraTimeMinutes ? Math.min(100, Math.round((acc.extraTimeMinutes / 60) * 25)) : 0) / 100;
  const started = startedAt && startedAt <= now ? startedAt : now;
  const late = elapsedProblem(started, now, a.timeLimitMins, mult);
  if (late) return fail(409, late);
  const g = grade(a.kind, a.config as Record<string, unknown>, answers ?? {});
  const final = scaled(g, a.maxScore);
  const row = await prisma.practiceAttempt.create({
    data: {
      activityId: id,
      studentId: st.id,
      attemptNo: state.nextAttemptNo,
      answers: answers as object,
      autoScore: final,
      finalScore: final,
      maxScore: a.maxScore,
      feedback: g.feedback as unknown as object,
      status:
        a.kind === "programming" && !(answers as { runnerResults?: unknown }).runnerResults
          ? "awaiting_runner"
          : "graded",
      startedAt: started,
      submittedAt: now,
      durationSec: Math.round((now.getTime() - started.getTime()) / 1000),
    },
  });
  const pct = g.pct;
  const m = await prisma.skillMastery.findUnique({
    where: { studentId_skill: { studentId: st.id, skill: a.skill } },
  });
  const nx = updateMastery({ level: m?.level ?? 0, attempts: m?.attempts ?? 0 }, pct, a.difficulty);
  await prisma.skillMastery.upsert({
    where: { studentId_skill: { studentId: st.id, skill: a.skill } },
    create: {
      studentId: st.id,
      skill: a.skill,
      level: nx.level,
      attempts: nx.attempts,
      lastScorePct: nx.lastScorePct,
      status: nx.status,
    },
    update: {
      level: nx.level,
      attempts: nx.attempts,
      lastScorePct: nx.lastScorePct,
      status: nx.status,
      updatedAt: now,
    },
  });
  return {
    attemptId: row.id,
    attemptNo: row.attemptNo,
    score: final,
    max: a.maxScore,
    pct,
    feedback: g.feedback.map((f) => ({
      id: f.id,
      ok: f.ok,
      message: f.message,
      points: f.points,
      max: f.max,
    })),
    attemptsLeft: state.left - 1,
    mastery: { level: nx.level, status: nx.status },
  };
}
export const kindsList = () => KINDS;

/** Attempts carry only activityId (no relation), so activities are loaded in one extra query. */
export async function activitiesById(ids: string[]) {
  const rows = ids.length
    ? await prisma.practiceActivity.findMany({ where: { id: { in: [...new Set(ids)] } } })
    : [];
  return new Map(rows.map((a) => [a.id, a]));
}
