// A45 INT021 — assessment authenticity measures: the trainer chooses measures that make copied or outsourced work harder (oral follow-up, question variants, version history, drafts, invigilation); the service recommends measures from the assessment type and AI level and reports which course assessments have none.
import { prisma } from "./prisma.js";
import { measuresProblem, recommendMeasures, coverageLevel, MEASURES } from "./a45-int-rules.js";
import { declared as aiDecl } from "./assessment-ai-use-declarations-service.js";
import { fail, audit, assessmentCtx, mustTeachCourse, type Actor } from "./a45-int-kit.js";

export async function set(actor: Actor, assessmentId: string, measures: string[]) {
  const a = await assessmentCtx(assessmentId);
  await mustTeachCourse(actor, a.courseId);
  const bad = measuresProblem(measures);
  if (bad) fail(400, bad);
  const m = [...new Set(measures)];
  const row = await prisma.a45IntAuthenticityMeasure.upsert({
    where: { assessmentId },
    create: { assessmentId, measures: m as never, updatedById: actor.id },
    update: { measures: m as never, updatedById: actor.id, updatedAt: new Date() },
  });
  await audit(actor.id, "int.authenticity.set", "A45IntAuthenticityMeasure", row.id, {
    assessmentId,
    measures: m,
  });
  return { ...row, coverage: coverageLevel(m) };
}
export async function get(actor: Actor, assessmentId: string) {
  const a = await assessmentCtx(assessmentId);
  await mustTeachCourse(actor, a.courseId);
  const r = await prisma.a45IntAuthenticityMeasure.findUnique({ where: { assessmentId } });
  const chosen = r ? (r.measures as string[]) : [];
  return {
    measures: chosen,
    coverage: coverageLevel(chosen),
    recommended: (await recommend(actor, assessmentId)).filter((x) => !chosen.includes(x)),
    available: MEASURES,
  };
}
export async function recommend(actor: Actor, assessmentId: string): Promise<string[]> {
  const a = await assessmentCtx(assessmentId);
  await mustTeachCourse(actor, a.courseId);
  const ai = await aiDecl(assessmentId);
  return recommendMeasures({
    type: String(a.type),
    takeHome: a.durationMinutes == null,
    aiLevel: ai?.level ?? "none",
  });
}
export async function courseReport(actor: Actor, courseId: string) {
  await mustTeachCourse(actor, courseId);
  const as = await prisma.assessment.findMany({
    where: { courseId },
    select: { id: true, title: true },
    take: 500,
  });
  const rows = await prisma.a45IntAuthenticityMeasure.findMany({
    where: { assessmentId: { in: as.map((x) => x.id) } },
  });
  return as.map((a) => {
    const m = (rows.find((r) => r.assessmentId === a.id)?.measures as string[] | undefined) ?? [];
    return { assessmentId: a.id, title: a.title, measures: m, coverage: coverageLevel(m) };
  });
}
