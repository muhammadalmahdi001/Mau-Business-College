import { defineService, ensure, forbidden } from "../../core/service";
export default defineService<
  {
    evidenceId: string;
    automatedFlag: string;
    override: "dismiss" | "uphold";
    reason: string;
    flagRaisedBy?: string;
  },
  {
    override: {
      evidenceId: string;
      automatedFlag: string;
      decision: string;
      reason: string;
      by: string;
      at: string;
    };
  }
>(
  {
    code: "POE-QUAL-026",
    name: "Support authorised manual overrides with reasons",
    roles: ["internal_assessor", "internal_verifier", "qa_officer"],
  },
  (i, ctx) => {
    ensure(i.reason.trim().length >= 20, "override requires a reason of at least 20 characters");
    if (i.flagRaisedBy && i.flagRaisedBy === ctx.actor.id)
      throw forbidden("a flag cannot be overridden by the person who raised it");
    return {
      override: {
        evidenceId: i.evidenceId,
        automatedFlag: i.automatedFlag,
        decision: i.override,
        reason: i.reason,
        by: ctx.actor.id,
        at: ctx.now().toISOString(),
      },
    };
  },
);
