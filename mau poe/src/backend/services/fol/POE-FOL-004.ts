import { defineService } from "../../core/service";
export default defineService<
  {
    unitCode: string;
    folio: number;
    evidence: Array<{
      evidenceId: string;
      title: string;
      criterionCodes: string[];
      status: string;
    }>;
  },
  {
    header: string;
    rows: Array<{ evidenceId: string; title: string; criteria: string; status: string }>;
    criteriaCovered: string[];
  }
>(
  { code: "POE-FOL-004", name: "Generate a folio sheet for each evidence group", roles: "any" },
  ({ unitCode, folio, evidence }) => ({
    header: `Folio ${folio} - ${unitCode}`,
    rows: evidence.map((e) => ({
      evidenceId: e.evidenceId,
      title: e.title,
      criteria: [...e.criterionCodes].sort().join(", "),
      status: e.status,
    })),
    criteriaCovered: [...new Set(evidence.flatMap((e) => e.criterionCodes))].sort(),
  }),
);
