import { defineService } from "../../core/service";
import { Problems } from "../../core/validate";
/** A NITA profile is a separate, human-supplied configuration; nothing about NITA (forms, grading, approvals) is assumed or shared with CDACC. */
export default defineService<
  {
    profile: {
      bodyId: string;
      displayName: string;
      sources: Array<{ ref: string; edition: string }>;
      outcomeVocabularyId: string;
      verified: boolean;
      approvals: { testingCentreApprovalRef?: string };
      publicClaims: string[];
    };
    otherBodies: Array<{ bodyId: string; outcomeVocabularyId: string }>;
  },
  { valid: boolean; problems: string[]; mayDisplayApprovalClaim: boolean }
>(
  {
    code: "POE-NITA-001",
    name: "Configure a separate NITA assessment-body profile",
    roles: ["qa_officer", "institution_admin", "programme_coordinator"],
  },
  ({ profile: p, otherBodies }) => {
    const x = new Problems();
    x.check(
      !otherBodies.some((o) => o.bodyId === p.bodyId),
      "profile id already used by another body",
    );
    x.check(
      !otherBodies.some((o) => o.outcomeVocabularyId === p.outcomeVocabularyId),
      "outcome vocabulary must not be shared with another body",
    );
    x.check(
      p.sources.length > 0 && p.sources.every((s) => s.ref.trim() && s.edition.trim()),
      "every source needs a reference and an edition",
    );
    x.check(p.displayName.trim().length >= 3, "display name required");
    const claims = p.publicClaims.filter((c) =>
      /approved|accredited|registered|certified/i.test(c),
    );
    x.check(
      !claims.length || !!p.approvals.testingCentreApprovalRef,
      "approval-type public claims need a recorded approval reference",
    );
    return {
      valid: x.ok,
      problems: x.list,
      mayDisplayApprovalClaim: !!p.approvals.testingCentreApprovalRef && p.verified,
    };
  },
);
