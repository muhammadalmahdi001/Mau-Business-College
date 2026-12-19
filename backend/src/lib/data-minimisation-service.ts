// A37 SEC038 — data minimisation. Keeps an inventory of every personal-data field with its purpose and legal basis, and measures what is actually collected: optional columns that are never filled
// (candidates to drop from forms and schema), columns filled for under 2% of records, and sensitive optional fields (IDs, health, religion…) that have data but no stated purpose or are not
// marked required. Works from the live Prisma schema (Prisma.dmmf) and counts with SQL, so it needs the generated client and a database (black).
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import {
  inventoryProblem,
  minimisationFlags,
  rarelyUsed,
  SENSITIVE_FIELD_HINTS,
  unusedFields,
  type FieldStat,
} from "./a37-sec-rules.js";
import { ADMIN_ROLES } from "./sec-config-core.js";
const MODELS = [
  "User",
  "Student",
  "Trainer",
  "StaffProfile",
  "Application",
  "Employer",
  "Guardian",
];
const READ = [...ADMIN_ROLES, "AUDITOR", "PRINCIPAL", "REGISTRAR", "QA_OFFICER"];
async function fieldsOf(model: string): Promise<{ name: string; optional: boolean }[]> {
  const { Prisma } = await import("@prisma/client");
  const m = (
    Prisma as unknown as {
      dmmf: {
        datamodel: {
          models: {
            name: string;
            fields: { name: string; kind: string; isRequired: boolean; isList: boolean }[];
          }[];
        };
      };
    }
  ).dmmf.datamodel.models.find((x) => x.name === model);
  return (m?.fields ?? [])
    .filter((f) => f.kind === "scalar" && !f.isList)
    .map((f) => ({ name: f.name, optional: !f.isRequired }));
}
const DELEGATE: Record<string, string> = {
  User: "user",
  Student: "student",
  Trainer: "trainer",
  StaffProfile: "staffProfile",
  Application: "application",
  Employer: "employer",
  Guardian: "guardian",
};
export async function measure(actor: { role: string }): Promise<FieldStat[]> {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  const out: FieldStat[] = [];
  for (const model of MODELS) {
    const fs = (await fieldsOf(model)).filter((f) => f.optional);
    const d = (
      prisma as unknown as Record<string, { count: (a?: unknown) => Promise<number> } | undefined>
    )[DELEGATE[model]];
    if (!fs.length || !d) continue;
    const total = await d.count();
    for (const f of fs)
      out.push({
        model,
        field: f.name,
        populated: total ? await d.count({ where: { [f.name]: { not: null } } }) : 0,
        total,
        optional: true,
      }); // one typed count per optional column; no raw SQL
  }
  return out;
}
export async function report(actor: { role: string }) {
  const stats = await measure(actor),
    inv = await prisma.fieldInventoryEntry.findMany({ take: 2000 });
  const sensitiveNoPurpose = stats
    .filter(
      (s) =>
        SENSITIVE_FIELD_HINTS.test(s.field) &&
        s.populated > 0 &&
        !inv.some((e) => e.model === s.model && e.field === s.field),
    )
    .map((s) => `${s.model}.${s.field}`);
  return {
    measured: stats.length,
    neverFilled: unusedFields(stats),
    rarelyFilled: rarelyUsed(stats),
    sensitiveWithoutPurpose: sensitiveNoPurpose,
    sensitiveOptionalNotRequired: minimisationFlags(inv, stats),
    inventoryEntries: inv.length,
  };
}
export async function record(
  actor: { id: string; role: string },
  e: { model: string; field: string; purpose: string; legalBasis: string; required: boolean },
) {
  if (![...ADMIN_ROLES, "REGISTRAR", "QA_OFFICER", "PRINCIPAL"].includes(actor.role))
    return fail(403, "Not allowed.");
  const bad = inventoryProblem(e);
  if (bad) return fail(400, bad);
  if (!(await fieldsOf(e.model)).some((f) => f.name === e.field))
    return fail(400, "That model and field do not exist in the schema.");
  const row = await prisma.fieldInventoryEntry.upsert({
    where: { model_field: { model: e.model, field: e.field } },
    create: { ...e, reviewedAt: new Date(), reviewedById: actor.id },
    update: {
      purpose: e.purpose,
      legalBasis: e.legalBasis,
      required: e.required,
      reviewedAt: new Date(),
      reviewedById: actor.id,
    },
  });
  await audit(actor.id, "FIELD_INVENTORY_RECORDED", "FieldInventoryEntry", row.id, {
    field: `${e.model}.${e.field}`,
  });
  return row;
}
export const inventory = async (actor: { role: string }) =>
  READ.includes(actor.role)
    ? prisma.fieldInventoryEntry.findMany({
        orderBy: [{ model: "asc" }, { field: "asc" }],
        take: 2000,
      })
    : fail(403, "Not allowed.");
