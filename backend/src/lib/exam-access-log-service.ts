// A32 EXM019 — a record of who opened or tried to open exam material. Never blocks the request it is logging.
import { prisma } from "./prisma.js";

export async function logExamAccess(input: {
  assessmentId?: string | null;
  userId: string;
  kind: string;
  detail?: string | null;
  allowed?: boolean;
  ip?: string | null;
}) {
  try {
    await prisma.examAccessLog.create({
      data: {
        assessmentId: input.assessmentId ?? null,
        userId: input.userId,
        kind: input.kind,
        detail: input.detail?.slice(0, 300) ?? null,
        allowed: input.allowed ?? true,
        ip: input.ip ?? null,
      },
    });
  } catch (err) {
    console.error("Exam access log failed", err);
  }
}
export async function accessLog(filter: {
  assessmentId?: string;
  userId?: string;
  deniedOnly?: boolean;
  hours?: number;
}) {
  const since = new Date(Date.now() - Math.max(1, Math.min(filter.hours ?? 168, 2160)) * 3_600_000);
  const rows = await prisma.examAccessLog.findMany({
    where: {
      createdAt: { gte: since },
      ...(filter.assessmentId ? { assessmentId: filter.assessmentId } : {}),
      ...(filter.userId ? { userId: filter.userId } : {}),
      ...(filter.deniedOnly ? { allowed: false } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 300,
  });
  const users = await prisma.user.findMany({
    where: { id: { in: [...new Set(rows.map((r) => r.userId))] } },
    select: { id: true, email: true },
  });
  const m = new Map(users.map((u) => [u.id, u.email]));
  return rows.map((r) => ({ ...r, email: m.get(r.userId) ?? "" }));
}
