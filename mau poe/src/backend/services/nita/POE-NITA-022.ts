import { defineService } from "../../core/service";
export interface Requirement {
  id: string;
  label: string;
  kind: "equipment" | "safety" | "ratio" | "environment";
  minCount?: number;
  maxRatio?: number;
  mandatory: boolean;
}
/** Compares recorded workshop/workplace conditions with the requirements for the practical: equipment counts, safety items, candidate-to-supervisor ratio, environment checks. A failed mandatory safety item stops the assessment. */
export default defineService<
  {
    requirements: Requirement[];
    observed: {
      equipment?: Record<string, number>;
      safety?: Record<string, boolean>;
      candidates: number;
      supervisors: number;
      environment?: Record<string, boolean>;
    };
  },
  {
    suitable: boolean;
    stopAssessment: boolean;
    failures: Array<{ id: string; label: string; detail: string; mandatory: boolean }>;
  }
>(
  {
    code: "POE-NITA-022",
    name: "Support workshop or workplace condition records",
    roles: ["centre_manager", "internal_assessor", "qa_officer", "attachment_supervisor"],
  },
  ({ requirements, observed: o }) => {
    const failures: Array<{ id: string; label: string; detail: string; mandatory: boolean }> = [];
    for (const r of requirements) {
      let detail = "";
      if (r.kind === "equipment") {
        const have = o.equipment?.[r.id] ?? 0;
        if (have < (r.minCount ?? 1)) detail = `${have} available, ${r.minCount ?? 1} needed`;
      } else if (r.kind === "safety") {
        if (!o.safety?.[r.id]) detail = "not confirmed";
      } else if (r.kind === "ratio") {
        const ratio = o.supervisors ? o.candidates / o.supervisors : Infinity;
        if (ratio > (r.maxRatio ?? 1))
          detail = `${o.candidates} candidates per ${o.supervisors || 0} supervisor(s), limit ${r.maxRatio}:1`;
      } else if (!o.environment?.[r.id]) detail = "not confirmed";
      if (detail) failures.push({ id: r.id, label: r.label, detail, mandatory: r.mandatory });
    }
    return {
      suitable: !failures.some((f) => f.mandatory),
      stopAssessment: failures.some(
        (f) => f.mandatory && requirements.find((r) => r.id === f.id)?.kind === "safety",
      ),
      failures,
    };
  },
);
