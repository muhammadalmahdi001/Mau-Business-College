// A39 BKP015 — backup history. Filterable list of runs (kind, status, date range) with the encryption and verification state of each, summary counts, and paging by date. Read access goes through backup-access-service so it is logged and locations are masked for non-ICT roles.
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import {
  BACKUP_READERS,
  maskLocation,
  matchesHistory,
  type HistoryFilter,
} from "./a39-bkp-rules.js";
export async function history(
  actor: { id: string; role: string },
  f: HistoryFilter & { limit?: number; before?: Date },
) {
  if (!BACKUP_READERS.includes(actor.role)) return fail(403, "You may not view backup records.");
  const rows = await prisma.backupRun.findMany({
    where: {
      ...(f.kind ? { kind: f.kind } : {}),
      ...(f.status ? { status: f.status } : {}),
      startedAt: {
        ...(f.from ? { gte: f.from } : {}),
        ...(f.to || f.before ? { lte: f.before ?? f.to } : {}),
      },
    },
    orderBy: { startedAt: "desc" },
    take: Math.min(f.limit ?? 50, 200),
  });
  const shown = rows.filter((r) => matchesHistory(r, f));
  const by = (s: string) => shown.filter((r) => r.status === s).length;
  return {
    count: shown.length,
    success: by("success"),
    failed: by("failed"),
    running: by("running"),
    next: shown.length ? shown[shown.length - 1].startedAt : null,
    runs: shown.map((r) => ({
      id: r.id,
      kind: r.kind,
      status: r.status,
      startedAt: r.startedAt,
      finishedAt: r.finishedAt,
      sizeBytes: r.sizeBytes,
      encrypted: r.encrypted,
      verifiedOk: r.verifiedOk,
      expired: r.expired,
      location: maskLocation(r.location, actor.role),
    })),
  };
}
