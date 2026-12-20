import { defineService } from "../../core/service";
export default defineService<
  {
    events: Array<{
      at: string;
      unitId: string;
      kind: "assessment" | "remediation" | "reassessment";
      outcome?: string;
      note?: string;
    }>;
  },
  Array<{
    unitId: string;
    attempts: number;
    timeline: Array<{ at: string; kind: string; outcome?: string }>;
    daysToCompetence?: number;
    currentStatus: "competent" | "not_yet_competent" | "in_progress";
  }>
>(
  {
    code: "POE-CONT-020",
    name: "Preserve the history of reassessment and remediation",
    roles: "any",
  },
  ({ events }) => {
    const by = new Map<string, typeof events>();
    for (const e of events) by.set(e.unitId, [...(by.get(e.unitId) ?? []), e]);
    return [...by].map(([unitId, es]) => {
      const s = [...es].sort((a, b) => a.at.localeCompare(b.at));
      const att = s.filter((e) => e.kind !== "remediation" && e.outcome);
      const last = att[att.length - 1];
      const comp = att.find((e) => e.outcome === "competent");
      return {
        unitId,
        attempts: att.length,
        timeline: s.map((e) => ({ at: e.at, kind: e.kind, outcome: e.outcome })),
        daysToCompetence: comp
          ? Math.floor((Date.parse(comp.at) - Date.parse(s[0].at)) / 86400000)
          : undefined,
        currentStatus:
          last?.outcome === "competent"
            ? ("competent" as const)
            : last
              ? ("not_yet_competent" as const)
              : ("in_progress" as const),
      };
    });
  },
);
