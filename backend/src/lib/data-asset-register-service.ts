// A38 GOV001 — LMS data inventory (asset register). Each dataset the LMS holds (students, assessments, finance, library usage…) is a DataAsset with a domain, a sensitivity class, a description and the
// system it lives in. Field-level purpose lives in the privacy inventory (PRV003); this register is the dataset-level catalogue that ownership, lineage, quality and sharing hang from. `seed` fills it from
// the field inventory's models so nothing starts blank.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { classifyField } from "./data-classification.js";
import { assetProblem, CLASSES } from "./a38-prv-rules.js";
const WRITE = ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "REGISTRAR", "QA_OFFICER"],
  READ = [...WRITE, "AUDITOR"];
export async function save(
  actor: { id: string; role: string },
  a: { name: string; domain: string; classification: string; description: string; system?: string },
) {
  if (!WRITE.includes(actor.role)) return fail(403, "Not allowed.");
  const bad = assetProblem(a.name, a.domain, a.classification, a.description);
  if (bad) return fail(400, bad);
  const data = {
    domain: a.domain,
    classification: a.classification,
    description: a.description.trim(),
    system: a.system?.trim() || "internal",
  };
  const row = await prisma.dataAsset.upsert({
    where: { name: a.name.trim() },
    create: { name: a.name.trim(), ...data, createdById: actor.id },
    update: data,
  });
  await audit(actor.id, "DATA_ASSET_SAVED", "DataAsset", row.id, { name: a.name });
  return row;
}
export async function list(actor: { role: string }, domain?: string) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  const assets = await prisma.dataAsset.findMany({
    where: domain ? { domain } : {},
    orderBy: { name: "asc" },
    take: 1000,
  });
  const owners = await prisma.dataOwnership.findMany({
    where: { assetId: { in: assets.map((a) => a.id) }, endedAt: null },
    take: 3000,
  });
  return assets.map((a) => ({
    ...a,
    owner: owners.find((o) => o.assetId === a.id && o.kind === "owner")?.userId ?? null,
    steward: owners.find((o) => o.assetId === a.id && o.kind === "steward")?.userId ?? null,
  }));
}
export async function seed(actor: { id: string; role: string }) {
  if (!WRITE.includes(actor.role)) return fail(403, "Not allowed.");
  const entries = await prisma.fieldInventoryEntry.findMany({ take: 5000 }),
    order = [
      "credential",
      "sensitive_personal",
      "financial",
      "personal",
      "academic",
      "operational",
    ],
    byModel = new Map<string, string>();
  for (const e of entries) {
    const c = classifyField(e.model, e.field),
      cur = byModel.get(e.model);
    if (!cur || order.indexOf(c) < order.indexOf(cur)) byModel.set(e.model, c);
  }
  let added = 0;
  for (const [model, c] of byModel) {
    if (await prisma.dataAsset.findUnique({ where: { name: model } })) continue;
    const cls =
      c === "credential" || c === "sensitive_personal"
        ? "restricted"
        : c === "financial" || c === "personal"
          ? "confidential"
          : c === "academic"
            ? "internal"
            : "internal";
    await prisma.dataAsset.create({
      data: {
        name: model,
        domain: "other",
        classification: cls,
        description: `Records of type ${model} (from the field inventory).`,
        createdById: actor.id,
      },
    });
    added++;
  }
  await audit(actor.id, "DATA_ASSET_SEEDED", "DataAsset", "seed", { added });
  return { added, models: byModel.size };
}
export async function summary(actor: { role: string }) {
  const rows = await list(actor);
  const a = rows as {
    classification: string;
    domain: string;
    owner: string | null;
    steward: string | null;
  }[];
  return {
    assets: a.length,
    byClassification: Object.fromEntries(
      CLASSES.map((c) => [c, a.filter((x) => x.classification === c).length]),
    ),
    withoutOwner: a.filter((x) => !x.owner).length,
    withoutSteward: a.filter((x) => !x.steward).length,
  };
}
