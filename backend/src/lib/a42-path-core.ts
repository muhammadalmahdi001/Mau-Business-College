// A42 PATH — shared loaders for the learning-path services: the path with its steps and unlock rules, a learner's facts (completed units, best scores, attendance, competency levels, RPL credit) and visibility checks.
import { prisma } from "./prisma.js";
import { fail, mustBeStudent, PATH_MANAGERS, type Actor } from "./a42-kit.js";
import { DEFAULT_RULE, type LearnerFacts, type StepFact, type StepRule } from "./a42-path-rules.js";
export type LoadedPath = Awaited<ReturnType<typeof loadPath>>;
export async function loadPath(pathId: string) {
  const p = await prisma.learningPath.findUnique({
    where: { id: pathId },
    include: {
      steps: {
        orderBy: { order: "asc" },
        include: { unit: { select: { id: true, code: true, title: true } } },
      },
      programme: { select: { id: true, name: true } },
    },
  });
  if (!p) return fail(404, "Learning path not found.");
  const rules = await prisma.pathStepRule.findMany({ where: { pathId } });
  const meta = await prisma.pathMeta.findUnique({ where: { pathId } });
  return { ...p, rules, meta };
}
export const ruleFromRow = (r: {
  mode: string;
  prerequisiteUnitIds: unknown;
  requirePreviousComplete: boolean;
  minScore: number | null;
  scoreUnitId: string | null;
  releaseAt: Date | null;
  releaseAfterStepId: string | null;
  releaseAfterDays: number | null;
  minAttendancePct: number | null;
  competencyIds: unknown;
  minCompetencyLevel: string;
  mandatory: boolean;
}): StepRule => ({
  ...DEFAULT_RULE,
  mode: r.mode === "sequential" ? "sequential" : "free",
  prerequisiteUnitIds: (r.prerequisiteUnitIds as string[]) ?? [],
  requirePreviousComplete: r.requirePreviousComplete,
  minScore: r.minScore,
  scoreUnitId: r.scoreUnitId,
  releaseAt: r.releaseAt,
  releaseAfterStepId: r.releaseAfterStepId,
  releaseAfterDays: r.releaseAfterDays,
  minAttendancePct: r.minAttendancePct,
  competencyIds: (r.competencyIds as string[]) ?? [],
  minCompetencyLevel: r.minCompetencyLevel,
  mandatory: r.mandatory,
});
export function stepFacts(p: LoadedPath): StepFact[] {
  return p.steps.map((s) => {
    const r = p.rules.find((x) => x.stepId === s.id);
    return {
      id: s.id,
      unitId: s.unitId,
      order: s.order,
      isOptional: s.isOptional,
      rule: r ? ruleFromRow(r) : { mandatory: !s.isOptional },
    };
  });
}
export const titles = (p: LoadedPath) => (id: string) =>
  p.steps.find((s) => s.unitId === id)?.unit.title ?? id;
export const canSee = (actor: Actor, p: { isPublished: boolean }) =>
  p.isPublished ||
  (PATH_MANAGERS as readonly string[]).includes(actor.role) ||
  actor.role === "TRAINER";
