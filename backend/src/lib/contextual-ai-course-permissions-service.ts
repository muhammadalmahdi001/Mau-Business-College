// A45 AI091 — contextual AI course permissions: the AI may use a course's material only when the person asking can open that course (enrolled learner, teaching trainer, or staff with a course override); the same check filters a list of courses to the ones that may be offered as context.
import { prisma } from "./prisma.js";
import { contextDecision } from "./a45-ai-rules.js";
import { canOpenCourse, fail, mustViewAi, type Actor } from "./a45-ai-kit.js";

const STAFF_OVERRIDE = [
  "SUPER_ADMIN",
  "ICT_ADMIN",
  "QA_OFFICER",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "REGISTRAR",
];
export async function decide(actor: Actor, courseId: string | null | undefined) {
  if (!courseId) return contextDecision({ courseId, canOpen: null });
  const can = await canOpenCourse(actor, courseId).catch(() => false);
  return contextDecision({
    courseId,
    canOpen: can,
    staffOverride: STAFF_OVERRIDE.includes(actor.role) && can !== false,
  });
}
export async function allowedCourses(actor: Actor, limit = 100) {
  const ids = await prisma.course.findMany({ select: { id: true, title: true }, take: 500 });
  const out = [];
  for (const c of ids) {
    if (out.length >= limit) break;
    if ((await decide(actor, c.id)).allowed) out.push(c);
  }
  return out;
}
export async function explain(actor: Actor, courseId: string) {
  const d = await decide(actor, courseId);
  return { courseId, ...d };
}
/** For staff: would this person's AI be allowed to use this course? */
export async function checkFor(actor: Actor, userId: string, courseId: string) {
  mustViewAi(actor);
  const u = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true },
  });
  if (!u) return fail(404, "User not found.");
  return { userId, courseId, ...(await decide({ id: u.id, role: u.role }, courseId)) };
}
