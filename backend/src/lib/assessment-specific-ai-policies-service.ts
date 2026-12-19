// A45 AI076 — assessment-specific AI policies: the trainer of the course (or the exam office) sets, for one assessment, whether AI is off, limited to named features or open, optionally only inside a time window; learners can read the rule that applies to them.
import { prisma } from "./prisma.js";
import { assessmentPolicyProblem, ASSESSMENT_MODES } from "./a45-ai-rules.js";
import { AI_CATALOG_KEYS } from "./a45-ai-catalog.js";
import {
  fail,
  audit,
  mustTeachCourse,
  mustOpenCourse,
  teachesCourse,
  type Actor,
} from "./a45-ai-kit.js";

export type PolicyInput = {
  mode: string;
  allowedFeatures?: string[];
  windowStart?: Date | null;
  windowEnd?: Date | null;
  note?: string | null;
};
const courseOf = async (assessmentId: string) => {
  const a = await prisma.assessment.findUnique({
    where: { id: assessmentId },
    select: { courseId: true, title: true },
  });
  return a ?? fail(404, "Assessment not found.");
};
export async function set(actor: Actor, assessmentId: string, i: PolicyInput) {
  const a = await courseOf(assessmentId);
  await mustTeachCourse(actor, a.courseId);
  const allowed = i.mode === "limited" ? [...new Set(i.allowedFeatures ?? [])] : [];
  const bad = assessmentPolicyProblem({
    mode: i.mode,
    allowedFeatures: allowed,
    windowStart: i.windowStart ?? null,
    windowEnd: i.windowEnd ?? null,
  });
  if (bad) fail(400, bad);
  const unknown = allowed.filter((f) => !AI_CATALOG_KEYS.includes(f));
  if (unknown.length) fail(400, `Unknown AI feature(s): ${unknown.join(", ")}.`);
  const data = {
    mode: i.mode,
    allowedFeatures: allowed as never,
    windowStart: i.windowStart ?? null,
    windowEnd: i.windowEnd ?? null,
    note: i.note ?? null,
    updatedById: actor.id,
  };
  const row = await prisma.a45AiAssessmentPolicy.upsert({
    where: { assessmentId },
    create: { assessmentId, ...data },
    update: { ...data, updatedAt: new Date() },
  });
  await audit(actor.id, "ai.assessment.policy", "A45AiAssessmentPolicy", row.id, {
    assessmentId,
    mode: i.mode,
    allowed,
  });
  return row;
}
export async function get(actor: Actor, assessmentId: string) {
  const a = await courseOf(assessmentId);
  await mustOpenCourse(actor, a.courseId);
  const p = await prisma.a45AiAssessmentPolicy.findUnique({ where: { assessmentId } });
  const effective = p ? p.mode : "none";
  return {
    assessmentId,
    title: a.title,
    policy: p,
    effective,
    explanation: !p
      ? "No policy is set, so AI help is off while you sit this assessment."
      : p.mode === "open"
        ? "AI help is allowed."
        : p.mode === "limited"
          ? `Only these AI features are allowed: ${(p.allowedFeatures as string[]).join(", ")}.`
          : "AI help is not allowed.",
  };
}
export async function listForCourse(actor: Actor, courseId: string) {
  await mustTeachCourse(actor, courseId);
  const as = await prisma.assessment.findMany({
    where: { courseId },
    select: { id: true, title: true },
    take: 300,
  });
  const ps = await prisma.a45AiAssessmentPolicy.findMany({
    where: { assessmentId: { in: as.map((a) => a.id) } },
  });
  const m = new Map(ps.map((p) => [p.assessmentId, p]));
  return as.map((a) => ({
    assessmentId: a.id,
    title: a.title,
    mode: m.get(a.id)?.mode ?? "none",
    set: m.has(a.id),
  }));
}
export async function remove(actor: Actor, assessmentId: string) {
  const a = await courseOf(assessmentId);
  await mustTeachCourse(actor, a.courseId);
  const r = await prisma.a45AiAssessmentPolicy.deleteMany({ where: { assessmentId } });
  if (!r.count) return fail(404, "No policy to remove.");
  await audit(actor.id, "ai.assessment.policy.remove", "A45AiAssessmentPolicy", assessmentId, {});
  return { removed: true, now: "none" };
}
export const MODES = ASSESSMENT_MODES;
export const canSee = teachesCourse;
