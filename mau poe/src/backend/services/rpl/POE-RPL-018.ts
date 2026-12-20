import { defineService } from "../../core/service";
export default defineService<
  {
    declaration: { declaredAt?: string; statement?: string };
    evidence: Array<{ id: string; kind: string; criterionIds: string[]; verified: boolean }>;
    criteriaTotal: number;
    interview?: { held: boolean; at?: string };
    decision?: { outcome: string; by: string; at: string };
  },
  {
    summary: {
      criteriaWithEvidence: number;
      criteriaTotal: number;
      verifiedItems: number;
      totalItems: number;
      kinds: Record<string, number>;
      interviewHeld: boolean;
      declarationOnFile: boolean;
      decisionRecorded: boolean;
    };
  }
>(
  {
    code: "POE-RPL-018",
    name: "Generate RPL evidence summaries",
    roles: ["rpl_assessor", "internal_verifier", "qa_officer", "programme_coordinator"],
    covers: ["POE-RPL-015"],
  },
  ({ declaration, evidence, criteriaTotal, interview, decision }) => {
    const kinds: Record<string, number> = {};
    for (const e of evidence) kinds[e.kind] = (kinds[e.kind] ?? 0) + 1;
    return {
      summary: {
        criteriaWithEvidence: new Set(evidence.flatMap((e) => e.criterionIds)).size,
        criteriaTotal,
        verifiedItems: evidence.filter((e) => e.verified).length,
        totalItems: evidence.length,
        kinds,
        interviewHeld: !!interview?.held,
        declarationOnFile: !!(declaration.declaredAt && declaration.statement),
        decisionRecorded: !!decision,
      },
    };
  },
);
