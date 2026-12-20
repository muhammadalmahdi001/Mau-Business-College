import { defineService } from "../../core/service";
export default defineService<
  {
    portfolios: Array<{
      id: string;
      learnerId: string;
      actions: Array<{
        id: string;
        status: string;
        dueOn: string;
        source: "assessor" | "verifier" | "readiness";
      }>;
    }>;
    asOf: string;
  },
  {
    totalOpen: number;
    blocking: Array<{ portfolioId: string; open: number; overdue: number; sources: string[] }>;
    clearPortfolios: string[];
  }
>(
  {
    code: "POE-SUB-022",
    name: "Track unresolved remediation actions",
    roles: ["programme_coordinator", "internal_assessor", "qa_officer", "trainer"],
  },
  ({ portfolios, asOf }) => {
    const day = asOf.slice(0, 10);
    const blocking: Array<{
      portfolioId: string;
      open: number;
      overdue: number;
      sources: string[];
    }> = [];
    const clear: string[] = [];
    let total = 0;
    for (const p of portfolios) {
      const open = p.actions.filter((a) => ["open", "in_progress"].includes(a.status));
      total += open.length;
      if (open.length)
        blocking.push({
          portfolioId: p.id,
          open: open.length,
          overdue: open.filter((a) => a.dueOn < day).length,
          sources: [...new Set(open.map((a) => a.source))].sort(),
        });
      else clear.push(p.id);
    }
    return {
      totalOpen: total,
      blocking: blocking.sort(
        (a, b) => b.overdue - a.overdue || a.portfolioId.localeCompare(b.portfolioId),
      ),
      clearPortfolios: clear,
    };
  },
);