/** Best graded percentage per unit from assessments and assignments in the unit's courses. */
export async function unitScores(userId: string, unitIds: string[]) {
  const subs = await prisma.submission.findMany({
    where: {
      studentUserId: userId,
      score: { not: null },
      isDraft: false,
      OR: [
        { assessment: { course: { unitId: { in: unitIds } } } },
        { assignment: { course: { unitId: { in: unitIds } } } },
      ],
    },
    select: {
      score: true,
      assessment: { select: { totalMarks: true, course: { select: { unitId: true } } } },
      assignment: { select: { totalMarks: true, course: { select: { unitId: true } } } },
    },
    take: 5000,
  });
  const best: Record<string, number> = {};
  for (const s of subs) {
    const unit = s.assessment?.course.unitId ?? s.assignment?.course.unitId,
      total = s.assessment?.totalMarks ?? s.assignment?.totalMarks;
    if (!unit || !total || s.score == null) continue;
    const pct = Math.max(0, Math.min(100, (s.score / total) * 100));
    best[unit] = Math.max(best[unit] ?? 0, pct);
  }
  return best;
}
export async function attendancePct(studentId: string) {
  const rows = await prisma.attendanceRecord.findMany({
    where: { studentId },
    select: { present: true, status: true },
    take: 5000,
  });
  const counted = rows.filter((r) => r.status !== "EXCUSED");
  return counted.length ? (counted.filter((r) => r.present).length / counted.length) * 100 : null;
}
export async function rplCredited(studentId: string, programmeId: string): Promise<string[]> {
  const st = await prisma.student.findUnique({
    where: { id: studentId },
    select: { user: { select: { email: true } } },
  });
  if (!st) return [];
  const apps = await prisma.rplApplication.findMany({
    where: {
      applicantEmail: st.user.email,
      programmeId,
      decision: { in: ["approved", "granted", "credited"] },
    },
    select: { creditedUnits: true },
  });
  return [...new Set(apps.flatMap((a) => a.creditedUnits))];
}
export async function learnerFacts(
  studentId: string,
  userId: string,
  programmeId: string,
  unitIds: string[],
  now = new Date(),
): Promise<LearnerFacts> {
  const [enr, scores, att, recs, credited, prog] = await Promise.all([
    prisma.enrollment.findMany({
      where: { studentId, unitId: { in: unitIds } },
      select: { unitId: true, status: true, createdAt: true },
    }),
    unitScores(userId, unitIds),
    attendancePct(studentId),
    prisma.competencyRecord.findMany({
      where: { studentId },
      select: { competencyId: true, level: true },
    }),
    rplCredited(studentId, programmeId),
    prisma.lessonProgress.findMany({
      where: { studentId, lesson: { module: { course: { unitId: { in: unitIds } } } } },
      select: {
        completedAt: true,
        lesson: { select: { module: { select: { course: { select: { unitId: true } } } } } },
      },
      take: 5000,
    }),
  ]);
  const completed = [...new Set(enr.filter((e) => e.status === "completed").map((e) => e.unitId))];
  const level: Record<string, string> = {};
  const rank = (l: string) =>
    ({ not_yet: 0, developing: 1, competent: 2, proficient: 3, advanced: 3 })[l] ?? 0;
  for (const r of recs)
    if (rank(r.level) >= rank(level[r.competencyId] ?? "not_yet")) level[r.competencyId] = r.level;
  const at: Record<string, Date> = {};
  for (const p of prog) {
    const u = p.lesson.module.course.unitId;
    if (!at[u] || p.completedAt > at[u]) at[u] = p.completedAt;
  }
  return {
    now,
    completedUnitIds: completed,
    creditedUnitIds: credited,
    bestScoreByUnit: scores,
    attendancePct: att,
    competencyLevels: level,
    stepCompletedAt: Object.fromEntries(Object.entries(at)),
  };
}
/** stepCompletedAt is keyed by unit above; the rules key it by step, so translate. */
export const byStep = (p: LoadedPath, f: LearnerFacts): LearnerFacts => ({
  ...f,
  stepCompletedAt: Object.fromEntries(
    p.steps
      .filter((s) => f.stepCompletedAt?.[s.unitId])
      .map((s) => [s.id, f.stepCompletedAt![s.unitId]]),
  ),
});
export async function myFacts(actor: Actor, p: LoadedPath, now = new Date()) {
  const st = await mustBeStudent(actor);
  const full = await prisma.student.findUnique({
    where: { id: st.id },
    select: { programmeId: true },
  });
  return {
    student: st,
    facts: byStep(
      p,
      await learnerFacts(
        st.id,
        st.userId,
        full!.programmeId,
        p.steps.map((s) => s.unitId),
        now,
      ),
    ),
  };
}
export async function studentById(studentId: string) {
  const s = await prisma.student.findUnique({
    where: { id: studentId },
    select: { id: true, userId: true, fullName: true, programmeId: true },
  });
  return s ?? fail(404, "Learner not found.");
}
