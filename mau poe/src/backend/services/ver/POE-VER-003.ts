import { defineService } from "../../core/service";
import { Problems, isoOk } from "../../core/validate";
export default defineService<
  {
    plan: {
      period: { from: string; to: string };
      verifierIds: string[];
      assessorIds: string[];
      units: string[];
      baseRatePct: number;
      minPerAssessor: number;
      milestones: Array<{ name: string; on: string }>;
    };
  },
  { valid: boolean; problems: string[]; assessorsWithoutVerifier: string[] }
>(
  {
    code: "POE-VER-003",
    name: "Create internal verification plans",
    roles: ["qa_officer", "internal_verifier"],
  },
  ({ plan }) => {
    const p = new Problems();
    p.check(
      isoOk(plan.period.from) && isoOk(plan.period.to) && plan.period.to > plan.period.from,
      "period invalid",
    );
    p.check(plan.verifierIds.length > 0, "assign at least one verifier");
    p.check(plan.assessorIds.length > 0, "list the assessors covered");
    p.check(plan.units.length > 0, "list units");
    p.check(plan.baseRatePct > 0 && plan.baseRatePct <= 100, "sampling rate 1-100");
    p.check(plan.minPerAssessor >= 1, "minimum per assessor >= 1");
    const overlap = plan.verifierIds.filter((v) => plan.assessorIds.includes(v));
    p.check(
      !overlap.length,
      `verifiers also listed as assessors: ${overlap.join(", ")} (allowed only with per-portfolio independence)`,
    );
    for (const m of plan.milestones)
      p.check(
        m.on >= plan.period.from && m.on <= plan.period.to,
        `milestone ${m.name} outside the period`,
      );
    const without = plan.assessorIds.filter((a) => !plan.verifierIds.some((v) => v !== a));
    return { valid: p.ok, problems: p.list, assessorsWithoutVerifier: without };
  },
);
