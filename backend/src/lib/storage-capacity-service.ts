// A39 PERF020 — storage capacity monitoring. snapshot() records the bytes held in media files (from the media register) and the free space on the upload disk (statfs); capacity is the disk's total, or STORAGE_CAPACITY_BYTES when files live in remote storage. report() adds growth-based days until full and a level, and breaks usage down by file kind so the largest consumers are visible.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { capacityLevel, daysUntilFull, snapshotProblem, usagePct } from "./a39-perf-rules.js";
import { diskCapacity } from "./a39-runtime-probes.js";
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN"],
  READ = [...ADMINS, "AUDITOR", "PRINCIPAL"];
export async function snapshot(actor: { id: string; role: string } | null, now = new Date()) {
  if (actor && !ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const [agg, byKind] = await Promise.all([
    prisma.mediaAsset.aggregate({ _sum: { sizeBytes: true }, _count: { _all: true } }),
    prisma.mediaAsset.groupBy({ by: ["kind"], _sum: { sizeBytes: true }, _count: { _all: true } }),
  ]);
  const used = agg._sum.sizeBytes ?? 0,
    disk = diskCapacity(process.env.UPLOAD_DIR ?? process.cwd()),
    total = Number(process.env.STORAGE_CAPACITY_BYTES ?? 0) || disk?.totalBytes || 0,
    bad = snapshotProblem({ kind: "storage", usedBytes: used, totalBytes: total });
  if (bad) return fail(500, bad);
  const row = await prisma.capacitySnapshot.create({
    data: {
      kind: "storage",
      usedBytes: used,
      totalBytes: total,
      metrics: {
        files: agg._count._all,
        diskFreeBytes: disk?.freeBytes ?? null,
        byKind: byKind.map((k) => ({
          kind: k.kind,
          files: k._count._all,
          bytes: k._sum.sizeBytes ?? 0,
        })),
      } as never,
      takenAt: now,
    },
  });
  if (actor)
    await audit(actor.id, "CAPACITY_SNAPSHOT", "CapacitySnapshot", row.id, { kind: "storage" });
  return { id: row.id, usedBytes: used, totalBytes: total };
}
export async function report(actor: { role: string }, now = new Date()) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  const snaps = await prisma.capacitySnapshot.findMany({
    where: { kind: "storage", takenAt: { gte: new Date(now.getTime() - 120 * 86_400_000) } },
    orderBy: { takenAt: "asc" },
    take: 400,
  });
  const last = snaps[snaps.length - 1];
  if (!last) return { snapshots: 0, message: "No snapshot yet. Take one first." };
  const pct = usagePct(last.usedBytes, last.totalBytes),
    days = last.totalBytes
      ? daysUntilFull(
          snaps.map((s) => ({ at: s.takenAt, usedBytes: s.usedBytes })),
          last.totalBytes,
        )
      : null;
  return {
    snapshots: snaps.length,
    usedBytes: last.usedBytes,
    totalBytes: last.totalBytes || null,
    usagePct: last.totalBytes ? pct : null,
    daysUntilFull: days,
    level: last.totalBytes ? capacityLevel(pct, days) : "unknown",
    metrics: last.metrics,
    takenAt: last.takenAt,
  };
}
