import { defineService, ensure, forbidden, needRt, notFound } from "../../core/service";
import { C } from "../../runtime/collections";
import type { DecisionDoc, PortfolioDoc } from "../../runtime/domain";
import type { DomainEvent } from "../../runtime/types";

export interface TimelineItem {
  at: string;
  kind: "state" | "event" | "decision" | "review";
  title: string;
  actor?: string;
  detail?: string;
}
const INTERNAL = /^(verification\.|review\.reassign|ops\.|health\.|backup\.|retention\.)/;

/** Per-portfolio timeline stitched from state history, events, decisions and review assignments. A learner sees only their own, with internal quality events removed. */
export default defineService<
  { portfolioId: string; limit?: number },
  { portfolioId: string; items: TimelineItem[]; hiddenInternal: number }
>(
  {
    code: "POE-AUTO-025",
    name: "Compose a portfolio activity timeline with role-appropriate visibility",
    roles: "any",
  },
  ({ portfolioId, limit = 200 }, ctx) => {
    const rt = needRt(ctx);
    ensure(limit >= 1 && limit <= 1000, "limit must be 1..1000");
    const p = rt.store.get<PortfolioDoc>(C.portfolio, portfolioId);
    if (!p) throw notFound(`portfolio ${portfolioId} not found`);
    const staff = ctx.actor.roles.some((r) => r !== "student");
    if (!staff && ctx.actor.id !== p.learnerId)
      throw forbidden("you can only see your own portfolio timeline");
    const items: TimelineItem[] = [];
    let hidden = 0;
    for (const h of p.stateHistory ?? [])
      items.push({
        at: h.at,
        kind: "state",
        title: `${h.from} → ${h.to}`,
        actor: h.by,
        detail: h.reason,
      });
    for (const r of rt.store.list<{
      portfolioId: string;
      assessorId: string;
      assignedAt: string;
      status: string;
      completedAt?: string;
    }>(C.review, (x) => x.portfolioId === portfolioId)) {
      items.push({
        at: r.doc.assignedAt,
        kind: "review",
        title: staff ? `Assigned to assessor ${r.doc.assessorId}` : "An assessor was assigned",
      });
      if (r.doc.completedAt)
        items.push({ at: r.doc.completedAt, kind: "review", title: "Review completed" });
    }
    for (const d of rt.store.list<DecisionDoc>(C.decision, (x) => x.portfolioId === portfolioId)) {
      if (!staff && d.doc.status === "recommended") {
        hidden++;
        continue;
      }
      items.push({
        at: d.doc.decidedAt,
        kind: "decision",
        title: `Decision: ${d.doc.outcome}${d.doc.criterionId ? ` (${d.doc.criterionId})` : ""}`,
        actor: staff ? d.doc.decidedBy : undefined,
        detail: d.doc.rationale,
      });
    }
    for (const e of rt.store.list<DomainEvent>(
      "bus.events",
      (x) => x.entity?.id === portfolioId || x.data?.portfolioId === portfolioId,
    )) {
      if (!staff && INTERNAL.test(e.doc.type)) {
        hidden++;
        continue;
      }
      if (
        e.doc.type.startsWith("portfolio.") &&
        (p.stateHistory ?? []).some((h) => h.at === e.doc.at && `portfolio.${h.to}` === e.doc.type)
      )
        continue;
      items.push({
        at: e.doc.at,
        kind: "event",
        title: e.doc.type.replace(/\./g, " ").replace(/_/g, " "),
        actor: staff ? e.doc.actor : undefined,
      });
    }
    items.sort((a, b) => a.at.localeCompare(b.at));
    return { portfolioId, items: items.slice(-limit), hiddenInternal: hidden };
  },
);
