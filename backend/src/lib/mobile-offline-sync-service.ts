// A43 MOB016 — offline sync: the phone sends its queued actions in one batch; they are applied in time order, each exactly once (safe to retry), with a per-action result and a summary. Notes, bookmarks, quiz answers and progress are handled by kind.
import { prisma } from "./prisma.js";
import { opProblems, orderOps, syncSummary, SYNC_KINDS, type SyncOp } from "./a43-mob-rules.js";
import { resolveAndApply } from "./sync-conflict-resolution-service.js";
import { fail, type Actor } from "./a43-kit.js";
export type ClientOp = {
  opId: string;
  kind: string;
  entityId: string;
  payload: Record<string, unknown>;
  at: string;
};
export async function push(actor: Actor, deviceId: string, raw: ClientOp[], now = new Date()) {
  if (raw.length > 500) fail(413, "Send at most 500 actions per sync.");
  const ops: SyncOp[] = raw.map((o) => ({
    opId: o.opId,
    kind: o.kind as SyncOp["kind"],
    entityId: o.entityId,
    payload: o.payload ?? {},
    clientAt: new Date(o.at),
  }));
  const results: { opId: string; status: string; reason?: string; resolution?: string }[] = [];
  for (const o of orderOps(ops)) {
    const bad = Number.isNaN(o.clientAt.getTime())
      ? "Bad time."
      : (SYNC_KINDS as readonly string[]).includes(o.kind)
        ? opProblems(o, now)
        : "Unknown action.";
    if (bad) {
      results.push({ opId: o.opId, status: "rejected", reason: bad });
      continue;
    }
    if (
      await prisma.a43SyncOp.findUnique({
        where: { userId_opId: { userId: actor.id, opId: o.opId } },
      })
    ) {
      results.push({ opId: o.opId, status: "duplicate" });
      continue;
    }
    try {
      const r = await resolveAndApply(actor, deviceId, o);
      results.push({
        opId: o.opId,
        status: r.conflict ? "conflict" : "applied",
        resolution: r.reason,
      });
    } catch (e) {
      results.push({ opId: o.opId, status: "rejected", reason: (e as Error).message });
    }
  }
  return { serverTime: now.toISOString(), results, summary: syncSummary(results) };
}
export async function since(actor: Actor, cursor?: string) {
  const from = cursor ? new Date(cursor) : new Date(Date.now() - 7 * 86_400_000);
  const mine = await prisma.a43SyncOp.findMany({
    where: { userId: actor.id, status: "conflict", createdAt: { gte: from } },
    orderBy: { createdAt: "asc" },
    take: 200,
  });
  return {
    cursor: new Date().toISOString(),
    conflicts: mine.map((m) => ({
      opId: m.opId,
      kind: m.kind,
      entityId: m.entityId,
      conflict: m.conflict,
    })),
  };
}
