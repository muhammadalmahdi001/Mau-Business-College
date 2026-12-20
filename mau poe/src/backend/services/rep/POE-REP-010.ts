import { defineService } from "../../core/service";
export default defineService<
  {
    queue: Array<{
      portfolioId: string;
      submittedAt: string;
      assessorId?: string;
      resubmission?: boolean;
    }>;
    asOf: string;
    slaDays: number;
  },
  {
    total: number;
    unassigned: string[];
    byAgeBand: Record<"0-2d" | "3-7d" | "8-14d" | "15d+", number>;
    overSla: string[];
    oldestDays: number;
  }
>(
  {
    code: "POE-REP-010",
    name: "Report submissions awaiting review",
    roles: [
      "qa_officer",
      "programme_coordinator",
      "centre_manager",
      "internal_assessor",
      "institution_admin",
    ],
  },
  ({ queue, asOf, slaDays }) => {
    const age = (q: { submittedAt: string }) =>
      (Date.parse(asOf) - Date.parse(q.submittedAt)) / 86400000;
    const band: Record<"0-2d" | "3-7d" | "8-14d" | "15d+", number> = {
      "0-2d": 0,
      "3-7d": 0,
      "8-14d": 0,
      "15d+": 0,
    };
    for (const q of queue) {
      const a = age(q);
      band[a < 3 ? "0-2d" : a < 8 ? "3-7d" : a < 15 ? "8-14d" : "15d+"]++;
    }
    return {
      total: queue.length,
      unassigned: queue.filter((q) => !q.assessorId).map((q) => q.portfolioId),
      byAgeBand: band,
      overSla: queue.filter((q) => age(q) > slaDays).map((q) => q.portfolioId),
      oldestDays: queue.length ? Math.floor(Math.max(...queue.map(age))) : 0,
    };
  },
);
