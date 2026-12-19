// A41 WEL020 — student-support audit trail. Every support action above writes an AuditLog row (reports, messages, confidentiality changes and views, escalations, reminders, ratings). This service searches that trail by actor, action, record kind and date, and records each search itself, so reading the trail is also traceable. Message text and report descriptions are never in the trail, only ids and metadata.
import { prisma } from "./prisma.js";
import { addDays, audit, mustBeRole, pageOf, type Actor } from "./a41-kit.js";
const READ = [
  "SUPER_ADMIN",
  "PRINCIPAL",
  "AUDITOR",
  "QA_OFFICER",
  "COUNSELLOR",
  "DEPUTY_PRINCIPAL",
];
export const PREFIXES = [
  "ACADEMIC_DIFFICULTY_",
  "LEARNING_BARRIER_",
  "SUPPORT_",
  "INTERVENTION_OUTCOME_",
  "COUNSELLING_",
  "ACCOMMODATION_",
  "WELLBEING_RESOURCE_",
];
export async function search(
  actor: Actor,
  o: {
    actorId?: string;
    action?: string;
    entityId?: string;
    from?: Date;
    to?: Date;
    page?: number;
  },
  now = new Date(),
) {
  mustBeRole(actor, READ);
  const pg = pageOf(o.page, 50, 100),
    where = {
      AND: [
        { OR: PREFIXES.map((p) => ({ action: { startsWith: p } })) },
        ...(o.action ? [{ action: { contains: o.action.toUpperCase() } }] : []),
        ...(o.actorId ? [{ userId: o.actorId }] : []),
        ...(o.entityId ? [{ entityId: o.entityId }] : []),
        { createdAt: { gte: o.from ?? addDays(now, -90), ...(o.to ? { lte: o.to } : {}) } },
      ],
    };
  const [total, rows] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: pg.skip,
      take: pg.take,
    }),
  ]);
  await audit(actor.id, "SUPPORT_AUDIT_TRAIL_READ", "AuditLog", "support", {
    filters: { action: o.action ?? null, entityId: o.entityId ?? null },
    rows: rows.length,
  });
  return {
    total,
    page: pg.page,
    rows: rows.map((r) => ({
      id: r.id,
      at: r.createdAt,
      actorId: r.userId,
      action: r.action,
      entityType: r.entityType,
      entityId: r.entityId,
      metadata: r.metadata,
    })),
  };
}
export async function forRecord(actor: Actor, entityId: string) {
  return search(actor, { entityId });
}
