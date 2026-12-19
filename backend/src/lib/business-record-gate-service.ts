// B2 ROOT-026 — one gate every sensitive business record passes through. Denials are written to the audit log.
import { prisma } from "./prisma.js";
import {
  DOMAIN_ROLES,
  evaluateGate,
  type BusinessRecordDomain,
} from "./business-record-gate-rules.js";

export type { BusinessRecordDomain } from "./business-record-gate-rules.js";
type Actor = { id: string; role: string };

export async function assertBusinessRecordAccess(
  actor: Actor,
  domain: BusinessRecordDomain,
  opts: { subjectUserId?: string | null; write?: boolean } = {},
): Promise<"role" | "owner"> {
  const v = evaluateGate({
    domain,
    role: actor.role,
    actorId: actor.id,
    subjectUserId: opts.subjectUserId,
    write: opts.write,
  });
  if (!v.allowed) {
    await prisma.auditLog
      .create({
        data: {
          userId: actor.id,
          action: "B2_RECORD_GATE_DENIED",
          entityType: "BusinessRecord",
          entityId: domain,
          metadata: {
            role: actor.role,
            write: !!opts.write,
            subjectUserId: opts.subjectUserId ?? null,
          },
        },
      })
      .catch(() => null);
    throw Object.assign(new Error(v.reason), { status: 403 });
  }
  return v.reason as "role" | "owner";
}

/** Wrap a handler so it only runs after the gate says yes. */
export function guardBusinessRecord<A extends unknown[], R>(
  domain: BusinessRecordDomain,
  fn: (actor: Actor, ...a: A) => Promise<R>,
  write = false,
) {
  return async (actor: Actor, ...a: A): Promise<R> => {
    await assertBusinessRecordAccess(actor, domain, { write });
    return fn(actor, ...a);
  };
}

export async function gateOverview() {
  const denied = await prisma.auditLog.groupBy({
    by: ["entityId"],
    where: {
      action: "B2_RECORD_GATE_DENIED",
      createdAt: { gte: new Date(Date.now() - 30 * 86_400_000) },
    },
    _count: { _all: true },
  });
  return (Object.keys(DOMAIN_ROLES) as BusinessRecordDomain[]).map((d) => ({
    domain: d,
    roles: DOMAIN_ROLES[d],
    deniedLast30Days: denied.find((x) => x.entityId === d)?._count._all ?? 0,
  }));
}

export async function recentDenials(limit = 50) {
  const rows = await prisma.auditLog.findMany({
    where: { action: "B2_RECORD_GATE_DENIED" },
    orderBy: { createdAt: "desc" },
    take: limit,
  });
  const users = await prisma.user.findMany({
    where: { id: { in: rows.map((r) => r.userId).filter((x): x is string => !!x) } },
    select: { id: true, email: true },
  });
  const by = new Map(users.map((u) => [u.id, u.email]));
  return rows.map((r) => ({
    id: r.id,
    domain: r.entityId,
    who: r.userId ? (by.get(r.userId) ?? "") : "",
    at: r.createdAt,
    detail: r.metadata,
  }));
}
