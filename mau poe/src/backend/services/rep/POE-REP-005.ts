import { defineService } from "../../core/service";
export default defineService<
  {
    portfolios: Array<{ programmeId: string; state: string; completenessPct: number }>;
    overdueReviews: number;
    openAppeals: number;
    openCorrectiveActions: number;
    integrationStatus: "healthy" | "degraded" | "unhealthy";
    minCell?: number;
  },
  {
    tiles: Array<{ label: string; value: string | number; severity: "ok" | "watch" | "act" }>;
    programmes: Array<{ programmeId: string; portfolios: number; avgCompleteness: number | null }>;
  }
>(
  {
    code: "POE-REP-005",
    name: "Provide authorised institutional oversight dashboards",
    roles: ["qa_officer", "institution_admin", "registrar", "programme_coordinator", "auditor"],
  },
  ({
    portfolios,
    overdueReviews,
    openAppeals,
    openCorrectiveActions,
    integrationStatus,
    minCell = 5,
  }) => {
    const by = new Map<string, number[]>();
    for (const p of portfolios)
      by.set(p.programmeId, [...(by.get(p.programmeId) ?? []), p.completenessPct]);
    const sev = (n: number, w: number, a: number) =>
      n >= a ? ("act" as const) : n >= w ? ("watch" as const) : ("ok" as const);
    return {
      tiles: [
        {
          label: "Active portfolios",
          value: portfolios.filter((p) => !["archived", "withdrawn"].includes(p.state)).length,
          severity: "ok",
        },
        { label: "Overdue reviews", value: overdueReviews, severity: sev(overdueReviews, 1, 10) },
        { label: "Open appeals", value: openAppeals, severity: sev(openAppeals, 1, 5) },
        {
          label: "Open corrective actions",
          value: openCorrectiveActions,
          severity: sev(openCorrectiveActions, 3, 10),
        },
        {
          label: "Integrations",
          value: integrationStatus,
          severity:
            integrationStatus === "healthy"
              ? "ok"
              : integrationStatus === "degraded"
                ? "watch"
                : "act",
        },
      ],
      programmes: [...by]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([programmeId, xs]) => ({
          programmeId,
          portfolios: xs.length,
          avgCompleteness:
            xs.length >= minCell
              ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10
              : null,
        })),
    };
  },
);
