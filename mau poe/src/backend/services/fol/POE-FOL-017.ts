import { defineService } from "../../core/service";
export default defineService<
  {
    references: Array<{ from: string; evidenceId: string }>;
    existingEvidenceIds: string[];
    withdrawnIds?: string[];
  },
  Array<{ from: string; evidenceId: string; problem: "not_found" | "withdrawn" }>
>(
  { code: "POE-FOL-017", name: "Identify broken evidence references", roles: "any" },
  ({ references, existingEvidenceIds, withdrawnIds = [] }) => {
    const ex = new Set(existingEvidenceIds);
    const wd = new Set(withdrawnIds);
    return references.flatMap(
      (r): Array<{ from: string; evidenceId: string; problem: "not_found" | "withdrawn" }> =>
        !ex.has(r.evidenceId)
          ? [{ ...r, problem: "not_found" as const }]
          : wd.has(r.evidenceId)
            ? [{ ...r, problem: "withdrawn" as const }]
            : [],
    );
  },
);
