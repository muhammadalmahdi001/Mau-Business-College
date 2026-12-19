// A38 FIL033 — secure content delivery. One place mints short-lived, signed download/preview links (30 s – 1 h). Access is decided first (file access gate, plus files a trainer shared into a course the
// person can open); each issued link is logged (who, which file, why, expiry) so a leaked link can be traced; links use the same HMAC token the media endpoint already verifies. Admins can list recent
// deliveries per file or per person.
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import { checkFileAccess } from "./file-access-gate.js";
import { canAccessCourseContent } from "./course-access.js";
import { mediaUrl } from "./signed-url.js";
import { ttlProblem } from "./a38-lib-rules.js";
type Actor = { id: string; role: string };
export async function mayOpen(
  actor: Actor,
  assetId: string,
  ip?: string,
): Promise<{
  ok: boolean;
  reason: string | null;
  asset: {
    id: string;
    ownerUserId: string;
    courseId: string | null;
    mimeType: string;
    originalName: string;
    sizeBytes: number;
    storageKey: string;
  } | null;
}> {
  const a = await prisma.mediaAsset.findUnique({
    where: { id: assetId },
    select: {
      id: true,
      ownerUserId: true,
      courseId: true,
      mimeType: true,
      originalName: true,
      sizeBytes: true,
      storageKey: true,
    },
  });
  if (!a) return { ok: false, reason: "File not found.", asset: null };
  const shared = await prisma.courseSharedFile.findMany({ where: { assetId }, take: 10 });
  for (const s of shared) {
    if (
      s.visibility === "trainers" &&
      !["TRAINER", "SUPER_ADMIN", "QA_OFFICER"].includes(actor.role)
    )
      continue;
    if (await canAccessCourseContent(actor as never, s.courseId).catch(() => false))
      return { ok: true, reason: null, asset: a };
  }
  const d = await checkFileAccess(actor as never, a, "view", ip);
  return { ok: d.allowed, reason: d.reason, asset: a };
}
export async function issue(
  actor: Actor,
  assetId: string,
  purpose: "view" | "download" | "preview",
  ttlSeconds = 300,
  ip?: string,
  now = new Date(),
) {
  const bad = ttlProblem(ttlSeconds);
  if (bad) return fail(400, bad);
  const g = await mayOpen(actor, assetId, ip);
  if (!g.ok) return fail(g.asset ? 403 : 404, g.reason ?? "No access.");
  await prisma.contentDeliveryLog.create({
    data: {
      assetId,
      userId: actor.id,
      purpose,
      expiresAt: new Date(now.getTime() + ttlSeconds * 1000),
    },
  });
  return {
    url: mediaUrl(assetId, ttlSeconds),
    expiresInSeconds: ttlSeconds,
    name: g.asset!.originalName,
    mimeType: g.asset!.mimeType,
  };
}
export async function recent(actor: Actor, o: { assetId?: string; userId?: string }) {
  if (!["SUPER_ADMIN", "ICT_ADMIN", "AUDITOR", "QA_OFFICER"].includes(actor.role))
    return fail(403, "Not allowed.");
  return prisma.contentDeliveryLog.findMany({
    where: {
      ...(o.assetId ? { assetId: o.assetId } : {}),
      ...(o.userId ? { userId: o.userId } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
}
export async function stats(actor: Actor, days = 7, now = new Date()) {
  if (!["SUPER_ADMIN", "ICT_ADMIN", "AUDITOR"].includes(actor.role))
    return fail(403, "Not allowed.");
  const rows = await prisma.contentDeliveryLog.findMany({
    where: { createdAt: { gte: new Date(now.getTime() - days * 86_400_000) } },
    select: { assetId: true, userId: true, purpose: true },
    take: 20_000,
  });
  const by = new Map<string, number>();
  for (const r of rows) by.set(r.assetId, (by.get(r.assetId) ?? 0) + 1);
  return {
    days,
    links: rows.length,
    people: new Set(rows.map((r) => r.userId)).size,
    mostRequested: [...by.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([assetId, n]) => ({ assetId, n })),
  };
}
