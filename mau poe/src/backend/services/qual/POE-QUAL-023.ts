import { conflict, defineService, ensure, forbidden, needRt, notFound } from "../../core/service";
import { C } from "../../runtime/collections";
import type { EvidenceDoc, PortfolioDoc } from "../../runtime/domain";
/** Effective status of evidence: `current`, `expiring` (within window), `expired` (validUntil/revalidateOn passed) or `superseded` (a newer version exists). `effective` computes it without changing anything; `mark_expired` applies it (staff, with the reason kept) and publishes `evidence.expired` so AUTO-010 re-checks readiness; `supersede_by` links an item to its replacement. Decisions that already relied on the item are listed so the assessor can re-review. */
type In =
  | { op: "effective"; evidenceId: string; expiringWithinDays?: number }
  | { op: "mark_expired"; evidenceId: string; reason?: string }
  | { op: "supersede_by"; evidenceId: string; replacementId: string; reason: string };
export default defineService<In, any>(
  {
    code: "POE-QUAL-023",
    name: "Support expired or superseded evidence status",
    roles: [
      "internal_assessor",
      "rpl_assessor",
      "programme_coordinator",
      "qa_officer",
      "trainer",
      "system_admin",
      "student",
    ],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const e = rt.store.get<EvidenceDoc & { supersededBy?: string; revalidateOn?: string }>(
      C.evidence,
      i.evidenceId,
    );
    if (!e) throw notFound("evidence not found");
    const p = rt.store.get<PortfolioDoc>(C.portfolio, e.portfolioId)!;
    const staff = ctx.actor.roles.some((r) => r !== "student");
    if (!staff && p.learnerId !== ctx.actor.id) throw forbidden("not your evidence");
    const today = ctx.now().toISOString().slice(0, 10);
    const eff = (win = 30) => {
      if (e.supersededBy || (e.status as string) === "superseded")
        return { status: "superseded" as const, since: null as string | null };
      const lim = [e.validUntil, e.revalidateOn].filter(Boolean).sort()[0];
      if ((e.status as string) === "expired" || (lim && lim < today))
        return { status: "expired" as const, since: lim ?? null };
      if (lim && lim <= new Date(ctx.now().getTime() + win * 86400000).toISOString().slice(0, 10))
        return { status: "expiring" as const, since: lim };
      return { status: "current" as const, since: null };
    };
    const relied = () =>
      rt.store
        .list<{
          id: string;
          portfolioId: string;
          criterionId?: string;
          status: string;
        }>(
          C.decision,
          (d) =>
            d.portfolioId === p.id &&
            e.criterionIds.includes(d.criterionId ?? "") &&
            d.status === "final",
        )
        .map((x) => x.id);
    if (i.op === "effective") {
      const r = eff(i.expiringWithinDays);
      return {
        ...r,
        decisionsToReview: r.status === "expired" || r.status === "superseded" ? relied() : [],
      };
    }
    ensure(staff, "only staff change evidence status");
    if (i.op === "mark_expired") {
      const r = eff(0);
      if (r.status !== "expired") throw conflict(`evidence is ${r.status}, not expired`);
      if ((e.status as string) === "expired") return { already: true };
      rt.store.put(C.evidence, e.id, {
        ...e,
        status: "expired" as never,
        expiredReason: i.reason ?? `valid until ${r.since}`,
      } as never);
      rt.audit({
        actor: ctx.actor.id,
        action: "evidence.expired",
        entity: "evidence",
        entityId: e.id,
      });
      rt.bus.publish(
        "evidence.expired",
        { evidenceId: e.id, portfolioId: p.id, learnerId: p.learnerId },
        { actor: ctx.actor.id, entity: { kind: "evidence", id: e.id } },
      );
      return { expired: true, decisionsToReview: relied() };
    }
    const n = rt.store.get<EvidenceDoc>(C.evidence, i.replacementId);
    if (!n || n.portfolioId !== e.portfolioId)
      throw notFound("replacement not found in this portfolio");
    ensure(n.id !== e.id, "an item cannot replace itself");
    ensure(i.reason.trim().length >= 5, "give a reason");
    if (e.supersededBy) throw conflict("already superseded");
    rt.store.put(C.evidence, e.id, { ...e, supersededBy: n.id, status: "superseded" as never });
    rt.audit({
      actor: ctx.actor.id,
      action: "evidence.superseded",
      entity: "evidence",
      entityId: e.id,
      data: { by: n.id, reason: i.reason },
    });
    return { superseded: true, decisionsToReview: relied() };
  },
);
