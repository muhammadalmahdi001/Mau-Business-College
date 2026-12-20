import { defineService, needRt } from "../../core/service";
import { C } from "../../runtime/collections";
import type { PortfolioDoc, ReviewDoc } from "../../runtime/domain";
/** Overdue reviews: open reviews past due, how late (business-hour aware is in AUTO-015; here calendar days), grouped by assessor with each assessor's current load and median lateness, escalation level, and the learner waiting. Assessors see their own; coordinators and QA see all. */
export default defineService<
  { assessorId?: string; programmeId?: string; minDaysLate?: number },
  {
    rows: Array<{
      reviewId: string;
      portfolioId: string;
      assessorId: string;
      learnerId: string;
      dueAt: string;
      daysLate: number;
      escalationLevel: number;
    }>;
    byAssessor: Array<{
      assessorId: string;
      overdue: number;
      open: number;
      medianDaysLate: number;
      maxDaysLate: number;
    }>;
    total: number;
  }
>(
  {
    code: "POE-REP-011",
    name: "Report overdue reviews",
    roles: [
      "internal_assessor",
      "rpl_assessor",
      "programme_coordinator",
      "qa_officer",
      "institution_admin",
      "system_admin",
    ],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const all = ctx.actor.roles.some((r) =>
      ["programme_coordinator", "qa_officer", "institution_admin", "system_admin"].includes(r),
    );
    const filter = all ? i.assessorId : ctx.actor.id;
    const now = ctx.now().getTime();
    const ports = new Map(rt.store.list<PortfolioDoc>(C.portfolio).map((x) => [x.id, x.doc]));
    const open = rt.store
      .list<ReviewDoc>(
        C.review,
        (r) =>
          r.status === "open" &&
          (!filter || r.assessorId === filter) &&
          (!i.programmeId || ports.get(r.portfolioId)?.programmeId === i.programmeId),
      )
      .map((x) => x.doc);
    const rows = open
      .filter((r) => Date.parse(r.dueAt) < now)
      .map((r) => ({
        reviewId: r.id,
        portfolioId: r.portfolioId,
        assessorId: r.assessorId,
        learnerId: ports.get(r.portfolioId)?.learnerId ?? "",
        dueAt: r.dueAt,
        daysLate: Math.floor((now - Date.parse(r.dueAt)) / 86400000),
        escalationLevel: r.escalationLevel,
      }))
      .filter((r) => r.daysLate >= (i.minDaysLate ?? 0))
      .sort((a, b) => b.daysLate - a.daysLate);
    const g = new Map<string, number[]>();
    for (const r of rows)
      (g.get(r.assessorId) ?? g.set(r.assessorId, []).get(r.assessorId)!).push(r.daysLate);
    const med = (a: number[]) => {
      const s = [...a].sort((x, y) => x - y);
      return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
    };
    return {
      rows,
      byAssessor: [...g]
        .map(([assessorId, d]) => ({
          assessorId,
          overdue: d.length,
          open: open.filter((o) => o.assessorId === assessorId).length,
          medianDaysLate: med(d),
          maxDaysLate: Math.max(...d),
        }))
        .sort((a, b) => b.overdue - a.overdue),
      total: rows.length,
    };
  },
);
