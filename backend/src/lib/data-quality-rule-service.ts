// A38 GOV005 — data quality rules. A rule names an entity and field and what must hold (required, matches a pattern, within a range, within a length, one of a list, unique). Rules can be enabled or
// switched off; severity is warning or error. Only whitelisted entities can be checked (so a rule can never read an arbitrary table). Execution is in the validation report service (GOV006).
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { ruleProblem, RULE_KINDS } from "./a38-prv-rules.js";
const WRITE = ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "QA_OFFICER", "PRINCIPAL"];
/** Entities a rule may target, with the Prisma delegate and the fields a rule may look at. */
export const ENTITIES: Record<string, { fields: string[] }> = {
  student: {
    fields: [
      "fullName",
      "studentNumber",
      "admissionNumber",
      "studyMode",
      "academicStatus",
      "intake",
      "emergencyContactPhone",
    ],
  },
  trainer: {
    fields: ["fullName", "staffNumber", "department", "tvetaLicenceNumber", "licenceExpiry"],
  },
  programme: { fields: ["name", "slug", "qualificationLevel", "durationSemesters", "kuccpsCode"] },
  unit: { fields: ["code", "title", "semester", "creditHours"] },
  course: { fields: ["title", "description"] },
  user: { fields: ["email", "role"] },
};
export async function save(
  actor: { id: string; role: string },
  r: {
    code: string;
    entity: string;
    field?: string;
    kind: string;
    params?: Record<string, unknown>;
    severity?: string;
    enabled?: boolean;
  },
) {
  if (!WRITE.includes(actor.role)) return fail(403, "Not allowed.");
  const e = ENTITIES[r.entity];
  if (!e) return fail(400, `Entities: ${Object.keys(ENTITIES).join(", ")}.`);
  if (r.field && !e.fields.includes(r.field))
    return fail(400, `Fields on ${r.entity}: ${e.fields.join(", ")}.`);
  const bad = ruleProblem({
    code: r.code,
    entity: r.entity,
    field: r.field,
    kind: r.kind,
    params: r.params ?? {},
  });
  if (bad) return fail(400, bad);
  if (r.kind === "unique" && !r.field) return fail(400, "Name the field that must be unique.");
  const data = {
    entity: r.entity,
    field: r.field ?? null,
    kind: r.kind,
    params: (r.params ?? {}) as never,
    severity: r.severity === "error" ? "error" : "warning",
    enabled: r.enabled ?? true,
  };
  const row = await prisma.dataQualityRule.upsert({
    where: { code: r.code },
    create: { code: r.code, ...data, createdById: actor.id },
    update: data,
  });
  await audit(actor.id, "DATA_QUALITY_RULE_SAVED", "DataQualityRule", row.id, { code: r.code });
  return row;
}
export const list = async (actor: { role: string }, entity?: string) =>
  WRITE.includes(actor.role) || actor.role === "AUDITOR"
    ? prisma.dataQualityRule.findMany({
        where: entity ? { entity } : {},
        orderBy: { code: "asc" },
        take: 500,
      })
    : fail(403, "Not allowed.");
export async function toggle(actor: { id: string; role: string }, code: string, enabled: boolean) {
  if (!WRITE.includes(actor.role)) return fail(403, "Not allowed.");
  const r = await prisma.dataQualityRule.updateMany({ where: { code }, data: { enabled } });
  if (!r.count) return fail(404, "No such rule.");
  await audit(
    actor.id,
    enabled ? "DATA_QUALITY_RULE_ON" : "DATA_QUALITY_RULE_OFF",
    "DataQualityRule",
    code,
  );
  return { code, enabled };
}
export async function remove(actor: { id: string; role: string }, code: string) {
  if (!WRITE.includes(actor.role)) return fail(403, "Not allowed.");
  const r = await prisma.dataQualityRule.deleteMany({ where: { code } });
  if (!r.count) return fail(404, "No such rule.");
  await audit(actor.id, "DATA_QUALITY_RULE_REMOVED", "DataQualityRule", code);
  return { removed: code };
}
export const catalogue = () => ({ kinds: RULE_KINDS, entities: ENTITIES });
