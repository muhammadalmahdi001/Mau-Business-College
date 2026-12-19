// A38 GOV008 — data lineage documentation. Each edge says "dataset A feeds dataset B, through this process, by this transformation". Adding an edge that would create a loop is refused. `trace()` returns every
// dataset upstream (where it comes from) or downstream (what depends on it) so a change or a deletion request can see its reach.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { reach, wouldCycle } from "./a38-prv-rules.js";
const WRITE = ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "REGISTRAR", "PRINCIPAL"];
export async function addEdge(
  actor: { id: string; role: string },
  e: { fromAsset: string; toAsset: string; via: string; transformation: string },
) {
  if (!WRITE.includes(actor.role)) return fail(403, "Not allowed.");
  if (e.via.trim().length < 3 || e.transformation.trim().length < 5)
    return fail(400, "Say which process moves the data and what is done to it.");
  const [a, b] = await Promise.all([
    prisma.dataAsset.findUnique({ where: { id: e.fromAsset } }),
    prisma.dataAsset.findUnique({ where: { id: e.toAsset } }),
  ]);
  if (!a || !b) return fail(404, "Both datasets must be in the register.");
  const edges = (await prisma.dataLineageEdge.findMany({ take: 3000 })).map((x) => ({
    from: x.fromAsset,
    to: x.toAsset,
  }));
  if (wouldCycle(edges, e.fromAsset, e.toAsset))
    return fail(409, "That link would make the lineage loop back on itself.");
  if (edges.some((x) => x.from === e.fromAsset && x.to === e.toAsset))
    return fail(409, "That link already exists.");
  const row = await prisma.dataLineageEdge.create({
    data: {
      fromAsset: e.fromAsset,
      toAsset: e.toAsset,
      via: e.via.trim(),
      transformation: e.transformation.trim(),
      createdById: actor.id,
    },
  });
  await audit(actor.id, "DATA_LINEAGE_ADDED", "DataLineageEdge", row.id, {
    from: a.name,
    to: b.name,
  });
  return row;
}
export async function removeEdge(actor: { id: string; role: string }, id: string) {
  if (!WRITE.includes(actor.role)) return fail(403, "Not allowed.");
  const r = await prisma.dataLineageEdge.deleteMany({ where: { id } });
  if (!r.count) return fail(404, "No such link.");
  await audit(actor.id, "DATA_LINEAGE_REMOVED", "DataLineageEdge", id);
  return { removed: id };
}
export async function trace(actor: { role: string }, assetId: string, dir: "up" | "down") {
  if (![...WRITE, "AUDITOR"].includes(actor.role)) return fail(403, "Not allowed.");
  const [edges, assets] = await Promise.all([
    prisma.dataLineageEdge.findMany({ take: 3000 }),
    prisma.dataAsset.findMany({
      select: { id: true, name: true, classification: true },
      take: 2000,
    }),
  ]);
  const ids = reach(
    edges.map((x) => ({ from: x.fromAsset, to: x.toAsset })),
    assetId,
    dir,
  );
  return {
    direction: dir === "up" ? "comes from" : "feeds",
    datasets: ids.map((i) => assets.find((a) => a.id === i)).filter(Boolean),
  };
}
export const edges = async (actor: { role: string }) =>
  WRITE.includes(actor.role) || actor.role === "AUDITOR"
    ? prisma.dataLineageEdge.findMany({ orderBy: { createdAt: "desc" }, take: 500 })
    : fail(403, "Not allowed.");
