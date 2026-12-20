import { conflict, defineService, ensure, notFound, needRt } from "../../core/service";
import { C } from "../../runtime/collections";
import type { PortfolioDoc } from "../../runtime/domain";
export interface Hold {
  id: string;
  scope: "portfolio" | "learner";
  targetId: string;
  reason: string;
  authority: string;
  placedBy: string;
  placedAt: string;
  releasedAt?: string;
  releasedBy?: string;
  releaseReason?: string;
}
type In =
  | { op: "place"; scope: Hold["scope"]; targetId: string; reason: string; authority: string }
  | { op: "release"; holdId: string; reason: string }
  | { op: "list"; activeOnly?: boolean }
  | { op: "may_delete"; portfolioId: string }
  | { op: "approve_disposal"; disposalId: string };
/**
 * Legal hold and lawful deletion. A hold blocks disposal of a portfolio (or all of a learner's) until released by a DIFFERENT person.
 * `approve_disposal` is the two-step gate AUTO-008 proposes into: it needs two distinct approvers, refuses while any hold applies,
 * and only then marks the disposal approved. The actual byte removal happens in STO-016.
 */
export default defineService<In, any>(
  {
    code: "POE-SEC-025",
    name: "Apply lawful deletion, legal hold and archival rules",
    roles: ["registrar", "institution_admin", "qa_officer", "system_admin"],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const now = ctx.now().toISOString();
    const holds = () => rt.store.list<Hold>(C.legalHold).map((x) => x.doc);
    const active = (p: PortfolioDoc) =>
      holds().filter(
        (h) =>
          !h.releasedAt &&
          ((h.scope === "portfolio" && h.targetId === p.id) ||
            (h.scope === "learner" && h.targetId === p.learnerId)),
      );
    if (i.op === "list") return { holds: holds().filter((h) => !i.activeOnly || !h.releasedAt) };
    if (i.op === "place") {
      ensure(
        i.reason.trim().length >= 10 && i.authority.trim().length >= 3,
        "state the reason and the authority (case number, court order, regulator)",
      );
      if (i.scope === "portfolio")
        ensure(!!rt.store.get(C.portfolio, i.targetId), "portfolio not found");
      const id = `LH-${String(rt.store.nextSeq("hold.seq")).padStart(5, "0")}`;
      const h: Hold = {
        id,
        scope: i.scope,
        targetId: i.targetId,
        reason: i.reason.trim(),
        authority: i.authority.trim(),
        placedBy: ctx.actor.id,
        placedAt: now,
      };
      rt.store.put(C.legalHold, id, h);
      rt.audit({
        actor: ctx.actor.id,
        action: "legal_hold.placed",
        entity: i.scope,
        entityId: i.targetId,
        data: { id, authority: h.authority },
      });
      return { hold: h };
    }
    if (i.op === "release") {
      const h = rt.store.get<Hold>(C.legalHold, i.holdId);
      if (!h) throw notFound("hold not found");
      if (h.releasedAt) throw conflict("already released");
      ensure(h.placedBy !== ctx.actor.id, "the person who placed a hold cannot release it");
      ensure(i.reason.trim().length >= 10, "give a reason");
      rt.store.put(C.legalHold, h.id, {
        ...h,
        releasedAt: now,
        releasedBy: ctx.actor.id,
        releaseReason: i.reason,
      });
      rt.audit({
        actor: ctx.actor.id,
        action: "legal_hold.released",
        entity: h.scope,
        entityId: h.targetId,
        data: { id: h.id },
      });
      return { released: true };
    }
    if (i.op === "may_delete") {
      const p = rt.store.get<PortfolioDoc>(C.portfolio, i.portfolioId);
      if (!p) throw notFound("portfolio not found");
      const hs = active(p);
      return {
        mayDelete: !hs.length && ["archived", "withdrawn"].includes(p.state),
        blockers: [
          ...hs.map((h) => `legal hold ${h.id} (${h.authority})`),
          ...(["archived", "withdrawn"].includes(p.state)
            ? []
            : [
                `portfolio is ${p.state}; only archived or withdrawn portfolios can be disposed of`,
              ]),
        ],
      };
    }
    const d = rt.store.get<{
      id: string;
      portfolioId: string;
      status: string;
      approvals: Array<{ by: string; at: string }>;
    }>(C.disposal, i.disposalId);
    if (!d) throw notFound("disposal proposal not found");
    if (d.status !== "proposed") throw conflict(`proposal is ${d.status}`);
    const p = rt.store.get<PortfolioDoc>(C.portfolio, d.portfolioId);
    if (!p) throw notFound("portfolio not found");
    const hs = active(p);
    if (hs.length) throw conflict(`blocked by legal hold ${hs[0].id}`);
    if (d.approvals.some((a) => a.by === ctx.actor.id))
      throw conflict("you have already approved this");
    const approvals = [...d.approvals, { by: ctx.actor.id, at: now }];
    const status = approvals.length >= 2 ? "approved" : "proposed";
    rt.store.put(C.disposal, d.id, { ...d, approvals, status });
    rt.audit({
      actor: ctx.actor.id,
      action: "retention.disposal_approval",
      entity: "portfolio",
      entityId: d.portfolioId,
      data: { n: approvals.length },
    });
    if (status === "approved")
      rt.bus.publish("retention.disposal_approved", {
        disposalId: d.id,
        portfolioId: d.portfolioId,
      });
    return { status, approvals: approvals.length, needed: 2 };
  },
);
