import { defineService } from "../../core/service";
import { mean, stdev } from "../../core/validate";
export default defineService<
  {
    decisions: Array<{ assessorId: string; competent: boolean }>;
    minDecisions?: number;
    zThreshold?: number;
  },
  {
    cohortCompetentPct: number;
    assessors: Array<{
      assessorId: string;
      n: number;
      competentPct: number;
      z: number | null;
      flag: "lenient" | "strict" | null;
    }>;
  }
>(
  {
    code: "POE-VER-010",
    name: "Review assessment decisions for consistency",
    roles: ["internal_verifier", "qa_officer"],
  },
  ({ decisions, minDecisions = 8, zThreshold = 1.5 }) => {
    const by = new Map<string, boolean[]>();
    for (const d of decisions) by.set(d.assessorId, [...(by.get(d.assessorId) ?? []), d.competent]);
    const rows = [...by].map(([assessorId, xs]) => ({
      assessorId,
      n: xs.length,
      pct: (xs.filter(Boolean).length / xs.length) * 100,
    }));
    const eligible = rows.filter((r) => r.n >= minDecisions);
    const m = mean(eligible.map((r) => r.pct));
    const sd = stdev(eligible.map((r) => r.pct));
    const all = decisions.length
      ? (decisions.filter((d) => d.competent).length / decisions.length) * 100
      : 0;
    return {
      cohortCompetentPct: Math.round(all * 10) / 10,
      assessors: rows
        .sort((a, b) => a.assessorId.localeCompare(b.assessorId))
        .map((r) => {
          const z =
            r.n >= minDecisions && sd > 0 && eligible.length >= 3
              ? Math.round(((r.pct - m) / sd) * 100) / 100
              : null;
          return {
            assessorId: r.assessorId,
            n: r.n,
            competentPct: Math.round(r.pct * 10) / 10,
            z,
            flag:
              z !== null && z > zThreshold
                ? ("lenient" as const)
                : z !== null && z < -zThreshold
                  ? ("strict" as const)
                  : null,
          };
        }),
    };
  },
);
