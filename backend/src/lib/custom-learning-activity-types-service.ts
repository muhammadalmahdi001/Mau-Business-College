// A44 EXTN009 — custom learning activity types: administrators define a new kind of activity (peer demo, lab log, field visit) with typed fields; entries are validated against the field list before they are accepted.
import { prisma } from "./prisma.js";
import { activityTypeProblems, validateActivityData, type ActField } from "./a44-extn-rules.js";
import { fail, audit, j, mustBeAdmin, mustOpenCourse, asArray, type Actor } from "./a44-kit.js";

export async function define(
  actor: Actor,
  t: { key: string; label: string; fields: ActField[]; scoring?: string },
) {
  mustBeAdmin(actor);
  const scoring = t.scoring ?? "none";
  const p = activityTypeProblems({ ...t, scoring });
  if (p.length) fail(400, p[0]);
  if (await prisma.a44ActivityType.findUnique({ where: { key: t.key } }))
    fail(409, "That key is already used.");
  const row = await prisma.a44ActivityType.create({
    data: {
      key: t.key,
      label: t.label.trim(),
      fields: j(t.fields),
      scoring,
      createdById: actor.id,
    },
  });
  await audit(actor.id, "extn.activity_type.define", "A44ActivityType", row.id, { key: t.key });
  return row;
}
export async function list(actor: Actor, courseId?: string) {
  if (courseId) await mustOpenCourse(actor, courseId);
  return (
    await prisma.a44ActivityType.findMany({
      where: { active: true },
      orderBy: { label: "asc" },
      take: 100,
    })
  ).map((r) => ({ key: r.key, label: r.label, scoring: r.scoring, fields: r.fields }));
}
export async function validateEntry(actor: Actor, key: string, data: Record<string, unknown>) {
  const t = await prisma.a44ActivityType.findUnique({ where: { key } });
  if (!t || !t.active) return fail(404, "Activity type not found.");
  const problems = validateActivityData(asArray<ActField>(t.fields), data);
  return { key, valid: problems.length === 0, problems };
}
export async function retire(actor: Actor, key: string) {
  mustBeAdmin(actor);
  const t = await prisma.a44ActivityType.findUnique({ where: { key } });
  if (!t) return fail(404, "Activity type not found.");
  await prisma.a44ActivityType.update({ where: { key }, data: { active: false } });
  await audit(actor.id, "extn.activity_type.retire", "A44ActivityType", t.id, {});
  return { key, active: false };
}
