// A38 PRV003 — data inventory. A report over the field inventory (FieldInventoryEntry) grouped by model and sensitivity class: what is collected, why, on what basis, whether it is required, and how many
// entries are overdue for their yearly review. Reviewing a model stamps its entries. Also feeds the governance data-asset register (GOV001) and the privacy audit (PRV030).
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { classifyField } from "./data-classification.js";
import { inventoryCoverage } from "./a38-prv-rules.js";
const READ = ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "REGISTRAR", "QA_OFFICER", "AUDITOR"],
  REVIEW = ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "QA_OFFICER"];
export async function report(actor: { role: string }, now = new Date()) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  const rows = await prisma.fieldInventoryEntry.findMany({
    orderBy: [{ model: "asc" }, { field: "asc" }],
    take: 5000,
  });
  const inv = rows.map((r) => ({
    model: r.model,
    field: r.field,
    purpose: r.purpose,
    legalBasis: r.legalBasis,
    required: r.required,
  }));
  const models = new Map<
    string,
    { fields: number; classes: Record<string, number>; unreviewed: number }
  >();
  for (const r of rows) {
    const m = models.get(r.model) ?? { fields: 0, classes: {}, unreviewed: 0 },
      c = classifyField(r.model, r.field);
    m.fields++;
    m.classes[c] = (m.classes[c] ?? 0) + 1;
    if (!r.reviewedAt || now.getTime() - r.reviewedAt.getTime() > 365 * 86_400_000) m.unreviewed++;
    models.set(r.model, m);
  }
  return {
    coverage: inventoryCoverage(
      inv,
      rows.map((r) => r.reviewedAt),
      now,
    ),
    models: [...models.entries()]
      .map(([model, v]) => ({ model, ...v }))
      .sort((a, b) => b.unreviewed - a.unreviewed),
    sensitiveFields: rows
      .filter((r) => ["credential", "sensitive_personal"].includes(classifyField(r.model, r.field)))
      .map((r) => `${r.model}.${r.field}`)
      .slice(0, 300),
  };
}
export async function reviewModel(
  actor: { id: string; role: string },
  model: string,
  now = new Date(),
) {
  if (!REVIEW.includes(actor.role)) return fail(403, "Not allowed.");
  const r = await prisma.fieldInventoryEntry.updateMany({
    where: { model },
    data: { reviewedAt: now, reviewedById: actor.id },
  });
  if (!r.count) return fail(404, "No inventory entries for that model.");
  await audit(actor.id, "PRIVACY_INVENTORY_REVIEWED", "FieldInventoryEntry", model, {
    count: r.count,
  });
  return { model, reviewed: r.count };
}
export async function csv(actor: { role: string }) {
  const r = await report(actor);
  const rows = await prisma.fieldInventoryEntry.findMany({
    orderBy: [{ model: "asc" }, { field: "asc" }],
    take: 5000,
  });
  const esc = (s: string) => `"${s.replace(/"/g, '""')}"`;
  void r;
  return [
    "model,field,class,purpose,legal basis,required,last reviewed",
    ...rows.map((e) =>
      [
        e.model,
        e.field,
        classifyField(e.model, e.field),
        esc(e.purpose),
        e.legalBasis,
        e.required ? "yes" : "no",
        e.reviewedAt?.toISOString().slice(0, 10) ?? "",
      ].join(","),
    ),
  ].join("\n");
}
