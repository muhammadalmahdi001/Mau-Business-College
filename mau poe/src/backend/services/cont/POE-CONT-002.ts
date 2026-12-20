import { defineService, forbidden, needRt, notFound } from "../../core/service";
import { C, C2 } from "../../runtime/collections";
import type { EvidenceDoc, PortfolioDoc } from "../../runtime/domain";
/** Coverage as training progresses: weekly cumulative share of criteria with accepted evidence, compared with a straight-line plan from the start date to the due date (or a supplied expected curve), with the current gap in criteria and the date at the current pace the portfolio would reach 100% — or "not at this pace". */
export default defineService<
  {
    portfolioId: string;
    startDate: string;
    dueDate?: string;
    expected?: Array<{ week: number; pct: number }>;
  },
  {
    weeks: Array<{
      week: number;
      weekStart: string;
      coveragePct: number;
      expectedPct: number;
      delta: number;
    }>;
    currentPct: number;
    criteriaBehind: number;
    projectedFullCoverage: string | null;
    status: "ahead" | "on_track" | "behind" | "unknown";
  }
>(
  {
    code: "POE-CONT-002",
    name: "Track coverage as training progresses",
    roles: ["student", "trainer", "internal_assessor", "programme_coordinator"],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const p = rt.store.get<PortfolioDoc>(C.portfolio, i.portfolioId);
    if (!p) throw notFound("portfolio not found");
    if (p.learnerId !== ctx.actor.id && ctx.actor.roles.every((r) => r === "student"))
      throw forbidden("not your portfolio");
    const crit = rt.store
      .list<{ id: string; unitId: string }>(C2.criteria, (c) => p.unitIds.includes(c.unitId))
      .map((x) => x.doc);
    const acc = rt.store
      .list<EvidenceDoc>(C.evidence, (e) => e.portfolioId === p.id && e.status === "accepted")
      .map((x) => x.doc);
    const first = new Map<string, string>();
    for (const e of acc)
      for (const c of e.criterionIds) {
        const t = e.submittedAt ?? e.collectedAt;
        if (!first.has(c) || t < first.get(c)!) first.set(c, t);
      }
    const wk = 7 * 86400000;
    const start = Date.parse(i.startDate);
    const now = ctx.now().getTime();
    const due = Date.parse(i.dueDate ?? p.dueAt ?? "");
    const totalWeeks = Number.isNaN(due) ? null : Math.max(1, Math.ceil((due - start) / wk));
    const nWeeks = Math.max(1, Math.ceil((now - start) / wk));
    const weeks: Array<{
      week: number;
      weekStart: string;
      coveragePct: number;
      expectedPct: number;
      delta: number;
    }> = [];
    const expectedAt = (w: number) => {
      if (i.expected?.length) {
        const pts = [...i.expected].sort((a, b) => a.week - b.week);
        const pre = pts.filter((x) => x.week <= w).pop();
        return pre?.pct ?? 0;
      }
      return totalWeeks ? Math.min(100, Math.round((w / totalWeeks) * 100)) : 0;
    };
    for (let w = 1; w <= nWeeks; w++) {
      const end = new Date(start + w * wk).toISOString();
      const covered = crit.filter((c) => first.get(c.id) && first.get(c.id)! <= end).length;
      const pct = crit.length ? Math.round((covered / crit.length) * 100) : 0;
      const ex = expectedAt(w);
      weeks.push({
        week: w,
        weekStart: new Date(start + (w - 1) * wk).toISOString().slice(0, 10),
        coveragePct: pct,
        expectedPct: ex,
        delta: pct - ex,
      });
    }
    const cur = weeks[weeks.length - 1];
    const recent = weeks.slice(-4);
    const pace =
      recent.length >= 2
        ? (recent[recent.length - 1].coveragePct - recent[0].coveragePct) / (recent.length - 1)
        : 0;
    const left = 100 - (cur?.coveragePct ?? 0);
    const proj =
      left <= 0
        ? new Date(now).toISOString().slice(0, 10)
        : pace > 0
          ? new Date(now + Math.ceil(left / pace) * wk).toISOString().slice(0, 10)
          : null;
    return {
      weeks,
      currentPct: cur?.coveragePct ?? 0,
      criteriaBehind: cur ? Math.max(0, Math.round((-cur.delta / 100) * crit.length)) : 0,
      projectedFullCoverage: proj,
      status:
        !cur || (!totalWeeks && !i.expected)
          ? "unknown"
          : cur.delta >= 5
            ? "ahead"
            : cur.delta <= -10
              ? "behind"
              : "on_track",
    };
  },
);
