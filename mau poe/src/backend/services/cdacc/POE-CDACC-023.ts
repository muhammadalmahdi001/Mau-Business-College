import { defineService } from "../../core/service";
export default defineService<
  {
    gaps: Array<{
      criterionId: string;
      code: string;
      kind: "missing" | "insufficient" | "not_authentic" | "not_current";
    }>;
    actions: Array<{ criterionId: string; action: string; ownerId: string; dueOn: string }>;
    assessmentDate: string;
  },
  { covered: string[]; uncovered: string[]; lateActions: string[]; problems: string[] }
>(
  {
    code: "POE-CDACC-023",
    name: "Record corrective action following an evidence-gap review",
    roles: ["internal_assessor", "trainer", "programme_coordinator"],
    covers: ["POE-CDACC-022"],
  },
  ({ gaps, actions, assessmentDate }) => {
    const p: string[] = [];
    for (const a of actions) {
      if (a.action.trim().length < 15) p.push(`${a.criterionId}: action too vague`);
      if (!a.ownerId) p.push(`${a.criterionId}: owner required`);
    }
    const ids = new Set(actions.map((a) => a.criterionId));
    return {
      covered: gaps.filter((g) => ids.has(g.criterionId)).map((g) => g.code),
      uncovered: gaps.filter((g) => !ids.has(g.criterionId)).map((g) => g.code),
      lateActions: actions.filter((a) => a.dueOn > assessmentDate).map((a) => a.criterionId),
      problems: p,
    };
  },
);
