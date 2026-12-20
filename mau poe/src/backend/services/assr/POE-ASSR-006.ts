import { defineService } from "../../core/service";
export default defineService<
  {
    units: Array<{ id: string; code: string }>;
    criteria: Array<{ id: string; unitId: string; required: boolean }>;
    decisions: Array<{ criterionId: string; outcome: string; status: string }>;
    competentValues?: string[];
  },
  Array<{
    unitId: string;
    code: string;
    reviewed: number;
    total: number;
    competent: number;
    notYet: number;
    state: "not_started" | "in_review" | "ready_for_unit_recommendation";
  }>
>(
  {
    code: "POE-ASSR-006",
    name: "Support unit-by-unit review",
    roles: ["internal_assessor", "rpl_assessor", "internal_verifier"],
    covers: ["POE-ASSR-007"],
  },
  ({ units, criteria, decisions, competentValues = ["competent"] }) =>
    units.map((u) => {
      const cs = criteria.filter((c) => c.unitId === u.id && c.required);
      const last = (id: string) => decisions.filter((d) => d.criterionId === id).pop();
      const rev = cs.filter((c) => last(c.id));
      const comp = rev.filter((c) => competentValues.includes(last(c.id)!.outcome)).length;
      return {
        unitId: u.id,
        code: u.code,
        reviewed: rev.length,
        total: cs.length,
        competent: comp,
        notYet: rev.length - comp,
        state: !rev.length
          ? ("not_started" as const)
          : rev.length < cs.length
            ? ("in_review" as const)
            : ("ready_for_unit_recommendation" as const),
      };
    }),
);
