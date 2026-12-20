import { defineService } from "../../core/service";
export default defineService<
  {
    portfolios: Array<{ id: string; programmeId: string; state: string; completenessPct: number }>;
  },
  {
    byState: Record<string, number>;
    byProgramme: Record<string, { total: number; avgCompleteness: number }>;
    total: number;
  }
>(
  {
    code: "POE-REP-006",
    name: "Report portfolio completion status",
    roles: [
      "qa_officer",
      "programme_coordinator",
      "registrar",
      "institution_admin",
      "internal_verifier",
      "trainer",
    ],
    covers: ["POE-REP-001", "POE-REP-002", "POE-REP-005", "POE-REP-010"],
  },
  ({ portfolios }) => {
    const bs: Record<string, number> = {};
    const bp: Record<string, { total: number; sum: number }> = {};
    for (const p of portfolios) {
      bs[p.state] = (bs[p.state] ?? 0) + 1;
      const e = (bp[p.programmeId] ??= { total: 0, sum: 0 });
      e.total++;
      e.sum += p.completenessPct;
    }
    return {
      byState: bs,
      byProgramme: Object.fromEntries(
        Object.entries(bp).map(([k, v]) => [
          k,
          { total: v.total, avgCompleteness: Math.round((v.sum / v.total) * 10) / 10 },
        ]),
      ),
      total: portfolios.length,
    };
  },
);
