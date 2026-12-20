import { defineService } from "../../core/service";
export default defineService<
  {
    decisions: Array<{ programmeId: string; outcome: string; status: string; learnerId: string }>;
    competentValues?: string[];
  },
  Array<{
    programmeId: string;
    final: number;
    competent: number;
    notYetCompetent: number;
    competentPct: number;
    provisional: number;
    learners: number;
  }>
>(
  {
    code: "POE-REP-014",
    name: "Report assessment decisions by programme",
    roles: [
      "qa_officer",
      "programme_coordinator",
      "registrar",
      "institution_admin",
      "internal_verifier",
    ],
  },
  ({ decisions, competentValues = ["competent"] }) => {
    const by = new Map<string, typeof decisions>();
    for (const d of decisions) by.set(d.programmeId, [...(by.get(d.programmeId) ?? []), d]);
    return [...by]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([programmeId, ds]) => {
        const fin = ds.filter((d) => d.status !== "recommended");
        const c = fin.filter((d) => competentValues.includes(d.outcome)).length;
        return {
          programmeId,
          final: fin.length,
          competent: c,
          notYetCompetent: fin.length - c,
          competentPct: fin.length ? Math.round((c / fin.length) * 1000) / 10 : 0,
          provisional: ds.length - fin.length,
          learners: new Set(ds.map((d) => d.learnerId)).size,
        };
      });
  },
);
