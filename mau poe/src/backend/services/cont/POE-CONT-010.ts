import { defineService } from "../../core/service";
export default defineService<
  {
    units: Array<{
      id: string;
      code: string;
      criteriaTotal: number;
      criteriaCovered: number;
      practicalTasksTotal: number;
      practicalTasksDone: number;
      knowledgeItemsTotal: number;
      knowledgeItemsDone: number;
    }>;
  },
  Array<{
    unitId: string;
    code: string;
    coveragePct: number;
    outstandingPractical: number;
    outstandingKnowledge: number;
    status: "not_started" | "in_progress" | "ready_for_review";
  }>
>(
  {
    code: "POE-CONT-010",
    name: "Generate progress summaries by unit",
    roles: "any",
    covers: ["POE-CONT-007", "POE-CONT-008", "POE-CONT-002"],
  },
  ({ units }) =>
    units.map((u) => {
      const op = u.practicalTasksTotal - u.practicalTasksDone;
      const ok = u.knowledgeItemsTotal - u.knowledgeItemsDone;
      const pct = u.criteriaTotal
        ? Math.round((u.criteriaCovered / u.criteriaTotal) * 1000) / 10
        : 0;
      return {
        unitId: u.id,
        code: u.code,
        coveragePct: pct,
        outstandingPractical: op,
        outstandingKnowledge: ok,
        status:
          u.criteriaCovered === 0 && u.practicalTasksDone === 0
            ? ("not_started" as const)
            : pct === 100 && op === 0 && ok === 0
              ? ("ready_for_review" as const)
              : ("in_progress" as const),
      };
    }),
);
