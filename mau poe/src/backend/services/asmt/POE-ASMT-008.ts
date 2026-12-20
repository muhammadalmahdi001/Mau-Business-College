import { defineService, needRt } from "../../core/service";
import { C2 } from "../../runtime/collections";
import type { TaskDoc } from "./POE-ASMT-007";
export interface MethodRequirement {
  unitId: string;
  required: Array<TaskDoc["method"]>;
  minDistinctMethods: number;
  practicalMustBeObserved?: boolean;
}
/** Maps assessment METHODS to the competencies they must demonstrate: for each unit, which methods the awarding body requires, how many different methods must be used, and whether the practical criteria must be directly observed. Compares the unit's active tasks with that requirement and says exactly which method is missing for which criteria. */
export default defineService<
  { requirements: MethodRequirement[]; unitId?: string },
  {
    units: Array<{
      unitId: string;
      ok: boolean;
      methodsUsed: string[];
      missingMethods: string[];
      distinctShortBy: number;
      practicalNotObserved: string[];
    }>;
  }
>(
  {
    code: "POE-ASMT-008",
    name: "Map assessment methods to required competencies",
    roles: ["programme_coordinator", "internal_assessor", "qa_officer", "internal_verifier"],
  },
  ({ requirements, unitId }, ctx) => {
    const rt = needRt(ctx);
    const tasks = rt.store.list<TaskDoc>(C2.tasks, (t) => !t.retired).map((x) => x.doc);
    const crit = rt.store
      .list<{ id: string; unitId: string; practical?: boolean }>(C2.criteria)
      .map((x) => x.doc);
    return {
      units: requirements
        .filter((r) => !unitId || r.unitId === unitId)
        .map((r) => {
          const ts = tasks.filter((t) => t.unitId === r.unitId);
          const used = [...new Set(ts.map((t) => t.method))].sort();
          const missing = r.required.filter((m) => !used.includes(m));
          const obs = new Set(
            ts
              .filter((t) => t.method === "observation" || t.method === "third_party")
              .flatMap((t) => t.criterionIds),
          );
          const pnot = r.practicalMustBeObserved
            ? crit
                .filter((c) => c.unitId === r.unitId && c.practical && !obs.has(c.id))
                .map((c) => c.id)
            : [];
          const short = Math.max(0, r.minDistinctMethods - used.length);
          return {
            unitId: r.unitId,
            ok: !missing.length && !short && !pnot.length,
            methodsUsed: used,
            missingMethods: missing,
            distinctShortBy: short,
            practicalNotObserved: pnot,
          };
        }),
    };
  },
);
