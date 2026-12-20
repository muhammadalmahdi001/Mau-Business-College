import { conflict, defineService, ensure, forbidden, needRt, notFound } from "../../core/service";
import { TRANSITIONS } from "../../core/lifecycle";
import type { PortfolioState } from "../../core/types";
import { C, C2 } from "../../runtime/collections";
import type { DecisionDoc, PortfolioDoc, ReviewDoc } from "../../runtime/domain";
import core012 from "./POE-CORE-012";

/** Extra transitions that only the automation account may take (people use the table in core/lifecycle.ts). */
const AUTOMATION_ONLY: Array<{ from: PortfolioState; to: PortfolioState }> = [
  { from: "draft", to: "active" },
  { from: "submitted", to: "under_review" },
];

/**
 * Applies a lifecycle transition to a stored portfolio: validates it with the same rules as POE-CORE-012, then records the new
 * state, appends the transition to the portfolio's history, stamps activity and publishes `portfolio.<state>` so automation can react.
 * Uses optimistic concurrency, so two actors racing on the same portfolio cannot both win.
 */
export default defineService<
  { portfolioId: string; to: PortfolioState; reason?: string; expectedVersion?: number },
  {
    portfolioId: string;
    from: PortfolioState;
    to: PortfolioState;
    version: number;
    eventSeq: number;
    warnings: string[];
  }
>(
  { code: "POE-CORE-010", name: "Maintain portfolio lifecycle states", roles: "any" },
  ({ portfolioId, to, reason, expectedVersion }, ctx) => {
    const rt = needRt(ctx);
    ensure(portfolioId, "portfolioId is required");
    const cur = rt.store.get<PortfolioDoc>(C.portfolio, portfolioId);
    if (!cur) throw notFound(`portfolio ${portfolioId} not found`);
    const version = rt.store.version(C.portfolio, portfolioId);
    if (expectedVersion !== undefined && expectedVersion !== version)
      throw conflict(
        `portfolio changed (version ${version}, you had ${expectedVersion}); reload and retry`,
      );
    const warnings: string[] = [];
    const automation = AUTOMATION_ONLY.some((t) => t.from === cur.state && t.to === to);
    if (automation) {
      if (!ctx.actor.roles.includes("system_admin")) {
        // a person may still use the ordinary table
        if (!TRANSITIONS.some((t) => t.from === cur.state && t.to === to))
          throw forbidden("this transition is performed by the automation account");
        core012.execute({ portfolio: cur, to, reason }, ctx);
      }
    } else core012.execute({ portfolio: cur, to, reason }, ctx);
    if (to === "submitted") {
      const readiness = rt.store.get<{ ready: boolean; blocking: number }>(
        "poe.readiness",
        portfolioId,
      );
      if (readiness && !readiness.ready)
        throw conflict(
          `portfolio is not ready to submit: ${readiness.blocking} blocking item(s) (see readiness check)`,
        );
      if (!readiness) warnings.push("no readiness check on record; submitting without one");
    }
    if (to === "verified") {
      // a portfolio is verified only when the assessor has decided every required criterion (directly or through a unit-level decision)
      const finals = rt.store
        .list<DecisionDoc>(C.decision, (d) => d.portfolioId === portfolioId && d.status === "final")
        .map((x) => x.doc);
      const undecided = rt.store
        .list<{ id: string; unitId: string; mandatory?: boolean }>(
          C2.criteria,
          (c) => cur.unitIds.includes(c.unitId) && c.mandatory !== false,
        )
        .map((x) => x.doc)
        .filter(
          (c) =>
            !finals.some(
              (d) => d.criterionId === c.id || (!d.criterionId && d.unitId === c.unitId),
            ),
        );
      if (!finals.length || undecided.length)
        throw conflict(
          `portfolio cannot be verified: ${
            finals.length
              ? `${undecided.length} required criteri${undecided.length === 1 ? "on has" : "a have"} no assessment decision (${undecided
                  .slice(0, 5)
                  .map((c) => c.id)
                  .join(", ")})`
              : "the assessor has recorded no decisions"
          }`,
        );
    }
    const at = ctx.now().toISOString();
    const from = cur.state;
    const next: PortfolioDoc = {
      ...cur,
      state: to,
      lastActivityAt: at,
      submittedAt: to === "submitted" ? at : cur.submittedAt,
      stateHistory: [...(cur.stateHistory ?? []), { at, from, to, by: ctx.actor.id, reason }],
    };
    const v = rt.store.put(C.portfolio, portfolioId, next, { ifVersion: version });
    if (["returned", "verified", "archived", "withdrawn"].includes(to))
      for (const r of rt.store.list<ReviewDoc>(
        C.review,
        (x) => x.portfolioId === portfolioId && x.status === "open",
      ))
        rt.store.put(C.review, r.id, { ...r.doc, status: "complete", completedAt: at }); // the review ends with the round; a resubmission gets a fresh one
    rt.audit({
      actor: ctx.actor.id,
      action: `portfolio.${to}`,
      entity: "portfolio",
      entityId: portfolioId,
      data: { from, reason },
    });
    const ev = rt.bus.publish(
      `portfolio.${to}`,
      { portfolioId, learnerId: cur.learnerId, from, to, assessorId: cur.assessorId },
      { actor: ctx.actor.id, entity: { kind: "portfolio", id: portfolioId } },
    );
    return { portfolioId, from, to, version: v, eventSeq: ev.seq, warnings };
  },
);
