import { defineService, forbidden, needRt, notFound } from "../../core/service";
import { C, C2 } from "../../runtime/collections";
import type { EvidenceDoc, PortfolioDoc } from "../../runtime/domain";
/** Missing evidence by criterion. For one portfolio: each criterion of the portfolio's units with accepted / pending / none, in unit order; for a programme (staff only): the criteria most often missing across learners, so teaching can respond. */
type In =
  | { scope: "portfolio"; portfolioId: string }
  | { scope: "programme"; programmeId: string; top?: number };
export default defineService<In, any>(
  {
    code: "POE-REP-008",
    name: "Report missing evidence by criterion",
    roles: [
      "student",
      "trainer",
      "internal_assessor",
      "programme_coordinator",
      "qa_officer",
      "institution_admin",
    ],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const staff = ctx.actor.roles.some((r) => r !== "student");
    const crit = rt.store
      .list<{ id: string; unitId: string; text: string; mandatory?: boolean }>(C2.criteria)
      .map((x) => x.doc);
    const status = (p: PortfolioDoc) => {
      const ev = rt.store
        .list<EvidenceDoc>(C.evidence, (e) => e.portfolioId === p.id)
        .map((x) => x.doc);
      return crit
        .filter((c) => p.unitIds.includes(c.unitId))
        .map((c) => {
          const mine = ev.filter((e) => e.criterionIds.includes(c.id));
          return {
            criterionId: c.id,
            unitId: c.unitId,
            text: c.text,
            mandatory: !!c.mandatory,
            accepted: mine.filter((e) => e.status === "accepted").length,
            pending: mine.filter((e) => ["submitted", "under_review"].includes(e.status)).length,
            state: mine.some((e) => e.status === "accepted")
              ? ("covered" as const)
              : mine.some((e) => ["submitted", "under_review"].includes(e.status))
                ? ("pending" as const)
                : ("missing" as const),
          };
        });
    };
    if (i.scope === "portfolio") {
      const p = rt.store.get<PortfolioDoc>(C.portfolio, i.portfolioId);
      if (!p) throw notFound("portfolio not found");
      if (!staff && p.learnerId !== ctx.actor.id) throw forbidden("not your portfolio");
      const rows = status(p).sort(
        (a, b) => a.unitId.localeCompare(b.unitId) || a.criterionId.localeCompare(b.criterionId),
      );
      return {
        rows,
        missing: rows.filter((r) => r.state === "missing").length,
        pending: rows.filter((r) => r.state === "pending").length,
        covered: rows.filter((r) => r.state === "covered").length,
      };
    }
    if (!staff) throw forbidden("programme reports are for staff");
    const ports = rt.store
      .list<PortfolioDoc>(
        C.portfolio,
        (p) => p.programmeId === i.programmeId && !["withdrawn"].includes(p.state),
      )
      .map((x) => x.doc);
    const miss = new Map<string, { n: number; text: string; unitId: string }>();
    for (const p of ports)
      for (const r of status(p))
        if (r.state === "missing") {
          const m = miss.get(r.criterionId) ?? { n: 0, text: r.text, unitId: r.unitId };
          m.n++;
          miss.set(r.criterionId, m);
        }
    return {
      portfolios: ports.length,
      criteria: [...miss]
        .map(([criterionId, m]) => ({
          criterionId,
          unitId: m.unitId,
          text: m.text,
          learnersMissing: m.n,
          pct: Math.round((m.n / ports.length) * 100),
        }))
        .sort((a, b) => b.learnersMissing - a.learnersMissing)
        .slice(0, i.top ?? 20),
    };
  },
);
