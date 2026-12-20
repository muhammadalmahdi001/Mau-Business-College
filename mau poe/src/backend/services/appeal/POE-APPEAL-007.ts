import { defineService } from "../../core/service";
export default defineService<
  {
    candidates: Array<{
      id: string;
      roles: string[];
      assessedLearnerIds: string[];
      decidedPortfolioIds: string[];
      verifiedPortfolioIds: string[];
      sameDepartmentAsAssessor?: boolean;
      declaredConflicts?: string[];
    }>;
    appeal: {
      learnerId: string;
      portfolioId: string;
      originalAssessorId: string;
      originalVerifierId?: string;
    };
  },
  { eligible: string[]; excluded: Array<{ id: string; reason: string }> }
>(
  {
    code: "POE-APPEAL-007",
    name: "Prevent conflicted reviewers from deciding an appeal",
    roles: ["qa_officer", "programme_coordinator", "institution_admin"],
    covers: ["POE-APPEAL-006"],
  },
  ({ candidates, appeal: a }) => {
    const eligible: string[] = [];
    const excluded: Array<{ id: string; reason: string }> = [];
    for (const c of candidates) {
      const why =
        c.id === a.originalAssessorId
          ? "original assessor"
          : c.id === a.originalVerifierId
            ? "original verifier"
            : c.id === a.learnerId
              ? "is the appellant"
              : c.assessedLearnerIds.includes(a.learnerId) ||
                  c.decidedPortfolioIds.includes(a.portfolioId) ||
                  c.verifiedPortfolioIds.includes(a.portfolioId)
                ? "prior involvement with this learner/portfolio"
                : (c.declaredConflicts ?? []).includes(a.learnerId)
                  ? "declared conflict"
                  : c.sameDepartmentAsAssessor
                    ? "same department as original assessor (configurable)"
                    : "";
      why ? excluded.push({ id: c.id, reason: why }) : eligible.push(c.id);
    }
    return { eligible, excluded };
  },
);
