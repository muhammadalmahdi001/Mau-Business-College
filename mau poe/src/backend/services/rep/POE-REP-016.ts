import { defineService } from "../../core/service";
import type { Evidence } from "../../core/types";
export default defineService<
  { evidence: Evidence[] },
  {
    bySource: Record<string, number>;
    simulatedPct: number;
    workplacePct: number;
    learnerOnlyCriteria: string[];
    totalUsable: number;
  }
>(
  {
    code: "POE-REP-016",
    name: "Report evidence sources and provenance",
    roles: [
      "qa_officer",
      "internal_verifier",
      "programme_coordinator",
      "internal_assessor",
      "institution_admin",
    ],
    covers: ["POE-REP-017", "POE-REP-018"],
  },
  ({ evidence }) => {
    const use = evidence.filter((e) => ["submitted", "accepted"].includes(e.status));
    const by: Record<string, number> = {};
    for (const e of use) by[e.source] = (by[e.source] ?? 0) + 1;
    const pct = (n: number) => (use.length ? Math.round((n / use.length) * 1000) / 10 : 0);
    const crit = new Map<string, Set<string>>();
    for (const e of use)
      for (const c of e.criterionIds) crit.set(c, (crit.get(c) ?? new Set()).add(e.source));
    return {
      bySource: by,
      simulatedPct: pct(use.filter((e) => e.simulated || e.source === "vbl").length),
      workplacePct: pct(use.filter((e) => e.source === "supervisor").length),
      learnerOnlyCriteria: [...crit]
        .filter(([, s]) => s.size === 1 && s.has("learner"))
        .map(([c]) => c)
        .sort(),
      totalUsable: use.length,
    };
  },
);
