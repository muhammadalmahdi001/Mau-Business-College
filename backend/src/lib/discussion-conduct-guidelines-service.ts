// A44 COL028 — discussion conduct guidelines: versioned course or platform guidelines with a sensible default text; publishing a new version replaces the old one and learners are asked to accept again.
import { prisma } from "./prisma.js";
import { guidelineProblems, DEFAULT_GUIDELINES } from "./a44-col-rules.js";
import {
  fail,
  audit,
  mustTeachCourse,
  mustOpenCourse,
  mustBeAdmin,
  enrolledUserIds,
  notify,
  type Actor,
} from "./a44-kit.js";

export const defaultText = () => ({
  title: "Community guidelines",
  body: DEFAULT_GUIDELINES.map((g, i) => `${i + 1}. ${g}`).join("\n"),
});
export async function publish(
  actor: Actor,
  courseId: string | null,
  input: { title?: string; body?: string; useDefault?: boolean },
) {
  if (courseId) await mustTeachCourse(actor, courseId);
  else mustBeAdmin(actor);
  const d = defaultText();
  const title = input.useDefault ? d.title : (input.title ?? "");
  const body = input.useDefault ? d.body : (input.body ?? "");
  const p = guidelineProblems({ title, body });
  if (p.length) fail(400, p[0]);
  const last = await prisma.a44Guideline.findFirst({
    where: { courseId },
    orderBy: { version: "desc" },
  });
  await prisma.a44Guideline.updateMany({
    where: { courseId, active: true },
    data: { active: false },
  });
  const g = await prisma.a44Guideline.create({
    data: { courseId, version: (last?.version ?? 0) + 1, title, body, createdById: actor.id },
  });
  await audit(actor.id, "col.guideline.publish", "A44Guideline", g.id, {
    courseId,
    version: g.version,
  });
  if (courseId)
    for (const u of (await enrolledUserIds(courseId)).slice(0, 1000))
      await notify(
        u,
        "Updated discussion guidelines",
        `"${title}" (version ${g.version}) needs your acceptance before you post again.`,
      );
  return g;
}
export async function view(actor: Actor, courseId: string) {
  await mustOpenCourse(actor, courseId);
  const g =
    (await prisma.a44Guideline.findFirst({ where: { courseId, active: true } })) ??
    (await prisma.a44Guideline.findFirst({ where: { courseId: null, active: true } }));
  return g ?? { ...defaultText(), version: 0, id: null, isDefault: true };
}
export async function history(actor: Actor, courseId: string | null) {
  if (courseId) await mustTeachCourse(actor, courseId);
  else mustBeAdmin(actor);
  return prisma.a44Guideline.findMany({
    where: { courseId },
    orderBy: { version: "desc" },
    take: 50,
  });
}
