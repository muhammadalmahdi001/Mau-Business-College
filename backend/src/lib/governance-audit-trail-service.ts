// A38 GOV020 — data governance audit trail. A filtered view of the audit log restricted to governance and privacy actions (ownership, quality, lineage, archival, holds, disposal, exports, sharing,
// deletion, consent withdrawal, retention), by person, action and date; CSV export; and a check that the audit chain is still intact (audit-log seal, SEC).
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import { GOVERNANCE_ACTIONS, isGovernanceAction } from "./a38-prv-rules.js";
import { verifyAuditChain } from "./audit-log-seal-service.js";
const READ = ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "QA_OFFICER", "AUDITOR"];
export async function trail(
  actor: { role: string },
  o: { userId?: string; action?: string; from?: Date; to?: Date; take?: number } = {},
) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  const rows = await prisma.auditLog.findMany({
    where: {
      OR: GOVERNANCE_ACTIONS.map((p) => ({ action: { startsWith: p } })),
      ...(o.userId ? { userId: o.userId } : {}),
      ...(o.action ? { action: { startsWith: o.action.toUpperCase() } } : {}),
      ...(o.from || o.to
        ? { createdAt: { ...(o.from ? { gte: o.from } : {}), ...(o.to ? { lte: o.to } : {}) } }
        : {}),
    },
    orderBy: { createdAt: "desc" },
    take: Math.min(o.take ?? 200, 1000),
  });
  return rows
    .filter((r) => isGovernanceAction(r.action))
    .map((r) => ({
      at: r.createdAt,
      by: r.userId,
      action: r.action,
      entity: `${r.entityType}:${r.entityId}`,
      detail: r.metadata,
    }));
}
export async function csv(actor: { role: string }, o: Parameters<typeof trail>[1] = {}) {
  const rows = (await trail(actor, { ...o, take: 1000 })) as {
    at: Date;
    by: string | null;
    action: string;
    entity: string;
    detail: unknown;
  }[];
  const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  return [
    "time,by,action,entity,detail",
    ...rows.map((r) =>
      [r.at.toISOString(), r.by ?? "system", r.action, r.entity, JSON.stringify(r.detail ?? {})]
        .map(esc)
        .join(","),
    ),
  ].join("\n");
}
export async function summary(actor: { role: string }, days = 30, now = new Date()) {
  const rows = (await trail(actor, {
    from: new Date(now.getTime() - days * 86_400_000),
    take: 1000,
  })) as { action: string; by: string | null }[];
  const by: Record<string, number> = {};
  for (const r of rows) by[r.action] = (by[r.action] ?? 0) + 1;
  return {
    days,
    events: rows.length,
    people: new Set(rows.map((r) => r.by)).size,
    byAction: Object.entries(by)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 25),
  };
}
export async function integrity(actor: { id: string; role: string }) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  return verifyAuditChain(actor, { last: 500 });
}
