// A34 TRN049 — trainer activity audit history: a filtered, summarised view of the AuditLog for one trainer (own history, or any trainer's for heads, QA, HR and auditors).
import { prisma } from "./prisma.js";
import { categoriseAction, historyAccessProblem, summariseActivity } from "./a34-trn-rules.js";
import { audit, fail } from "./a34-kit.js";

type Actor = { id: string; role: string };
export async function activityHistory(
  targetUserId: string,
  actor: Actor,
  f: { from?: Date; to?: Date; category?: string; limit?: number } = {},
) {
  const bad = historyAccessProblem({ viewerId: actor.id, viewerRole: actor.role, targetUserId });
  if (bad) fail(403, bad);
  const u = await prisma.user.findUnique({
    where: { id: targetUserId },
    select: { id: true, role: true, email: true },
  });
  if (!u || u.role !== "TRAINER") return fail(404, "Trainer not found.");
  const to = f.to ?? new Date();
  const from = f.from ?? new Date(to.getTime() - 30 * 86_400_000);
  if (from > to) fail(400, "The start date is after the end date.");
  if (to.getTime() - from.getTime() > 366 * 86_400_000)
    fail(400, "Choose a period of up to a year.");
  const rows = await prisma.auditLog.findMany({
    where: { userId: targetUserId, createdAt: { gte: from, lte: to } },
    orderBy: { createdAt: "desc" },
    take: 3000,
    select: {
      id: true,
      action: true,
      entityType: true,
      entityId: true,
      createdAt: true,
      metadata: true,
    },
  });
  const shown = f.category ? rows.filter((r) => categoriseAction(r.action) === f.category) : rows;
  if (actor.id !== targetUserId)
    await audit(actor.id, "TRAINER_ACTIVITY_VIEWED", "User", targetUserId, { from, to });
  return {
    trainer: u.email,
    from,
    to,
    summary: summariseActivity(rows),
    events: shown
      .slice(0, Math.min(500, f.limit ?? 100))
      .map((r) => ({ ...r, category: categoriseAction(r.action) })),
    truncated: rows.length >= 3000,
  };
}
