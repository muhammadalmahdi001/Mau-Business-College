// A38 GOV017 — data dictionary, generated from the Prisma schema (Prisma.dmmf) so it cannot drift from the database. Each model lists its fields with type, required/optional, key and relation info,
// merged with the privacy inventory (purpose, legal basis) and the sensitivity class from data-classification. Markdown and CSV export. Needs the generated Prisma client to read the schema: black.
import { Prisma } from "@prisma/client";
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import { classifyField } from "./data-classification.js";
const READ = ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "QA_OFFICER", "AUDITOR", "REGISTRAR"];
export async function dictionary(actor: { role: string }, model?: string) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  const models = (
    Prisma as unknown as {
      dmmf: {
        datamodel: {
          models: {
            name: string;
            fields: {
              name: string;
              kind: string;
              type: string;
              isRequired: boolean;
              isList: boolean;
              isId: boolean;
              isUnique?: boolean;
              documentation?: string;
            }[];
          }[];
        };
      };
    }
  ).dmmf.datamodel.models.filter((m) => !model || m.name === model);
  const inv = await prisma.fieldInventoryEntry.findMany({
      where: model ? { model } : {},
      take: 5000,
    }),
    map = new Map(inv.map((e) => [`${e.model}.${e.field}`, e]));
  return models.map((m) => ({
    model: m.name,
    fields: m.fields
      .filter((f) => f.kind !== "object")
      .map((f) => {
        const e = map.get(`${m.name}.${f.name}`);
        return {
          field: f.name,
          type: f.type + (f.isList ? "[]" : ""),
          required: f.isRequired,
          key: f.isId,
          unique: !!f.isUnique,
          sensitivity: classifyField(m.name, f.name),
          purpose: e?.purpose ?? null,
          legalBasis: e?.legalBasis ?? null,
          documented: !!e,
        };
      }),
    relations: m.fields.filter((f) => f.kind === "object").map((f) => f.type),
  }));
}
export async function markdown(actor: { role: string }, model?: string) {
  const d = (await dictionary(actor, model)) as {
    model: string;
    fields: {
      field: string;
      type: string;
      required: boolean;
      key: boolean;
      sensitivity: string;
      purpose: string | null;
    }[];
  }[];
  return d
    .map((m) =>
      [
        `## ${m.model}`,
        "",
        "| Field | Type | Required | Sensitivity | Purpose |",
        "|---|---|---|---|---|",
        ...m.fields.map(
          (f) =>
            `| ${f.field}${f.key ? " 🔑" : ""} | ${f.type} | ${f.required ? "yes" : "no"} | ${f.sensitivity} | ${f.purpose ?? ""} |`,
        ),
        "",
      ].join("\n"),
    )
    .join("\n");
}
export async function coverage(actor: { role: string }) {
  const d = (await dictionary(actor)) as {
    fields: { documented: boolean; sensitivity: string }[];
  }[];
  const all = d.flatMap((m) => m.fields);
  const sens = all.filter((f) => ["credential", "sensitive_personal"].includes(f.sensitivity));
  return {
    models: d.length,
    fields: all.length,
    documented: all.filter((f) => f.documented).length,
    sensitiveFields: sens.length,
    sensitiveUndocumented: sens.filter((f) => !f.documented).length,
  };
}
