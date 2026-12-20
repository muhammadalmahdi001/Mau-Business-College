import { defineService } from "../../core/service";
export default defineService<
  {
    criticalAspects: Array<{
      id: string;
      unitId: string;
      text: string;
      criterionIds: string[];
      safetyRelated?: boolean;
    }>;
    criteria: Array<{ id: string; unitId: string }>;
    assessmentTasks: Array<{ id: string; criterionIds: string[] }>;
  },
  { problems: string[]; aspectsNotAssessed: string[]; safetyAspects: string[] }
>(
  {
    code: "POE-MAP-010",
    name: "Maintain critical aspects of competence",
    roles: ["programme_coordinator", "qa_officer", "institution_admin"],
  },
  ({ criticalAspects, criteria, assessmentTasks }) => {
    const byId = new Map(criteria.map((c) => [c.id, c.unitId]));
    const assessed = new Set(assessmentTasks.flatMap((t) => t.criterionIds));
    const problems: string[] = [];
    const not: string[] = [];
    for (const a of criticalAspects) {
      if (!a.criterionIds.length) problems.push(`${a.id}: linked to no criterion`);
      for (const c of a.criterionIds) {
        if (!byId.has(c)) problems.push(`${a.id}: unknown criterion ${c}`);
        else if (byId.get(c) !== a.unitId)
          problems.push(`${a.id}: criterion ${c} belongs to a different unit`);
      }
      if (a.criterionIds.length && !a.criterionIds.some((c) => assessed.has(c))) not.push(a.id);
    }
    return {
      problems,
      aspectsNotAssessed: not,
      safetyAspects: criticalAspects.filter((a) => a.safetyRelated).map((a) => a.id),
    };
  },
);
