// A38 GOV015 — third-party data processor records, the governance side. The processor inventory (SEC047) says who the processors are; this links each processor to the data assets it holds, so you can ask
// "who holds this dataset?" and "what does this processor hold?", and finds assets stored outside the college (system ≠ internal) that no processor is recorded for. Reviews and expired agreements surface here.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
const WRITE = ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL"],
  READ = [...WRITE, "AUDITOR", "REGISTRAR", "QA_OFFICER"];
export async function link(
  actor: { id: string; role: string },
  processorId: string,
  assetId: string,
  note?: string,
) {
  if (!WRITE.includes(actor.role)) return fail(403, "Not allowed.");
  const [p, a] = await Promise.all([
    prisma.processorRecord.findUnique({ where: { id: processorId } }),
    prisma.dataAsset.findUnique({ where: { id: assetId } }),
  ]);
  if (!p || !a) return fail(404, "Processor or dataset not found.");
  if (p.status !== "active") return fail(409, "That processor is no longer active.");
  const row = await prisma.processorAssetLink.upsert({
    where: { processorId_assetId: { processorId, assetId } },
    create: { processorId, assetId, note: note?.trim() || null },
    update: { note: note?.trim() || null },
  });
  await audit(actor.id, "PROCESSOR_ASSET_LINKED", "ProcessorAssetLink", row.id, {
    processor: p.name,
    asset: a.name,
  });
  return row;
}
export async function unlink(
  actor: { id: string; role: string },
  processorId: string,
  assetId: string,
) {
  if (!WRITE.includes(actor.role)) return fail(403, "Not allowed.");
  const r = await prisma.processorAssetLink.deleteMany({ where: { processorId, assetId } });
  if (!r.count) return fail(404, "Not linked.");
  await audit(
    actor.id,
    "PROCESSOR_ASSET_UNLINKED",
    "ProcessorAssetLink",
    `${processorId}:${assetId}`,
  );
  return { unlinked: true };
}
export async function map(actor: { role: string }) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  const [links, ps, as] = await Promise.all([
    prisma.processorAssetLink.findMany({ take: 3000 }),
    prisma.processorRecord.findMany({ take: 500 }),
    prisma.dataAsset.findMany({ take: 2000 }),
  ]);
  return ps.map((p) => ({
    processor: p.name,
    status: p.status,
    country: p.country,
    holds: links
      .filter((l) => l.processorId === p.id)
      .map((l) => as.find((a) => a.id === l.assetId)?.name)
      .filter(Boolean),
  }));
}
export async function holders(actor: { role: string }, assetId: string) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  const links = await prisma.processorAssetLink.findMany({ where: { assetId }, take: 50 });
  return prisma.processorRecord.findMany({
    where: { id: { in: links.map((l) => l.processorId) } },
    select: { id: true, name: true, country: true, status: true, dpaExpiresOn: true },
  });
}
export async function gaps(actor: { role: string }, now = new Date()) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  const [assets, links, ps] = await Promise.all([
    prisma.dataAsset.findMany({ where: { system: { not: "internal" } }, take: 1000 }),
    prisma.processorAssetLink.findMany({ take: 3000 }),
    prisma.processorRecord.findMany({ where: { status: "active" }, take: 500 }),
  ]);
  const linked = new Set(links.map((l) => l.assetId));
  return {
    externalAssetsWithoutProcessor: assets
      .filter((a) => !linked.has(a.id))
      .map((a) => ({ id: a.id, name: a.name, system: a.system })),
    processorsWithoutAssets: ps
      .filter((p) => !links.some((l) => l.processorId === p.id))
      .map((p) => p.name),
    expiredAgreements: ps.filter((p) => p.dpaExpiresOn && p.dpaExpiresOn <= now).map((p) => p.name),
  };
}
