import { defineService } from "../../core/service";

export interface PriorEvidenceMapping {
  evidenceId: string;
  criterionId: string;
  evidenceDate: string;
  kind: "work_sample" | "certificate" | "reference" | "training_record";
}
export interface RplMappingOutput {
  perCriterion: Array<{
    criterionId: string;
    current: string[];
    stale: string[];
    status: "covered" | "stale_only" | "uncovered";
    needsChallengeOrInterview: boolean;
  }>;
  coveredPct: number;
}

/** Maps prior evidence to criteria while enforcing currency: evidence older than the limit does not cover a criterion, and certificate-only coverage still needs a practical check. */
export default defineService<
  { criterionIds: string[]; mappings: PriorEvidenceMapping[]; asOf: string; maxAgeYears: number },
  RplMappingOutput
>(
  {
    code: "POE-RPL-007",
    name: "Map prior evidence to applicable competency criteria",
    roles: ["rpl_assessor", "student", "programme_coordinator"],
  },
  ({ criterionIds, mappings, asOf, maxAgeYears }) => {
    const age = (d: string) => (Date.parse(asOf) - Date.parse(d)) / (365.25 * 86400000);
    const perCriterion = criterionIds.map((id) => {
      const mine = mappings.filter((m) => m.criterionId === id);
      const current = mine.filter((m) => age(m.evidenceDate) <= maxAgeYears);
      const stale = mine.filter((m) => age(m.evidenceDate) > maxAgeYears);
      const practical = current.some(
        (m) => m.kind === "work_sample" || m.kind === "training_record",
      );
      return {
        criterionId: id,
        current: current.map((m) => m.evidenceId),
        stale: stale.map((m) => m.evidenceId),
        status: (current.length ? "covered" : stale.length ? "stale_only" : "uncovered") as
          | "covered"
          | "stale_only"
          | "uncovered",
        needsChallengeOrInterview: current.length > 0 && !practical,
      };
    });
    return {
      perCriterion,
      coveredPct: criterionIds.length
        ? Math.round(
            (perCriterion.filter((p) => p.status === "covered").length / criterionIds.length) *
              1000,
          ) / 10
        : 0,
    };
  },
);
