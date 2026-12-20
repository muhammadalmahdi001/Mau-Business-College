import { defineService, ensure, forbidden } from "../../core/service";
export default defineService<
  {
    portfolio: { id: string; assessorId: string; learnerId: string };
    outcome: "approve" | "return";
    findingsOpen: number;
    criticalFindingsOpen: number;
    reason?: string;
  },
  { decision: { portfolioId: string; outcome: string; by: string; at: string; reason?: string } }
>(
  {
    code: "POE-VER-015",
    name: "Support verifier approval or return decisions",
    roles: ["internal_verifier"],
  },
  ({ portfolio: p, outcome, findingsOpen, criticalFindingsOpen, reason }, ctx) => {
    if (ctx.actor.id === p.assessorId || ctx.actor.id === p.learnerId)
      throw forbidden("verifier must be independent of the assessor and learner");
    if (outcome === "approve") {
      ensure(criticalFindingsOpen === 0, "cannot approve with critical findings open");
      ensure(
        findingsOpen === 0 || (reason ?? "").trim().length >= 20,
        "approving with open findings requires a documented reason",
      );
    } else
      ensure(
        (reason ?? "").trim().length >= 20,
        "returning requires a documented reason (20+ characters)",
      );
    return {
      decision: {
        portfolioId: p.id,
        outcome,
        by: ctx.actor.id,
        at: ctx.now().toISOString(),
        reason,
      },
    };
  },
);
