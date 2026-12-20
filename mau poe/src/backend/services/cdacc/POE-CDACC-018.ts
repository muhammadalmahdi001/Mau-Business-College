import { defineService } from "../../core/service";
export default defineService<
  {
    candidateRef?: string;
    units: Array<{
      unitCode: string;
      evidenceItems: number;
      criteriaCovered: number;
      criteriaTotal: number;
      recommendation: "competent" | "not_yet_competent" | "incomplete";
    }>;
    generatedFromFinalDecisions: boolean;
  },
  {
    rows: Array<{
      unitCode: string;
      coveragePct: number;
      evidenceItems: number;
      recommendation: string;
    }>;
    statusLine: string;
    disclaimers: string[];
  }
>(
  { code: "POE-CDACC-018", name: "Generate configurable assessment summary reports", roles: "any" },
  ({ candidateRef, units, generatedFromFinalDecisions }) => ({
    rows: units.map((u) => ({
      unitCode: u.unitCode,
      coveragePct: u.criteriaTotal
        ? Math.round((u.criteriaCovered / u.criteriaTotal) * 1000) / 10
        : 0,
      evidenceItems: u.evidenceItems,
      recommendation: u.recommendation,
    })),
    statusLine: generatedFromFinalDecisions
      ? "Based on final internal decisions"
      : "DRAFT - based on recommendations, not final decisions",
    disclaimers: [
      "Internal summary for assessment preparation; not an official result or certificate.",
      ...(candidateRef ? [] : ["Candidate reference not recorded."]),
    ],
  }),
);
