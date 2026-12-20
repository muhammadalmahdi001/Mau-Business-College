import { defineService } from "../../core/service";
import { Problems, isoOk, words } from "../../core/validate";
export default defineService<
  {
    plan: {
      learnerId: string;
      criterionIds: string[];
      actions: Array<{ what: string; how: string; dueOn: string; measure: string }>;
      createdOn: string;
    };
  },
  { valid: boolean; problems: string[] }
>(
  {
    code: "POE-CONT-005",
    name: "Record learner improvement actions",
    roles: ["trainer", "internal_assessor", "student"],
  },
  ({ plan }) => {
    const p = new Problems();
    p.check(plan.actions.length > 0, "at least one action");
    p.check(plan.criterionIds.length > 0, "link the criteria being improved");
    plan.actions.forEach((a, i) => {
      const n = i + 1;
      p.check(words(a.what) >= 4, `action ${n}: say specifically what will be improved`);
      p.check(words(a.how) >= 4, `action ${n}: say how`);
      p.check(
        isoOk(a.dueOn) && a.dueOn > plan.createdOn,
        `action ${n}: due date must be after creation`,
      );
      p.check(words(a.measure) >= 3, `action ${n}: say how success is measured`);
    });
    return { valid: p.ok, problems: p.list };
  },
);
