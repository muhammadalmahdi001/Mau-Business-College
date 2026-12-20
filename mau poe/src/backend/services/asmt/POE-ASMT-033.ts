import { defineService, ensure } from "../../core/service";
export default defineService<
  {
    adjustment: {
      type: string;
      description: string;
      approvedBy?: string;
      validFrom: string;
      validTo?: string;
      alteresStandard?: boolean;
    };
    assessmentDate: string;
  },
  { applies: boolean; restrictedFields: string[]; problems: string[] }
>(
  {
    code: "POE-ASMT-033",
    name: "Support reasonable adjustment records",
    roles: ["programme_coordinator", "centre_manager", "internal_assessor", "registrar"],
    covers: ["POE-ACC-011", "POE-ACC-013", "POE-ACC-015"],
  },
  ({ adjustment: a, assessmentDate }) => {
    const p: string[] = [];
    if (!a.approvedBy) p.push("adjustment must be approved before it applies");
    if (a.alteresStandard)
      p.push("an adjustment may not alter the competency standard (POE-ACC-013)");
    ensure(a.description.trim().length >= 10, "description required");
    const within = assessmentDate >= a.validFrom && (!a.validTo || assessmentDate <= a.validTo);
    return {
      applies: within && p.length === 0,
      restrictedFields: ["type", "description"],
      problems: p,
    };
  },
);
