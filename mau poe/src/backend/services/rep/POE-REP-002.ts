import { defineService, needRt } from "../../core/service";
import { C } from "../../runtime/collections";
import type { EvidenceDoc, PortfolioDoc, ReviewDoc } from "../../runtime/domain";
import { C2 } from "../../runtime/collections";
/** Trainer dashboard computed from live data for the trainer's own learners (portfolios where trainerId is the caller; coordinators/admins may pass a trainerId): state counts, learners with no activity for N days, evidence awaiting review, criteria coverage per learner, and the learners most at risk of missing a deadline. */
export default defineService<
  { trainerId?: string; inactiveDays?: number; riskDays?: number },
  {
    trainerId: string;
    learners: Array<{
      learnerId: string;
      portfolioId: string;
      state: string;
      evidence: number;
      accepted: number;
      coveragePct: number | null;
      daysSinceActivity: number | null;
      daysToDue: number | null;
      atRisk: boolean;
      reasons: string[];
    }>;
    totals: { learners: number; inactive: number; atRisk: number; awaitingReview: number };
  }
>(
  {
    code: "POE-REP-002",
    name: "Provide trainer portfolio dashboards",
    roles: ["trainer", "programme_coordinator", "institution_admin", "system_admin"],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const priv = ctx.actor.roles.some((r) =>
      ["programme_coordinator", "institution_admin", "system_admin"].includes(r),
    );
    const tid = priv && i.trainerId ? i.trainerId : ctx.actor.id;
    const now = ctx.now().getTime();
    const inactive = (i.inactiveDays ?? 14) * 86400000;
    const risk = (i.riskDays ?? 14) * 86400000;
    const ports = rt.store
      .list<PortfolioDoc>(
        C.portfolio,
        (p) => p.trainerId === tid && !["archived", "withdrawn", "verified"].includes(p.state),
      )
      .map((x) => x.doc);
    const crit = rt.store.list<{ id: string; unitId: string }>(C2.criteria).map((x) => x.doc);
    const learners = ports
      .map((p) => {
        const ev = rt.store
          .list<EvidenceDoc>(C.evidence, (e) => e.portfolioId === p.id && e.status !== "rejected")
          .map((x) => x.doc);
        const acc = ev.filter((e) => e.status === "accepted");
        const need = crit.filter((c) => p.unitIds.includes(c.unitId));
        const covered = need.filter((c) => acc.some((e) => e.criterionIds.includes(c.id))).length;
        const since = p.lastActivityAt
          ? Math.floor((now - Date.parse(p.lastActivityAt)) / 86400000)
          : null;
        const toDue = p.dueAt ? Math.ceil((Date.parse(p.dueAt) - now) / 86400000) : null;
        const reasons: string[] = [];
        if (since !== null && since * 86400000 > inactive)
          reasons.push(`no activity for ${since} days`);
        if (toDue !== null && toDue * 86400000 < risk && need.length && covered / need.length < 0.8)
          reasons.push(
            `due in ${toDue} days with ${Math.round((covered / need.length) * 100)}% coverage`,
          );
        if (toDue !== null && toDue < 0) reasons.push(`${-toDue} days past due`);
        return {
          learnerId: p.learnerId,
          portfolioId: p.id,
          state: p.state,
          evidence: ev.length,
          accepted: acc.length,
          coveragePct: need.length ? Math.round((covered / need.length) * 100) : null,
          daysSinceActivity: since,
          daysToDue: toDue,
          atRisk: reasons.length > 0,
          reasons,
        };
      })
      .sort(
        (a, b) =>
          Number(b.atRisk) - Number(a.atRisk) || (a.daysToDue ?? 9999) - (b.daysToDue ?? 9999),
      );
    const ids = new Set(ports.map((p) => p.id));
    const await_ = rt.store.list<EvidenceDoc>(
      C.evidence,
      (e) => ids.has(e.portfolioId) && e.status === "submitted",
    ).length;
    return {
      trainerId: tid,
      learners,
      totals: {
        learners: learners.length,
        inactive: learners.filter((l) => l.reasons.some((r) => r.startsWith("no activity"))).length,
        atRisk: learners.filter((l) => l.atRisk).length,
        awaitingReview: await_,
      },
    };
  },
);
