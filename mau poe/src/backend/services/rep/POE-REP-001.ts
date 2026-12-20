import { defineService } from "../../core/service";
export default defineService<
  {
    portfolio: { state: string; dueOn?: string };
    units: Array<{ code: string; coveragePct: number; status: string }>;
    openReturns: number;
    unreadFeedback: number;
    asOf: string;
  },
  {
    overallCoveragePct: number;
    headline: string;
    nextActions: string[];
    daysToDue?: number;
    unitsBehind: string[];
  }
>(
  { code: "POE-REP-001", name: "Provide learner portfolio dashboards", roles: "any" },
  ({ portfolio: p, units, openReturns, unreadFeedback, asOf }) => {
    const avg = units.length
      ? Math.round((units.reduce((a, u) => a + u.coveragePct, 0) / units.length) * 10) / 10
      : 0;
    const days = p.dueOn
      ? Math.floor((Date.parse(p.dueOn) - Date.parse(asOf.slice(0, 10))) / 86400000)
      : undefined;
    const next: string[] = [];
    if (openReturns) next.push(`Correct ${openReturns} returned item(s)`);
    if (unreadFeedback) next.push(`Read ${unreadFeedback} new feedback message(s)`);
    const behind = units.filter((u) => u.coveragePct < 50).map((u) => u.code);
    if (behind.length) next.push(`Add evidence for ${behind.join(", ")}`);
    if (!next.length && p.state === "active") next.push("Review readiness and submit when ready");
    return {
      overallCoveragePct: avg,
      headline:
        p.state === "returned"
          ? "Some evidence needs your attention"
          : p.state === "submitted" || p.state === "under_review"
            ? "Submitted - waiting for review"
            : `${avg}% of criteria covered`,
      nextActions: next,
      daysToDue: days,
      unitsBehind: behind,
    };
  },
);
