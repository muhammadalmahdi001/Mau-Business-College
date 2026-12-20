import { defineService, ensure, needRt } from "../../core/service";
import { C } from "../../runtime/collections";
import type { ChainLink } from "../../core/chain";
/** The one sanctioned write path for administrative actions: `record` appends to the hash-chained audit log with a REQUIRED reason for sensitive kinds; `list` filters the chain. There is no update or delete operation anywhere (see AUD-018). */
const NEEDS_REASON = [
  "user.",
  "role.",
  "config.",
  "retention.",
  "legal_hold.",
  "permissions.",
  "secret.",
];
type In =
  | {
      op: "record";
      action: string;
      entity: string;
      entityId: string;
      reason?: string;
      data?: Record<string, unknown>;
    }
  | {
      op: "list";
      actor?: string;
      actionPrefix?: string;
      entityId?: string;
      since?: string;
      limit?: number;
    };
export default defineService<In, any>(
  {
    code: "POE-AUD-011",
    name: "Record administrative actions",
    roles: [
      "institution_admin",
      "system_admin",
      "registrar",
      "qa_officer",
      "auditor",
      "programme_coordinator",
    ],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    if (i.op === "list") {
      const rows = rt.store
        .list<ChainLink<any>>(C.audit, (d: any) => typeof d.seq === "number" && d.payload)
        .map((x) => x.doc)
        .filter(
          (l) =>
            (!i.actor || l.payload.actor === i.actor) &&
            (!i.actionPrefix || String(l.payload.action).startsWith(i.actionPrefix)) &&
            (!i.entityId || l.payload.entityId === i.entityId) &&
            (!i.since || l.at >= i.since),
        )
        .sort((a, b) => b.seq - a.seq)
        .slice(0, Math.min(i.limit ?? 200, 1000));
      return { entries: rows.map((l) => ({ seq: l.seq, at: l.at, hash: l.hash, ...l.payload })) };
    }
    ensure(
      ctx.actor.roles.some((r) => ["institution_admin", "system_admin", "registrar"].includes(r)),
      "only administrators and registrars record administrative actions",
    );
    ensure(/^[a-z_]+(\.[a-z_]+)+$/.test(i.action), "action must look like area.verb");
    ensure(
      !i.action.startsWith("audit.") && !i.action.startsWith("service."),
      "that action namespace is reserved for the system",
    );
    if (NEEDS_REASON.some((p) => i.action.startsWith(p)))
      ensure(
        (i.reason ?? "").trim().length >= 10,
        "this kind of action needs a written reason of at least 10 characters",
      );
    const r = rt.audit({
      actor: ctx.actor.id,
      action: i.action,
      entity: i.entity,
      entityId: i.entityId,
      data: { ...(i.data ?? {}), reason: i.reason?.trim() },
    });
    return { recorded: true, seq: r.seq, hash: r.hash };
  },
);
