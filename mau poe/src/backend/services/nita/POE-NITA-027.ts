import { defineService } from "../../core/service";
export default defineService<
  {
    expectedCandidates: string[];
    results: Array<{
      candidateRef: string;
      outcome?: string;
      observationsRecorded: boolean;
      safetyChecklistDone: boolean;
    }>;
    declaration: boolean;
  },
  {
    complete: boolean;
    missingResults: string[];
    unexpected: string[];
    incomplete: Array<{ candidateRef: string; issues: string[] }>;
  }
>(
  {
    code: "POE-NITA-027",
    name: "Support examiner submission of assessment results for authorised review",
    roles: ["internal_assessor", "external_assessor"],
  },
  ({ expectedCandidates, results, declaration }) => {
    const got = new Set(results.map((r) => r.candidateRef));
    const incomplete = results
      .map((r) => ({
        candidateRef: r.candidateRef,
        issues: [
          ...(r.outcome ? [] : ["outcome missing"]),
          ...(r.observationsRecorded ? [] : ["observations missing"]),
          ...(r.safetyChecklistDone ? [] : ["safety checklist missing"]),
        ],
      }))
      .filter((r) => r.issues.length);
    const missing = expectedCandidates.filter((c) => !got.has(c));
    const unexpected = results
      .map((r) => r.candidateRef)
      .filter((c) => !expectedCandidates.includes(c));
    return {
      complete: declaration && !missing.length && !unexpected.length && !incomplete.length,
      missingResults: missing,
      unexpected,
      incomplete,
    };
  },
);
