// A35 EXT017 — examiner activity audit trail: every gate decision, paper opening, sample view, export and evidence view is in ExaminerAccessLog. Quality and examination staff can filter by examiner, course, scope and date, see refusals, get a per-examiner summary and a CSV; an examiner can see their own trail. Read-only.
import { prisma } from "./prisma.js";
import { csvSafe } from "./a35-ext-rules.js";
import { mayReadModeration } from "./examiner-rules.js";
import { audit, fail } from "./a35-kit.js";

type Actor = { id: string; role: string };
export type TrailQuery = {
  examinerUserId?: string;
  courseId?: string;
  scope?: string;
  allowed?: boolean;
  from?: Date;
  to?: Date;
  limit?: number;
};
function where(q: TrailQuery) {
  return {
    ...(q.examinerUserId ? { examinerUserId: q.examinerUserId } : {}),
    ...(q.courseId ? { courseId: q.courseId } : {}),
    ...(q.scope ? { scope: q.scope } : {}),
    ...(q.allowed === undefined ? {} : { allowed: q.allowed }),
    ...(q.from || q.to
      ? { createdAt: { ...(q.from ? { gte: q.from } : {}), ...(q.to ? { lte: q.to } : {}) } }
      : {}),
  };
}
export async function examinerTrail(actor: Actor, q: TrailQuery) {
  const own = actor.role === "EXTERNAL_EXAMINER";
  if (!own && !mayReadModeration(actor.role)) fail(403, "You can't read the examiner trail.");
  return prisma.examinerAccessLog.findMany({
    where: where(own ? { ...q, examinerUserId: actor.id } : q),
    orderBy: { createdAt: "desc" },
    take: Math.min(500, q.limit ?? 100),
  });
}
export async function trailSummary(actor: Actor, q: TrailQuery) {
  if (!mayReadModeration(actor.role)) fail(403, "You can't read the examiner trail.");
  const rows = await prisma.examinerAccessLog.groupBy({
    by: ["examinerUserId", "scope", "allowed"],
    where: where(q),
    _count: true,
  });
  const by = new Map<
    string,
    { examinerUserId: string; opened: number; refused: number; scopes: Record<string, number> }
  >();
  for (const r of rows) {
    const e = by.get(r.examinerUserId) ?? {
      examinerUserId: r.examinerUserId,
      opened: 0,
      refused: 0,
      scopes: {},
    };
    if (r.allowed) {
      e.opened += r._count;
      e.scopes[r.scope] = (e.scopes[r.scope] ?? 0) + r._count;
    } else e.refused += r._count;
    by.set(r.examinerUserId, e);
  }
  return [...by.values()].sort((a, b) => b.refused - a.refused || b.opened - a.opened);
}
export async function trailCsv(actor: Actor, q: TrailQuery) {
  const rows = await examinerTrail(actor, { ...q, limit: 500 });
  const csv =
    [
      "when,examiner,scope,action,allowed,courseId",
      ...rows.map((r) =>
        [
          r.createdAt.toISOString(),
          r.examinerUserId,
          r.scope,
          r.action,
          r.allowed,
          r.courseId ?? "",
        ]
          .map(csvSafe)
          .join(","),
      ),
    ].join("\n") + "\n";
  await audit(actor.id, "EXAMINER_TRAIL_EXPORTED", "ExaminerAccessLog", "trail", {
    rows: rows.length,
  });
  return { filename: "examiner-activity.csv", csv, rows: rows.length };
}
