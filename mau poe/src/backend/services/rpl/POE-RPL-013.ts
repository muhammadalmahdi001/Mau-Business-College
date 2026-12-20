import { defineService, ensure, forbidden } from "../../core/service";
export default defineService<
  {
    rpl: {
      learnerId: string;
      assessorId: string;
      recommendedUnits: string[];
      externalPendingUnits: string[];
    };
    decision: { grantedUnits: string[]; refusedUnits: string[]; rationale: string };
  },
  {
    record: {
      grantedUnits: string[];
      refusedUnits: string[];
      decidedBy: string;
      at: string;
      rationale: string;
    };
  }
>(
  {
    code: "POE-RPL-013",
    name: "Record authorised RPL decisions",
    roles: ["programme_coordinator", "internal_verifier", "qa_officer"],
    covers: ["POE-RPL-012"],
  },
  ({ rpl, decision }, ctx) => {
    if ([rpl.learnerId, rpl.assessorId].includes(ctx.actor.id))
      throw forbidden(
        "RPL decision must be authorised by someone other than the assessor and candidate",
      );
    ensure(decision.rationale.trim().length >= 30, "rationale of at least 30 characters required");
    const all = [...decision.grantedUnits, ...decision.refusedUnits];
    ensure(new Set(all).size === all.length, "a unit cannot be both granted and refused");
    ensure(
      all.every((u) => rpl.recommendedUnits.includes(u)),
      "decision covers units that were not recommended/assessed",
    );
    const blocked = decision.grantedUnits.filter((u) => rpl.externalPendingUnits.includes(u));
    ensure(
      !blocked.length,
      `cannot grant while external assessment is pending: ${blocked.join(", ")}`,
    );
    return { record: { ...decision, decidedBy: ctx.actor.id, at: ctx.now().toISOString() } };
  },
);
