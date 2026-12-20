import { defineService } from "../../core/service";
export interface M {
  evidenceId: string;
  criterionId: string;
  curriculumVersion: string;
}
/** On a curriculum change nothing is deleted: mappings to retired criteria become legacy and keep their original version. */
export default defineService<
  { mappings: M[]; newVersion: string; currentCriterionIds: string[] },
  { current: M[]; legacy: M[]; unaffected: number }
>(
  {
    code: "POE-CORE-017",
    name: "Preserve historical evidence when programme requirements change",
    roles: ["programme_coordinator", "qa_officer", "registrar"],
  },
  ({ mappings, newVersion, currentCriterionIds }) => {
    const live = new Set(currentCriterionIds);
    const current = mappings.filter((m) => live.has(m.criterionId));
    const legacy = mappings.filter((m) => !live.has(m.criterionId));
    return {
      current: current.map((m) => ({ ...m })),
      legacy: legacy.map((m) => ({ ...m })),
      unaffected: current.filter((m) => m.curriculumVersion === newVersion).length,
    };
  },
);
