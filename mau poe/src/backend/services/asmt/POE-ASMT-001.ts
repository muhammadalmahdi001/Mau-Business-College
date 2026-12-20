import { defineService } from "../../core/service";
import { Problems } from "../../core/validate";
const METHODS = [
  "observation",
  "questioning",
  "written",
  "practical",
  "project",
  "product_review",
  "third_party_report",
  "portfolio",
  "workplace",
  "simulation",
];
export default defineService<
  {
    plan: {
      unitId: string;
      curriculumVersion: string;
      tasks: Array<{ id: string; method: string; criterionIds: string[]; summative: boolean }>;
    };
    criteria: Array<{ id: string; code: string; required: boolean }>;
    minMethodsPerUnit?: number;
  },
  { valid: boolean; problems: string[]; uncovered: string[]; methodsUsed: string[] }
>(
  {
    code: "POE-ASMT-001",
    name: "Create assessment plans for applicable units",
    roles: ["trainer", "internal_assessor", "programme_coordinator", "qa_officer"],
  },
  ({ plan, criteria, minMethodsPerUnit = 2 }) => {
    const p = new Problems();
    const ids = new Set(criteria.map((c) => c.id));
    const seen = new Set<string>();
    for (const t of plan.tasks) {
      p.check(!seen.has(t.id), `duplicate task ${t.id}`);
      seen.add(t.id);
      p.check(METHODS.includes(t.method), `${t.id}: unknown method ${t.method}`);
      p.check(t.criterionIds.length > 0, `${t.id}: no criteria`);
      for (const c of t.criterionIds) p.check(ids.has(c), `${t.id}: criterion ${c} not in unit`);
    }
    const covered = new Set(plan.tasks.flatMap((t) => t.criterionIds));
    const unc = criteria.filter((c) => c.required && !covered.has(c.id)).map((c) => c.code);
    p.check(!unc.length, `required criteria not assessed: ${unc.join(", ")}`);
    const m = [...new Set(plan.tasks.map((t) => t.method))];
    p.check(m.length >= minMethodsPerUnit, `use at least ${minMethodsPerUnit} assessment methods`);
    p.check(
      plan.tasks.some((t) => t.summative),
      "plan needs at least one summative task",
    );
    return { valid: p.ok, problems: p.list, uncovered: unc, methodsUsed: m };
  },
);
