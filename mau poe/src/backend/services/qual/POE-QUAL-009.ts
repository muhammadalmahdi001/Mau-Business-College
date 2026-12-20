import { defineService } from "../../core/service";
export interface H {
  evidenceId: string;
  learnerId: string;
  portfolioId: string;
  sha256: string;
}
/** Duplicate detection within an authorised scope only. Cross-learner matches are reported to verifiers WITHOUT revealing the other learner's identity to learners. */
export default defineService<
  { candidate: H; pool: H[]; scope: "portfolio" | "learner" | "institution" },
  {
    duplicates: Array<{ evidenceId: string; sameLearner: boolean; sameFile: boolean }>;
    crossLearnerCount: number;
  }
>(
  {
    code: "POE-QUAL-009",
    name: "Detect duplicate file hashes within authorised scopes",
    roles: "any",
    covers: ["POE-QUAL-010"],
  },
  ({ candidate: c, pool, scope }, ctx) => {
    const inScope = pool.filter(
      (p) =>
        p.evidenceId !== c.evidenceId &&
        (scope === "institution"
          ? true
          : scope === "learner"
            ? p.learnerId === c.learnerId
            : p.portfolioId === c.portfolioId),
    );
    const hits = inScope.filter((p) => p.sha256 === c.sha256);
    const privileged = ctx.actor.roles.some((r) =>
      ["internal_verifier", "qa_officer", "internal_assessor"].includes(r),
    );
    return {
      duplicates: hits
        .filter((h) => h.learnerId === c.learnerId || privileged)
        .map((h) => ({
          evidenceId: h.evidenceId,
          sameLearner: h.learnerId === c.learnerId,
          sameFile: true,
        })),
      crossLearnerCount: hits.filter((h) => h.learnerId !== c.learnerId).length,
    };
  },
);
