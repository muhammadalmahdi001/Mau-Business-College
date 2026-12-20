import { defineService } from "../../core/service";
export default defineService<
  {
    period: { from: string; to: string };
    sampled: number;
    population: number;
    findings: Array<{ severity: string; category: string }>;
    actions: Array<{ status: string }>;
    decisionsReviewed: number;
    decisionsUpheld: number;
    disagreements: number;
  },
  {
    report: {
      coverage: string;
      sampledPct: number;
      upholdRatePct: number;
      findingsBySeverity: Record<string, number>;
      topCategories: Array<{ category: string; count: number }>;
      actionsOpen: number;
      actionsClosed: number;
      conclusion: "satisfactory" | "satisfactory_with_actions" | "unsatisfactory";
      caveats: string[];
    };
  }
>(
  {
    code: "POE-VER-022",
    name: "Produce internal verification reports",
    roles: ["internal_verifier", "qa_officer"],
  },
  (i) => {
    const sev: Record<string, number> = {};
    const cat = new Map<string, number>();
    for (const f of i.findings) {
      sev[f.severity] = (sev[f.severity] ?? 0) + 1;
      cat.set(f.category, (cat.get(f.category) ?? 0) + 1);
    }
    const uphold = i.decisionsReviewed
      ? Math.round((i.decisionsUpheld / i.decisionsReviewed) * 1000) / 10
      : 0;
    const caveats: string[] = [];
    if (i.sampled === 0) caveats.push("no portfolios were sampled");
    if (i.population && i.sampled / i.population < 0.1)
      caveats.push("sample below 10% of population");
    const conclusion =
      (sev.critical ?? 0) > 0 || uphold < 80
        ? ("unsatisfactory" as const)
        : (sev.major ?? 0) > 0 || i.actions.some((a) => a.status !== "verified_closed")
          ? ("satisfactory_with_actions" as const)
          : ("satisfactory" as const);
    return {
      report: {
        coverage: `${i.period.from} to ${i.period.to}`,
        sampledPct: i.population ? Math.round((i.sampled / i.population) * 1000) / 10 : 0,
        upholdRatePct: uphold,
        findingsBySeverity: sev,
        topCategories: [...cat]
          .map(([category, count]) => ({ category, count }))
          .sort((a, b) => b.count - a.count || a.category.localeCompare(b.category))
          .slice(0, 3),
        actionsOpen: i.actions.filter((a) => !["completed", "verified_closed"].includes(a.status))
          .length,
        actionsClosed: i.actions.filter((a) => ["completed", "verified_closed"].includes(a.status))
          .length,
        conclusion,
        caveats,
      },
    };
  },
);
