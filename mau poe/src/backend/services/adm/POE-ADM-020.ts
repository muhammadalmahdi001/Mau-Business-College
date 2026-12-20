import { conflict, defineService, ensure, forbidden, needRt, notFound } from "../../core/service";
export interface Approval {
  id: string;
  key: string;
  proposedBy: string;
  proposedAt: string;
  summary: string;
  payloadSha256: string;
  status: "pending" | "approved" | "rejected" | "expired";
  decidedBy?: string;
  decidedAt?: string;
  reason?: string;
  expiresAt: string;
  usedAt?: string;
}
const SENSITIVE = [
  "notifications",
  "permissions",
  "retention",
  "sampling",
  "integration",
  "export_templates",
];
type In =
  | { op: "request"; key: string; summary: string; payloadSha256: string; ttlHours?: number }
  | { op: "decide"; id: string; approve: boolean; reason?: string }
  | { op: "list"; status?: Approval["status"] }
  | { op: "get"; id: string };
/** Four-eyes approval for sensitive configuration: the proposer can never approve their own change, approvals expire, rejection needs a reason, and an approval binds to the exact payload hash and can be used once (consumed by the service that applies the change). */
export default defineService<In, any>(
  {
    code: "POE-ADM-020",
    name: "Require authorised approval for sensitive configuration changes",
    roles: ["institution_admin", "system_admin", "qa_officer"],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const now = ctx.now().toISOString();
    const load = (id: string) => {
      const a = rt.store.get<Approval>("admin.approvals", id);
      if (!a) throw notFound("approval request not found");
      if (a.status === "pending" && a.expiresAt < now) {
        a.status = "expired";
        rt.store.put("admin.approvals", id, a);
      }
      return a;
    };
    if (i.op === "get") return { approval: load(i.id) };
    if (i.op === "list")
      return {
        approvals: rt.store
          .list<Approval>("admin.approvals")
          .map((x) => load(x.id))
          .filter((a) => !i.status || a.status === i.status)
          .sort((a, b) => b.proposedAt.localeCompare(a.proposedAt)),
      };
    if (i.op === "request") {
      ensure(
        SENSITIVE.includes(i.key),
        `'${i.key}' is not a sensitive key (${SENSITIVE.join(", ")})`,
      );
      ensure(/^[a-f0-9]{64}$/i.test(i.payloadSha256), "payload hash must be SHA-256");
      ensure(i.summary.trim().length >= 10, "describe the change");
      const id = `AP-${String(rt.store.nextSeq("approval.seq")).padStart(5, "0")}`;
      const a: Approval = {
        id,
        key: i.key,
        proposedBy: ctx.actor.id,
        proposedAt: now,
        summary: i.summary.trim(),
        payloadSha256: i.payloadSha256.toLowerCase(),
        status: "pending",
        expiresAt: new Date(ctx.now().getTime() + (i.ttlHours ?? 48) * 3600_000).toISOString(),
      };
      rt.store.put("admin.approvals", id, a);
      rt.bus.publish(
        "config.approval_requested",
        { id, key: i.key },
        { actor: ctx.actor.id, entity: { kind: "approval", id } },
      );
      return { approval: a };
    }
    const a = load(i.id);
    if (a.status !== "pending") throw conflict(`request is ${a.status}`);
    if (a.proposedBy === ctx.actor.id) throw forbidden("you cannot approve your own change");
    if (!i.approve) ensure(!!i.reason?.trim(), "give a reason for rejecting");
    const out: Approval = {
      ...a,
      status: i.approve ? "approved" : "rejected",
      decidedBy: ctx.actor.id,
      decidedAt: now,
      reason: i.reason,
    };
    rt.store.put("admin.approvals", a.id, out);
    rt.audit({
      actor: ctx.actor.id,
      action: i.approve ? "config.approved" : "config.rejected",
      entity: "approval",
      entityId: a.id,
      data: { key: a.key },
    });
    rt.bus.publish(
      i.approve ? "config.approved" : "config.rejected",
      { id: a.id, key: a.key, userId: a.proposedBy },
      { actor: ctx.actor.id },
    );
    return { approval: out };
  },
);
