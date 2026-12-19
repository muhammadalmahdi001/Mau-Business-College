// A44 EXTN015 — custom metadata fields: administrators add extra typed fields to courses, lessons, learners or resources (text, number, date, choice, yes/no, https link); values are checked against the field and required fields are enforced.
import { prisma } from "./prisma.js";
import { metaFieldProblems, metaValueProblems, META_ENTITIES } from "./a44-extn-rules.js";
import { fail, audit, j, mustBeAdmin, isStaffRole, asArray, type Actor } from "./a44-kit.js";

export async function defineField(
  actor: Actor,
  f: {
    entity: string;
    key: string;
    label: string;
    type: string;
    options?: string[];
    required?: boolean;
  },
) {
  mustBeAdmin(actor);
  const p = metaFieldProblems(f);
  if (p.length) fail(400, p[0]);
  if (
    await prisma.a44MetaField.findUnique({
      where: { entity_key: { entity: f.entity, key: f.key } },
    })
  )
    fail(409, "That field already exists.");
  const row = await prisma.a44MetaField.create({
    data: {
      entity: f.entity,
      key: f.key,
      label: f.label.trim(),
      type: f.type,
      options: j(f.options ?? []),
      required: !!f.required,
    },
  });
  await audit(actor.id, "extn.meta.define", "A44MetaField", row.id, {
    entity: f.entity,
    key: f.key,
  });
  return row;
}
export async function fields(entity: string) {
  if (!(META_ENTITIES as readonly string[]).includes(entity)) fail(400, "Unknown entity.");
  return prisma.a44MetaField.findMany({
    where: { entity, active: true },
    orderBy: { label: "asc" },
  });
}
export async function setValues(
  actor: Actor,
  entity: string,
  entityId: string,
  values: Record<string, unknown>,
) {
  if (!isStaffRole(actor.role)) fail(403, "Staff only.");
  const defs = await prisma.a44MetaField.findMany({ where: { entity, active: true } });
  const problems: string[] = [];
  for (const d of defs) {
    const v = values[d.key];
    if (!(d.key in values) && !d.required) continue;
    problems.push(
      ...metaValueProblems(
        { type: d.type, label: d.label, required: d.required, options: asArray<string>(d.options) },
        v,
      ),
    );
  }
  for (const k of Object.keys(values))
    if (!defs.some((d) => d.key === k)) problems.push(`Unknown field "${k}".`);
  if (problems.length) fail(400, problems[0]);
  for (const d of defs)
    if (d.key in values)
      await prisma.a44MetaValue.upsert({
        where: { fieldId_entityId: { fieldId: d.id, entityId } },
        update: { value: j(values[d.key]), updatedById: actor.id, updatedAt: new Date() },
        create: { fieldId: d.id, entityId, value: j(values[d.key]), updatedById: actor.id },
      });
  await audit(actor.id, "extn.meta.set", entity, entityId, { keys: Object.keys(values) });
  return getValues(entity, entityId);
}
export async function getValues(entity: string, entityId: string) {
  const defs = await prisma.a44MetaField.findMany({ where: { entity, active: true } });
  const vals = await prisma.a44MetaValue.findMany({
    where: { entityId, fieldId: { in: defs.map((d) => d.id) } },
  });
  return defs.map((d) => ({
    key: d.key,
    label: d.label,
    type: d.type,
    required: d.required,
    value: vals.find((v) => v.fieldId === d.id)?.value ?? null,
  }));
}
export async function retire(actor: Actor, entity: string, key: string) {
  mustBeAdmin(actor);
  const f = await prisma.a44MetaField.findUnique({ where: { entity_key: { entity, key } } });
  if (!f) return fail(404, "Field not found.");
  await prisma.a44MetaField.update({ where: { id: f.id }, data: { active: false } });
  await audit(actor.id, "extn.meta.retire", "A44MetaField", f.id, {});
  return { retired: true };
}
