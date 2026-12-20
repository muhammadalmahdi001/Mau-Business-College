import { defineService } from "../../core/service";
export default defineService<
  {
    units: Array<{ id: string; code: string; title: string }>;
    criteria: Array<{ id: string; unitId: string; code: string; required: boolean }>;
    evidence: Array<{ id: string; title: string; criterionIds: string[]; status: string }>;
  },
  Array<{
    unitId: string;
    heading: string;
    evidenceIds: string[];
    coveredCriteria: string[];
    uncoveredRequired: string[];
    complete: boolean;
  }>
>(
  { code: "POE-FOL-005", name: "Generate unit-specific portfolio sections", roles: "any" },
  ({ units, criteria, evidence }) =>
    units.map((u) => {
      const cs = criteria.filter((c) => c.unitId === u.id);
      const ev = evidence.filter(
        (e) =>
          ["submitted", "accepted"].includes(e.status) &&
          e.criterionIds.some((id) => cs.some((c) => c.id === id)),
      );
      const covered = cs.filter((c) => ev.some((e) => e.criterionIds.includes(c.id)));
      const unc = cs.filter((c) => c.required && !covered.includes(c)).map((c) => c.code);
      return {
        unitId: u.id,
        heading: `${u.code} - ${u.title}`,
        evidenceIds: ev.map((e) => e.id).sort(),
        coveredCriteria: covered.map((c) => c.code).sort(),
        uncoveredRequired: unc,
        complete: unc.length === 0,
      };
    }),
);
