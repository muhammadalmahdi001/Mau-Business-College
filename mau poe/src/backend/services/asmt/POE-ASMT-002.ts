import { defineService } from "../../core/service";
export default defineService<
  {
    plan: { id: string; curriculumVersion: string; approvedOn?: string };
    curriculum: { version: string; status: string; effectiveFrom: string; effectiveTo?: string };
    assessmentDate: string;
  },
  { compatible: boolean; reasons: string[] }
>(
  {
    code: "POE-ASMT-002",
    name: "Associate assessment plans with curriculum versions",
    roles: ["trainer", "internal_assessor", "programme_coordinator", "qa_officer"],
  },
  ({ plan, curriculum: c, assessmentDate }) => {
    const r: string[] = [];
    if (plan.curriculumVersion !== c.version)
      r.push(`plan is for ${plan.curriculumVersion}, curriculum is ${c.version}`);
    if (c.status !== "approved") r.push(`curriculum is ${c.status}`);
    if (assessmentDate < c.effectiveFrom || (c.effectiveTo && assessmentDate > c.effectiveTo))
      r.push("assessment date outside curriculum validity");
    if (!plan.approvedOn) r.push("plan not approved");
    return { compatible: !r.length, reasons: r };
  },
);
