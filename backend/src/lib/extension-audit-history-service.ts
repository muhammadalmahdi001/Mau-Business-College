// A44 EXTN020 — extension audit history: every register, review, approval, install, configuration, upgrade and removal is written to an append-only trail with who did it and what changed; staff can filter it per extension or action.
import { prisma } from "./prisma.js";
import { j, mustBeAdmin, mustBeDev, bounded, namesOf, asTableOf, type Actor } from "./a44-kit.js";

export async function record(
  extensionKey: string,
  action: string,
  actorId: string | null,
  detail: Record<string, unknown> = {},
) {
  await prisma.a44ExtensionEvent.create({
    data: { extensionKey, action, actorId, detail: j(detail) },
  });
}
export async function history(
  actor: Actor,
  o: { key?: string; action?: string; limit?: number } = {},
) {
  mustBeDev(actor);
  const rows = await prisma.a44ExtensionEvent.findMany({
    where: { ...(o.key ? { extensionKey: o.key } : {}), ...(o.action ? { action: o.action } : {}) },
    orderBy: { at: "desc" },
    take: bounded(o.limit, 100, 1, 500),
  });
  const names = await namesOf(rows.map((r) => r.actorId).filter((x): x is string => !!x));
  return rows.map((r) => ({
    id: r.id,
    key: r.extensionKey,
    action: r.action,
    by: r.actorId ? (names.get(r.actorId) ?? r.actorId) : "system",
    detail: r.detail,
    at: r.at,
  }));
}
export async function summary(actor: Actor, days = 30) {
  mustBeDev(actor);
  const since = new Date(Date.now() - days * 86_400_000);
  const rows = await prisma.a44ExtensionEvent.findMany({
    where: { at: { gte: since } },
    select: { action: true, extensionKey: true },
    take: 10_000,
  });
  const by = new Map<string, number>();
  for (const r of rows) by.set(r.action, (by.get(r.action) ?? 0) + 1);
  return {
    days,
    events: rows.length,
    extensions: new Set(rows.map((r) => r.extensionKey)).size,
    byAction: [...by.entries()]
      .map(([action, count]) => ({ action, count }))
      .sort((a, b) => b.count - a.count),
  };
}
export async function table(actor: Actor, key?: string) {
  const h = await history(actor, { key, limit: 500 });
  return asTableOf(
    "extn-audit",
    "Extension audit history",
    [
      { key: "at", label: "When" },
      { key: "key", label: "Extension" },
      { key: "action", label: "Action" },
      { key: "by", label: "By" },
    ],
    h as unknown as Record<string, unknown>[],
  );
}
/** The trail may never be edited or shortened by the application. */
export async function purgeAttempt(actor: Actor) {
  mustBeAdmin(actor);
  return { purged: 0, reason: "The extension audit trail is append-only." };
}
