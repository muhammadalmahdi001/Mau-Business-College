// A34 QUIZ046 — grade boundaries: percentage bands (e.g. Distinction/Credit/Pass/Fail) per quiz or per course; the learner's result shows their band.
import { prisma } from "./prisma.js";
import { bandFor, validateBands, type Band } from "./a34-quiz-rules.js";
import { audit, fail, teachingAssessment, teachingCourse } from "./a34-kit.js";

type Actor = { id: string; role: string };
export async function saveBoundaries(
  scope: { assessmentId?: string; courseId?: string },
  input: { name: string; bands: unknown },
  actor: Actor,
) {
  if (!!scope.assessmentId === !!scope.courseId)
    fail(400, "Give either an assessment or a course, not both.");
  const v = validateBands(input.bands);
  if (v.errors.length) fail(400, v.errors[0]);
  if (!input.name.trim()) fail(400, "Name the boundary set.");
  if (scope.assessmentId) await teachingAssessment(actor, scope.assessmentId);
  else await teachingCourse(actor, scope.courseId!);
  const where = scope.assessmentId
    ? { assessmentId: scope.assessmentId }
    : { courseId: scope.courseId };
  const existing = await prisma.gradeBoundarySet.findFirst({
    where,
    orderBy: { createdAt: "desc" },
  });
  const data = { name: input.name.trim(), bands: v.bands as unknown as object };
  const row = existing
    ? await prisma.gradeBoundarySet.update({ where: { id: existing.id }, data })
    : await prisma.gradeBoundarySet.create({ data: { ...where, ...data, createdById: actor.id } });
  await audit(actor.id, "GRADE_BOUNDARIES_SAVED", "GradeBoundarySet", row.id, {
    ...where,
    bands: v.bands.length,
  });
  return row;
}
export async function loadBands(
  assessmentId: string,
  courseId: string,
): Promise<{ name: string; bands: Band[]; scope: "assessment" | "course" } | null> {
  const a = await prisma.gradeBoundarySet.findFirst({
    where: { assessmentId },
    orderBy: { createdAt: "desc" },
  });
  if (a) return { name: a.name, bands: a.bands as unknown as Band[], scope: "assessment" };
  const c = await prisma.gradeBoundarySet.findFirst({
    where: { courseId },
    orderBy: { createdAt: "desc" },
  });
  return c ? { name: c.name, bands: c.bands as unknown as Band[], scope: "course" } : null;
}
/** The learner's band for a score; null when no boundaries are configured (older quizzes show no band). */
export async function gradeBandFor(
  assessment: { id: string; courseId: string; totalMarks: number },
  score: number | null,
) {
  if (score === null || assessment.totalMarks <= 0) return null;
  const set = await loadBands(assessment.id, assessment.courseId);
  if (!set) return null;
  const pct = (score / assessment.totalMarks) * 100;
  const b = bandFor(pct, set.bands);
  return b
    ? {
        label: b.label,
        from: b.min,
        to: b.max,
        percent: Math.round(pct * 10) / 10,
        set: set.name,
        scope: set.scope,
      }
    : null;
}
export async function boundariesFor(assessmentId: string, actor: Actor) {
  const a = await teachingAssessment(actor, assessmentId);
  return loadBands(a.id, a.courseId);
}
/** Distribution of a quiz's official results across its bands (staff). */
export async function bandDistribution(assessmentId: string, actor: Actor) {
  const a = await teachingAssessment(actor, assessmentId);
  const set = await loadBands(a.id, a.courseId);
  if (!set) return fail(404, "No grade boundaries are set for this quiz or its course.");
  const best = new Map<string, number>();
  for (const s of await prisma.submission.findMany({
    where: { assessmentId, score: { not: null } },
    select: { studentUserId: true, score: true },
    take: 20_000,
  }))
    best.set(s.studentUserId, Math.max(best.get(s.studentUserId) ?? 0, s.score as number));
  const counts = new Map(set.bands.map((b) => [b.label, 0]));
  for (const sc of best.values()) {
    const b = bandFor((sc / a.totalMarks) * 100, set.bands);
    if (b) counts.set(b.label, (counts.get(b.label) ?? 0) + 1);
  }
  return {
    set: set.name,
    learners: best.size,
    distribution: set.bands.map((b) => ({ ...b, count: counts.get(b.label) ?? 0 })),
  };
}
