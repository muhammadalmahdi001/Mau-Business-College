// A35 FDB025 — quality-improvement audit trails: the AuditLog filtered to quality and feedback actions (reviews, surveys, evaluations, improvement actions, moderation, content review, examiner activity), with who, what and when, a date range, a per-entity history and a CSV download. Read-only; the log itself is never edited.
import { prisma } from "./prisma.js";
import { csvCell } from "./a35-fdb-rules.js";
import { audit, fail } from "./a35-kit.js";

export const QUALITY_ACTION_PREFIXES = [
  "QA_",
  "SURVEY_",
  "SATISFACTION_",
  "COURSE_EVALUATION",
  "IMPROVEMENT_ACTION",
  "FEEDBACK_",
  "RESOURCE_FLAG",
  "CONTENT_REVIEW",
  "OUTDATED_CONTENT",
  "REFLECTION_LINKED",
  "EXAMINER_",
  "examiner.",
] as const;
const READERS = [
  "QA_OFFICER",
  "AUDITOR",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "SUPER_ADMIN",
  "DEPARTMENT_HEAD",
];
type Actor = { id: string; role: string };
export type TrailFilter = {
  from?: Date;
  to?: Date;
  prefix?: string;
  entityType?: string;
  entityId?: string;
  userId?: string;
  limit?: number;
  before?: string;
};
export async function qualityTrail(f: TrailFilter, actor: Actor) {
  if (!READERS.includes(actor.role)) fail(403, "You can't read the quality audit trail.");
  const prefixes = f.prefix
    ? QUALITY_ACTION_PREFIXES.filter((p) => p.toLowerCase().startsWith(f.prefix!.toLowerCase()))
    : [...QUALITY_ACTION_PREFIXES];
  if (!prefixes.length) fail(400, `Filter by one of: ${QUALITY_ACTION_PREFIXES.join(", ")}.`);
  const rows = await prisma.auditLog.findMany({
    where: {
      OR: prefixes.map((p) => ({ action: { startsWith: p } })),
      ...(f.from || f.to
        ? { createdAt: { ...(f.from ? { gte: f.from } : {}), ...(f.to ? { lte: f.to } : {}) } }
        : {}),
      ...(f.entityType ? { entityType: f.entityType } : {}),
      ...(f.entityId ? { entityId: f.entityId } : {}),
      ...(f.userId ? { userId: f.userId } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: Math.min(500, Math.max(1, f.limit ?? 100)) + 1,
    ...(f.before ? { cursor: { id: f.before }, skip: 1 } : {}),
  });
  const limit = Math.min(500, Math.max(1, f.limit ?? 100));
  const page = rows.slice(0, limit);
  const users = await prisma.user.findMany({
    where: { id: { in: [...new Set(page.map((r) => r.userId).filter(Boolean) as string[])] } },
    select: { id: true, email: true, role: true },
  });
  const u = new Map(users.map((x) => [x.id, x]));
  return {
    entries: page.map((r) => ({
      id: r.id,
      when: r.createdAt,
      who: r.userId
        ? {
            id: r.userId,
            role: u.get(r.userId)?.role ?? null,
            email: u.get(r.userId)?.email ?? null,
          }
        : { id: null, role: "system", email: null },
      what: r.action,
      entityType: r.entityType,
      entityId: r.entityId,
      detail: r.metadata,
    })),
    next: rows.length > limit ? page[page.length - 1].id : null,
  };
}
export async function trailCsv(f: TrailFilter, actor: Actor) {
  const t = await qualityTrail({ ...f, limit: 500 }, actor);
  const csv =
    [
      "when,who,role,what,entityType,entityId",
      ...t.entries.map((e) =>
        [
          e.when.toISOString(),
          e.who.email ?? "system",
          e.who.role ?? "",
          e.what,
          e.entityType,
          e.entityId,
        ]
          .map(csvCell)
          .join(","),
      ),
    ].join("\n") + "\n";
  await audit(actor.id, "QA_TRAIL_EXPORTED", "AuditLog", "quality-trail", {
    rows: t.entries.length,
  });
  return { filename: "quality-audit-trail.csv", csv, rows: t.entries.length };
}
export async function entityHistory(entityType: string, entityId: string, actor: Actor) {
  return qualityTrail({ entityType, entityId, limit: 200 }, actor);
}
