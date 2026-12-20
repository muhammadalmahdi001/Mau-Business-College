import { defineService } from "../../core/service";
export default defineService<
  {
    plan: { start: string; end: string; criteriaTotal: number };
    evidence: Array<{ collectedAt: string; criterionIds: string[]; status: string }>;
    asOf: string;
    toleranceDays?: number;
  },
  {
    expectedCoveragePct: number;
    actualCoveragePct: number;
    behindByPct: number;
    status: "on_track" | "behind" | "ahead";
    criteriaCovered: number;
  }
>(
  {
    code: "POE-CDACC-006",
    name: "Support continuous PoE compilation during training",
    roles: "any",
    covers: ["POE-CDACC-007"],
  },
  ({ plan, evidence, asOf, toleranceDays = 14 }) => {
    const total = Date.parse(plan.end) - Date.parse(plan.start);
    const elapsed = Math.min(Math.max(Date.parse(asOf) - Date.parse(plan.start), 0), total);
    const exp = total > 0 ? (elapsed / total) * 100 : 100;
    const cov = new Set(
      evidence
        .filter((e) => ["submitted", "accepted"].includes(e.status) && e.collectedAt <= asOf)
        .flatMap((e) => e.criterionIds),
    ).size;
    const act = plan.criteriaTotal ? (cov / plan.criteriaTotal) * 100 : 100;
    const tol = total > 0 ? ((toleranceDays * 86400000) / total) * 100 : 0;
    const diff = exp - act;
    return {
      expectedCoveragePct: Math.round(exp * 10) / 10,
      actualCoveragePct: Math.round(act * 10) / 10,
      behindByPct: Math.round(Math.max(diff, 0) * 10) / 10,
      status:
        diff > tol ? ("behind" as const) : diff < -tol ? ("ahead" as const) : ("on_track" as const),
      criteriaCovered: cov,
    };
  },
);
