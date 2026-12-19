// A35 DATA033 — export expiry and download controls: a file can be fetched only with its one-time token, by the person who asked (or an admin who also holds the token), at most 3 times and within 72 hours. Every fetch, allowed or refused, is logged. A sweep erases expired files from the database and marks them purged; an owner can also revoke a file early.
import { prisma } from "./prisma.js";
import { downloadProblem, hashToken } from "./a35-dex-rules.js";
import { audit, fail } from "./a35-kit.js";
import { sweepStuckJobs } from "./export-job-service.js";

type Actor = { id: string; role: string };
export async function downloadExport(actor: Actor, id: string, token: string, ip?: string) {
  const j = await prisma.exportJob.findUnique({ where: { id } });
  if (!j || j.requestedById !== actor.id) return fail(404, "Export not found.");
  const refuse = async (reason: string, status = 403): Promise<never> => {
    await prisma.exportDownload.create({
      data: { jobId: id, userId: actor.id, ip: ip ?? null, allowed: false, reason },
    });
    return fail(status, reason);
  };
  if (!j.tokenHash || hashToken(token) !== j.tokenHash)
    return refuse("That download token isn't right.");
  const bad = downloadProblem(j, new Date());
  if (bad) return refuse(bad, 410);
  const took = await prisma.exportJob.updateMany({
    where: { id, downloads: { lt: j.maxDownloads }, status: "ready" },
    data: { downloads: { increment: 1 } },
  });
  if (!took.count) return refuse("Download limit reached.", 410);
  await prisma.exportDownload.create({ data: { jobId: id, userId: actor.id, ip: ip ?? null } });
  await audit(actor.id, "EXPORT_DOWNLOADED", "ExportJob", id, { kind: j.kind });
  return {
    filename: `${j.kind}-${j.createdAt.toISOString().slice(0, 10)}.csv`,
    csv: j.content ?? "",
    rows: j.rowCount,
    sha256: j.sha256,
    downloadsLeft: j.maxDownloads - j.downloads - 1,
  };
}
export async function revokeExport(actor: Actor, id: string) {
  const j = await prisma.exportJob.findUnique({ where: { id } });
  if (!j || (j.requestedById !== actor.id && !["SUPER_ADMIN", "REGISTRAR"].includes(actor.role)))
    return fail(404, "Export not found.");
  await prisma.exportJob.update({
    where: { id },
    data: { content: null, purgedAt: new Date(), expiresAt: new Date() },
  });
  await audit(actor.id, "EXPORT_REVOKED", "ExportJob", id);
  return { revoked: true };
}
export async function downloadLog(actor: Actor, id: string) {
  const j = await prisma.exportJob.findUnique({ where: { id }, select: { requestedById: true } });
  if (
    !j ||
    (j.requestedById !== actor.id &&
      !["SUPER_ADMIN", "REGISTRAR", "AUDITOR", "ICT_ADMIN"].includes(actor.role))
  )
    return fail(404, "Export not found.");
  return prisma.exportDownload.findMany({
    where: { jobId: id },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
}
export async function sweepExpiredExports(now = new Date()) {
  const r = await prisma.exportJob.updateMany({
    where: { purgedAt: null, expiresAt: { lte: now }, content: { not: null } },
    data: { content: null, purgedAt: now },
  });
  const old = await prisma.exportJob.deleteMany({
    where: {
      createdAt: { lt: new Date(now.getTime() - 90 * 86_400_000) },
      OR: [{ status: { not: "ready" } }, { kind: "portability" }],
    },
  });
  if (r.count) await audit(null, "EXPORTS_PURGED", "ExportJob", "batch", { purged: r.count });
  return { purged: r.count, deleted: old.count };
}
let timer: NodeJS.Timeout | null = null;
export function startExportSweep(): boolean {
  if (timer || process.env.EXPORT_SWEEP_ENABLED === "false") return false;
  timer = setInterval(
    () =>
      void sweepStuckJobs()
        .then(() => sweepExpiredExports())
        .catch((e) => console.error("[export-sweep]", e)),
    600_000,
  );
  timer.unref?.();
  return true;
}
export function stopExportSweep() {
  if (timer) clearInterval(timer);
  timer = null;
}
