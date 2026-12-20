import { defineService } from "../../core/service";

export interface MapCriterion {
  id: string;
  code: string;
  required: boolean;
}
export interface MapEvidence {
  id: string;
  status: string;
  criterionIds: string[];
}
export interface UnmappedOutput {
  unmappedRequired: string[];
  unmappedOptional: string[];
  mappedOnlyToInactive: string[];
  blocking: boolean;
}

/** Lists performance criteria with no live evidence mapped to them, separating required from optional and those that rest only on draft or withdrawn items. */
export default defineService<{ criteria: MapCriterion[]; evidence: MapEvidence[] }, UnmappedOutput>(
  {
    code: "POE-SUB-003",
    name: "Identify unmapped performance criteria",
    roles: ["student", "trainer", "internal_assessor", "programme_coordinator"],
  },
  ({ criteria, evidence }) => {
    const live = new Set(["submitted", "accepted", "staged"]);
    const unmapped = criteria.filter((c) => !evidence.some((e) => e.criterionIds.includes(c.id)));
    const inactiveOnly = criteria.filter((c) => {
      const m = evidence.filter((e) => e.criterionIds.includes(c.id));
      return m.length > 0 && m.every((e) => !live.has(e.status));
    });
    return {
      unmappedRequired: unmapped.filter((c) => c.required).map((c) => c.code),
      unmappedOptional: unmapped.filter((c) => !c.required).map((c) => c.code),
      mappedOnlyToInactive: inactiveOnly.map((c) => c.code),
      blocking: unmapped.some((c) => c.required) || inactiveOnly.some((c) => c.required),
    };
  },
);
