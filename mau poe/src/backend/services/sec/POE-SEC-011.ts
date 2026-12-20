import { defineService } from "../../core/service";

export interface EvidenceOwnership {
  learnerId: string;
  portfolioId: string;
}
export interface OwnershipInput {
  actorId: string;
  actorRole: string;
  requestedIds: string[];
  owners: Record<string, EvidenceOwnership>;
  grants: {
    assignedLearnerIds?: string[];
    sampledPortfolioIds?: string[];
    auditPortfolioIds?: string[];
  };
}
export interface OwnershipOutput {
  allowedIds: string[];
  deniedCount: number;
  allDenied: boolean;
}

/** Filters a list of requested evidence ids to those the actor may reach; denied and non-existent ids are indistinguishable so ids cannot be probed. */
export default defineService<OwnershipInput, OwnershipOutput>(
  {
    code: "POE-SEC-011",
    name: "Validate ownership before viewing or downloading evidence",
    roles: "any",
  },
  ({ actorId, actorRole, requestedIds, owners, grants }) => {
    const allowed = requestedIds.filter((id) => {
      const o = owners[id];
      if (!o) return false;
      switch (actorRole) {
        case "student":
          return o.learnerId === actorId;
        case "trainer":
        case "internal_assessor":
        case "rpl_assessor":
        case "external_assessor":
          return (grants.assignedLearnerIds ?? []).includes(o.learnerId);
        case "internal_verifier":
        case "external_verifier":
          return (grants.sampledPortfolioIds ?? []).includes(o.portfolioId);
        case "auditor":
        case "qa_officer":
          return (grants.auditPortfolioIds ?? []).includes(o.portfolioId);
        default:
          return false;
      }
    });
    const uniq = [...new Set(allowed)];
    return {
      allowedIds: uniq,
      deniedCount: new Set(requestedIds).size - uniq.length,
      allDenied: requestedIds.length > 0 && uniq.length === 0,
    };
  },
);
