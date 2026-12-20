import { defineService } from "../../core/service";
import { Problems } from "../../core/validate";
export default defineService<
  {
    profile: {
      bodyId: string;
      displayName: string;
      sources: Array<{ ref: string; edition: string }>;
      outcomeVocabularyId: string;
      verifiedBy?: string;
      publicClaims: string[];
      integrationDeclared?: boolean;
      approvedIntegrationId?: string;
    };
  },
  { valid: boolean; problems: string[]; status: "unverified" | "verified" }
>(
  {
    code: "POE-CDACC-001",
    name: "Configure a TVET CDACC assessment-body profile",
    roles: ["qa_officer", "institution_admin", "programme_coordinator"],
  },
  ({ profile: p }) => {
    const x = new Problems();
    x.check(
      p.sources.length > 0 && p.sources.every((s) => s.ref.trim() && s.edition.trim()),
      "every source needs a reference and an edition",
    );
    x.check(p.displayName.trim().length >= 3, "display name required");
    x.check(
      !p.integrationDeclared || !!p.approvedIntegrationId,
      "cannot declare an integration without a verified, authorised interface id",
    );
    x.check(
      !p.publicClaims.some((c) => /integrat|connected|sync/i.test(c)) || !!p.approvedIntegrationId,
      "public wording claims integration that is not approved",
    );
    return {
      valid: x.ok,
      problems: x.list,
      status: p.verifiedBy ? ("verified" as const) : ("unverified" as const),
    };
  },
);
