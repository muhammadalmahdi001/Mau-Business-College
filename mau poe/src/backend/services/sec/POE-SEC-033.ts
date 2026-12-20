import { conflict, defineService, ensure, forbidden, needRt, notFound } from "../../core/service";
export interface BreakGlass {
  id: string;
  fileId: string;
  requestedBy: string;
  requestedAt: string;
  reason: string;
  ticketRef: string;
  status: "pending" | "approved" | "denied" | "expired" | "used";
  approvedBy?: string;
  approvedAt?: string;
  expiresAt?: string;
  accessLog: Array<{ at: string; by: string; action: string }>;
  denyReason?: string;
}
type In =
  | { op: "request"; fileId: string; reason: string; ticketRef: string }
  | { op: "decide"; id: string; approve: boolean; reason?: string; minutes?: number }
  | { op: "record_access"; id: string; action: "view" | "download" }
  | { op: "list"; fileId?: string; status?: BreakGlass["status"] };
/** Break-glass access to confidential evidence: a staff member requests with a reason and ticket; a different, senior person approves for a short window (max 60 min); every actual access in that window is logged against the grant; learners are notified afterwards. Access without an approved, unexpired grant is refused. */
export default defineService<In, any>(
  {
    code: "POE-SEC-033",
    name: "Record administrative access to confidential evidence",
    roles: ["system_admin", "institution_admin", "qa_officer", "registrar"],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const col = "sec.breakglass";
    const now = ctx.now();
    const iso = now.toISOString();
    const get = (id: string) => {
      const g = rt.store.get<BreakGlass>(col, id);
      if (!g) throw notFound("request not found");
      if (["pending", "approved", "used"].includes(g.status) && (g.expiresAt ?? "9999") < iso) {
        g.status = "expired";
        rt.store.put(col, id, g);
      }
      return g;
    };
    if (i.op === "list")
      return {
        requests: rt.store
          .list<BreakGlass>(col)
          .map((x) => get(x.id))
          .filter(
            (g) => (!i.fileId || g.fileId === i.fileId) && (!i.status || g.status === i.status),
          ),
      };
    if (i.op === "request") {
      const f = rt.store.get<{ id: string; portfolioId: string; confidential?: boolean }>(
        "file.meta",
        i.fileId,
      );
      if (!f) throw notFound("file not found");
      ensure(!!f.confidential, "this file is not marked confidential; use normal access");
      ensure(i.reason.trim().length >= 15, "explain why access is necessary");
      ensure(i.ticketRef.trim().length >= 3, "give a ticket or case reference");
      const id = `BG-${String(rt.store.nextSeq("bg.seq")).padStart(5, "0")}`;
      const g: BreakGlass = {
        id,
        fileId: i.fileId,
        requestedBy: ctx.actor.id,
        requestedAt: iso,
        reason: i.reason.trim(),
        ticketRef: i.ticketRef.trim(),
        status: "pending",
        accessLog: [],
        expiresAt: new Date(now.getTime() + 24 * 3600_000).toISOString(),
      };
      rt.store.put(col, id, g);
      rt.audit({
        actor: ctx.actor.id,
        action: "breakglass.requested",
        entity: "file",
        entityId: i.fileId,
        data: { id },
      });
      return { request: g };
    }
    const g = get(i.id);
    if (i.op === "decide") {
      if (g.status !== "pending") throw conflict(`request is ${g.status}`);
      if (g.requestedBy === ctx.actor.id) throw forbidden("you cannot approve your own request");
      if (!ctx.actor.roles.some((r) => ["institution_admin", "qa_officer"].includes(r)))
        throw forbidden("only an institution admin or QA officer approves break-glass access");
      if (!i.approve) {
        ensure(!!i.reason?.trim(), "give a reason for denying");
        const d = {
          ...g,
          status: "denied" as const,
          denyReason: i.reason,
          approvedBy: ctx.actor.id,
          approvedAt: iso,
        };
        rt.store.put(col, g.id, d);
        rt.audit({
          actor: ctx.actor.id,
          action: "breakglass.denied",
          entity: "file",
          entityId: g.fileId,
          data: { id: g.id },
        });
        return { request: d };
      }
      const min = Math.min(Math.max(i.minutes ?? 30, 5), 60);
      const a: BreakGlass = {
        ...g,
        status: "approved",
        approvedBy: ctx.actor.id,
        approvedAt: iso,
        expiresAt: new Date(now.getTime() + min * 60000).toISOString(),
      };
      rt.store.put(col, g.id, a);
      rt.audit({
        actor: ctx.actor.id,
        action: "breakglass.approved",
        entity: "file",
        entityId: g.fileId,
        data: { id: g.id, minutes: min },
      });
      return { request: a };
    }
    if (g.status !== "approved" && g.status !== "used")
      throw forbidden("there is no approved, unexpired break-glass grant for this request");
    if (g.requestedBy !== ctx.actor.id) throw forbidden("this grant was issued to someone else");
    const meta = rt.store.get<{ portfolioId: string }>("file.meta", g.fileId);
    const p = meta ? rt.store.get<{ learnerId: string }>("poe.portfolio", meta.portfolioId) : null;
    const upd: BreakGlass = {
      ...g,
      status: "used",
      accessLog: [...g.accessLog, { at: iso, by: ctx.actor.id, action: i.action }],
    };
    rt.store.put(col, g.id, upd);
    rt.audit({
      actor: ctx.actor.id,
      action: "breakglass.accessed",
      entity: "file",
      entityId: g.fileId,
      data: { id: g.id, action: i.action },
    });
    if (g.accessLog.length === 0 && p)
      rt.bus.publish("security.confidential_accessed", {
        learnerId: p.learnerId,
        fileId: g.fileId,
        at: iso,
      });
    return { logged: true, accessCount: upd.accessLog.length, expiresAt: g.expiresAt };
  },
);
