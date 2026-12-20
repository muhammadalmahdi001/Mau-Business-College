import { defineService } from "../../core/service";
export default defineService<
  {
    queue: Array<{
      portfolioId: string;
      learnerLabel: string;
      state: string;
      submittedAt?: string;
      resubmission?: boolean;
      itemsToReview: number;
    }>;
    asOf: string;
    slaDays: number;
  },
  {
    toReview: Array<{ portfolioId: string; ageDays: number; priority: number; items: number }>;
    counts: { awaiting: number; underReview: number; overSla: number };
    estimatedItems: number;
  }
>(
  {
    code: "POE-REP-003",
    name: "Provide assessor review dashboards",
    roles: ["internal_assessor", "rpl_assessor", "programme_coordinator"],
  },
  ({ queue, asOf, slaDays }) => {
    const age = (q: { submittedAt?: string }) =>
      q.submittedAt ? Math.floor((Date.parse(asOf) - Date.parse(q.submittedAt)) / 86400000) : 0;
    const pending = queue.filter((q) => ["submitted", "under_review"].includes(q.state));
    const rows = pending
      .map((q) => ({
        portfolioId: q.portfolioId,
        ageDays: age(q),
        priority: age(q) + (q.resubmission ? 3 : 0) + (age(q) > slaDays ? 10 : 0),
        items: q.itemsToReview,
      }))
      .sort((a, b) => b.priority - a.priority || a.portfolioId.localeCompare(b.portfolioId));
    return {
      toReview: rows,
      counts: {
        awaiting: pending.filter((q) => q.state === "submitted").length,
        underReview: pending.filter((q) => q.state === "under_review").length,
        overSla: rows.filter((r) => r.ageDays > slaDays).length,
      },
      estimatedItems: rows.reduce((a, r) => a + r.items, 0),
    };
  },
);
