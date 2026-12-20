import { defineService, ensure, forbidden } from "../../core/service";
export default defineService<
  {
    declaration: {
      type: "impartiality" | "authenticity_reviewed" | "conflict_of_interest";
      statement: string;
      learnerId: string;
      hasConflict?: boolean;
      conflictDetails?: string;
    };
    assessorId: string;
  },
  {
    record: {
      assessorId: string;
      type: string;
      learnerId: string;
      at: string;
      hasConflict: boolean;
      reassignRequired: boolean;
    };
  }
>(
  {
    code: "POE-ASSR-018",
    name: "Support assessor declarations",
    roles: ["internal_assessor", "rpl_assessor", "external_assessor"],
    covers: ["POE-ASSR-026"],
  },
  ({ declaration: d, assessorId }, ctx) => {
    if (ctx.actor.id !== assessorId)
      throw forbidden("declarations must be made by the assessor personally");
    ensure(d.statement.trim().length >= 20, "declaration statement too short");
    if (d.hasConflict)
      ensure((d.conflictDetails ?? "").trim().length >= 10, "conflict details required");
    return {
      record: {
        assessorId,
        type: d.type,
        learnerId: d.learnerId,
        at: ctx.now().toISOString(),
        hasConflict: !!d.hasConflict,
        reassignRequired: !!d.hasConflict,
      },
    };
  },
);
