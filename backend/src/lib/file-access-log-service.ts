// A36 FIL035 — file-access audit log. Every view, download, upload, replace, delete and refused attempt is written to FileAccessLog; the owner and oversight roles can read the trail of a file, and auditors can search across files.
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import { logFilterProblem, mayReadLog } from "./a36-fil-rules.js";
import { assetOf, type Actor } from "./file-core.js";
export async function logFileAccess(
  assetId: string,
  userId: string | null,
  action: string,
  allowed = true,
  reason?: string | null,
  ip?: string | null,
) {
  await prisma.fileAccessLog
    .create({ data: { assetId, userId, action, allowed, reason: reason ?? null, ip: ip ?? null } })
    .catch(() => undefined);
}
export async function fileTrail(actor: Actor, assetId: string, take = 100) {
  const a = await assetOf(assetId);
  if (!mayReadLog(actor.role, a.ownerUserId === actor.id))
    return fail(403, "Only the owner or oversight staff can read this file's trail.");
  return prisma.fileAccessLog.findMany({
    where: { assetId },
    orderBy: { createdAt: "desc" },
    take: Math.min(500, take),
  });
}
export async function searchAccessLog(
  actor: Actor,
  f: {
    userId?: string;
    action?: string;
    allowed?: boolean;
    from?: string;
    to?: string;
    take?: number;
  },
) {
  if (!mayReadLog(actor.role, false))
    return fail(403, "Only oversight staff can search the file-access log.");
  const bad = logFilterProblem(f);
  if (bad) return fail(400, bad);
  const rows = await prisma.fileAccessLog.findMany({
    where: {
      ...(f.userId ? { userId: f.userId } : {}),
      ...(f.action ? { action: f.action } : {}),
      ...(f.allowed === undefined ? {} : { allowed: f.allowed }),
      ...(f.from || f.to
        ? {
            createdAt: {
              ...(f.from ? { gte: new Date(f.from) } : {}),
              ...(f.to ? { lte: new Date(f.to) } : {}),
            },
          }
        : {}),
    },
    orderBy: { createdAt: "desc" },
    take: Math.min(500, f.take ?? 100),
  });
  return { count: rows.length, rows };
}
export async function myFileActivity(userId: string, take = 50) {
  return prisma.fileAccessLog.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: Math.min(200, take),
  });
}
