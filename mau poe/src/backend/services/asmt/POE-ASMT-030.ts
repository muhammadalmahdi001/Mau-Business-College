import { defineService } from "../../core/service";

export interface VacsCheck {
  criterionId: string;
  valid: boolean;
  authentic: boolean;
  current: boolean;
  sufficient: boolean;
  note?: string;
}
export interface SufficiencyChecklistOutput {
  perCriterion: Array<{
    criterionId: string;
    failed: Array<"valid" | "authentic" | "current" | "sufficient">;
    ready: boolean;
  }>;
  readyCount: number;
  notReady: string[];
  recommendation: "ready_for_judgement" | "more_evidence_needed";
  finalDecisionMadeBy: "assessor";
}

/** Valid–Authentic–Current–Sufficient checklist per criterion; produces a readiness recommendation but never a competence decision. */
export default defineService<
  { checks: VacsCheck[]; criterionIds: string[] },
  SufficiencyChecklistOutput
>(
  {
    code: "POE-ASMT-030",
    name: "Support evidence sufficiency checklists",
    roles: ["internal_assessor", "rpl_assessor", "internal_verifier", "trainer"],
  },
  ({ checks, criterionIds }) => {
    const byId = new Map(checks.map((c) => [c.criterionId, c]));
    const perCriterion = criterionIds.map((id) => {
      const c = byId.get(id);
      const failed = (["valid", "authentic", "current", "sufficient"] as const).filter(
        (k) => !c || !c[k],
      );
      return { criterionId: id, failed, ready: !!c && failed.length === 0 };
    });
    const notReady = perCriterion.filter((p) => !p.ready).map((p) => p.criterionId);
    return {
      perCriterion,
      readyCount: perCriterion.length - notReady.length,
      notReady,
      recommendation: notReady.length === 0 ? "ready_for_judgement" : "more_evidence_needed",
      finalDecisionMadeBy: "assessor",
    };
  },
);
