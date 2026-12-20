import { defineService } from "../../core/service";
/** Activity completion (LMS/VBL) is never treated as competence. */
export default defineService<
  {
    activities: Array<{
      id: string;
      completed: boolean;
      criterionIds: string[];
      requiresAssessorJudgement: boolean;
    }>;
    decisions: Array<{ criterionId: string; outcome: string; status: string }>;
  },
  Array<{ criterionId: string; activitiesCompleted: number; competent: boolean; note: string }>
>(
  {
    code: "POE-CONT-017",
    name: "Distinguish learning activity completion from competence",
    roles: "any",
  },
  ({ activities, decisions }) => {
    const ids = [...new Set(activities.flatMap((a) => a.criterionIds))];
    return ids.map((c) => {
      const done = activities.filter((a) => a.completed && a.criterionIds.includes(c)).length;
      const competent = decisions.some(
        (d) => d.criterionId === c && d.status === "final" && d.outcome === "competent",
      );
      return {
        criterionId: c,
        activitiesCompleted: done,
        competent,
        note: competent
          ? "competence recorded by assessor decision"
          : done
            ? "activities completed; no assessor decision yet"
            : "no activity completed",
      };
    });
  },
);
