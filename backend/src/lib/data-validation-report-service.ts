// A38 GOV006 — data validation reports. Running the enabled quality rules for an entity reads up to 5,000 rows through a fixed whitelist, counts failures per rule (with a few sample ids, never the
// values of sensitive fields), stores the report and shows the trend. Stewards are told when an error-severity rule fails. Pattern follows the migration validation checks.
import { prisma } from "./prisma.js";
import { audit, fail, notify } from "./a35-kit.js";
import { duplicates, ruleFails } from "./a38-prv-rules.js";
import { ENTITIES } from "./data-quality-rule-service.js";
const RUN = ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "QA_OFFICER", "PRINCIPAL"],
  MAX = 5000,
  SENSITIVE = new Set(["emergencyContactPhone", "email"]);
export const read = (entity: string, select: Record<string, true>) => {
  const args = { select: { id: true, ...select }, take: MAX } as never;
  switch (entity) {
    case "student":
      return prisma.student.findMany(args);
    case "trainer":
      return prisma.trainer.findMany(args);
    case "programme":
      return prisma.programme.findMany(args);
    case "unit":
      return prisma.unit.findMany(args);
    case "course":
      return prisma.course.findMany(args);
    case "user":
      return prisma.user.findMany(args);
    default:
      return Promise.resolve([]);
  }
};
export async function run(actor: { id: string; role: string }, entity: string) {
  if (!RUN.includes(actor.role)) return fail(403, "Not allowed.");
  if (!ENTITIES[entity]) return fail(400, `Entities: ${Object.keys(ENTITIES).join(", ")}.`);
  const rules = await prisma.dataQualityRule.findMany({
    where: { entity, enabled: true },
    take: 100,
  });
  if (!rules.length) return fail(409, "No enabled rules for this entity.");
  const fields = [...new Set(rules.map((r) => r.field).filter(Boolean) as string[])],
    rows = (await read(entity, Object.fromEntries(fields.map((f) => [f, true])))) as Record<
      string,
      unknown
    >[];
  const perRule: { code: string; severity: string; failures: number; sampleIds: string[] }[] = [];
  for (const r of rules) {
    let bad: string[] = [];
    const p = r.params as Record<string, unknown>;
    if (r.kind === "unique" && r.field) {
      const dup = new Set(duplicates(rows.map((x) => x[r.field!])).map((d) => d.value));
      bad = rows.filter((x) => dup.has(String(x[r.field!]).toLowerCase())).map((x) => String(x.id));
    } else if (r.field)
      bad = rows.filter((x) => ruleFails(r.kind, p, x[r.field!])).map((x) => String(x.id));
    perRule.push({
      code: r.code,
      severity: r.severity,
      failures: bad.length,
      sampleIds: bad.slice(0, 5),
    });
  }
  const failures = perRule.reduce((a, b) => a + b.failures, 0),
    row = await prisma.dataValidationReport.create({
      data: {
        entity,
        rowsChecked: rows.length,
        failures,
        sample: perRule as never,
        runById: actor.id,
      },
    });
  const errors = perRule.filter((r) => r.severity === "error" && r.failures > 0);
  if (errors.length) {
    const asset = await prisma.dataAsset.findUnique({
      where: { name: entity === "student" ? "Student" : entity },
    });
    if (asset)
      for (const s of await prisma.dataOwnership.findMany({
        where: { assetId: asset.id, endedAt: null },
        take: 5,
      }))
        await notify(
          s.userId,
          `Data quality errors in ${entity}`,
          errors
            .map((e) => `${e.code}: ${e.failures}`)
            .join(", ")
            .slice(0, 300),
        );
  }
  await audit(actor.id, "DATA_QUALITY_RUN", "DataValidationReport", row.id, { entity, failures });
  return {
    id: row.id,
    entity,
    rowsChecked: rows.length,
    failures,
    rules: perRule,
    truncated: rows.length >= MAX,
    noteSensitive: fields.some((f) => SENSITIVE.has(f))
      ? "Sample ids only; values of contact and ID fields are never shown."
      : undefined,
  };
}
export const history = async (actor: { role: string }, entity?: string) =>
  RUN.includes(actor.role) || actor.role === "AUDITOR"
    ? prisma.dataValidationReport.findMany({
        where: entity ? { entity } : {},
        orderBy: { createdAt: "desc" },
        take: 50,
      })
    : fail(403, "Not allowed.");
export async function trend(actor: { role: string }, entity: string) {
  const rows = await history(actor, entity);
  return (rows as { createdAt: Date; failures: number; rowsChecked: number }[])
    .map((r) => ({
      at: r.createdAt,
      failures: r.failures,
      rate: r.rowsChecked ? Math.round((r.failures / r.rowsChecked) * 1000) / 10 : 0,
    }))
    .reverse();
}
