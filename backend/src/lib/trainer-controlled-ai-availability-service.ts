// A45 AI077 — trainer-controlled AI availability: a trainer switches AI on or off for their course, or leaves it on for named features only; learners see why AI is off instead of a bare error.
import { prisma } from "./prisma.js";
import { availabilityDecision, switchProblem } from "./a45-ai-rules.js";
import { AI_CATALOG_KEYS } from "./a45-ai-catalog.js";
import {
  fail,
  audit,
  mustTeachCourse,
  mustOpenCourse,
  notifyCourseUsers,
  type Actor,
} from "./a45-ai-kit.js";

export async function set(
  actor: Actor,
  courseId: string,
  i: { enabled: boolean; allowedFeatures?: string[]; note?: string | null; tellLearners?: boolean },
) {
  await mustTeachCourse(actor, courseId);
  const allowed = [...new Set(i.allowedFeatures ?? [])];
  const bad = switchProblem({
    enabled: i.enabled,
    allowedFeatures: allowed,
    knownFeatures: AI_CATALOG_KEYS,
  });
  if (bad) fail(400, bad);
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: { title: true },
  });
  if (!course) return fail(404, "Course not found.");
  const row = await prisma.a45AiCourseSwitch.upsert({
    where: { courseId },
    create: {
      courseId,
      enabled: i.enabled,
      allowedFeatures: allowed as never,
      note: i.note ?? null,
      updatedById: actor.id,
    },
    update: {
      enabled: i.enabled,
      allowedFeatures: allowed as never,
      note: i.note ?? null,
      updatedById: actor.id,
      updatedAt: new Date(),
    },
  });
  await audit(actor.id, "ai.course.switch", "A45AiCourseSwitch", row.id, {
    courseId,
    enabled: i.enabled,
    allowed,
  });
  if (i.tellLearners)
    await notifyCourseUsers(
      courseId,
      `AI help in ${course.title}`,
      i.enabled
        ? allowed.length
          ? `Your trainer allows these AI features: ${allowed.join(", ")}.`
          : "Your trainer has allowed AI help in this course."
        : "Your trainer has switched AI help off for this course.",
    );
  return row;
}
export async function get(actor: Actor, courseId: string) {
  await mustOpenCourse(actor, courseId);
  const s = await prisma.a45AiCourseSwitch.findUnique({ where: { courseId } });
  return {
    courseId,
    enabled: s?.enabled ?? true,
    allowedFeatures: (s?.allowedFeatures as string[] | undefined) ?? [],
    note: s?.note ?? null,
    explicit: !!s,
  };
}
/** Gateway check. No switch means AI stays on. */
export async function decide(courseId: string | null | undefined, feature: string) {
  if (!courseId) return { allowed: true, rule: "no_course" };
  const s = await prisma.a45AiCourseSwitch.findUnique({ where: { courseId } }).catch(() => null);
  const d = availabilityDecision({
    courseSwitch: s
      ? { enabled: s.enabled, allowedFeatures: (s.allowedFeatures as string[]) ?? [] }
      : null,
    feature,
  });
  return s?.note && !d.allowed
    ? { ...d, message: `${d.message ?? "AI is off for this course."} ${s.note}` }
    : d;
}
export async function reset(actor: Actor, courseId: string) {
  await mustTeachCourse(actor, courseId);
  const r = await prisma.a45AiCourseSwitch.deleteMany({ where: { courseId } });
  await audit(actor.id, "ai.course.switch.reset", "A45AiCourseSwitch", courseId, {});
  return { removed: r.count > 0, enabled: true };
}
