import { defineService, ensure } from "../../core/service";
export default defineService<
  {
    kind: "verification" | "moderation";
    subjectId: string;
    outcome: string;
    basis: string;
    participants?: string[];
  },
  {
    entry: {
      at: string;
      by: string;
      kind: string;
      subjectId: string;
      outcome: string;
      basis: string;
      participants: string[];
      immutable: true;
    };
  }
>(
  {
    code: "POE-AUD-009",
    name: "Record verification and moderation decisions",
    roles: ["internal_verifier", "external_verifier", "qa_officer"],
  },
  (i, ctx) => {
    ensure(i.basis.trim().length >= 20, "record the basis of the decision (20+ characters)");
    if (i.kind === "moderation")
      ensure(
        (i.participants ?? []).length >= 2,
        "a moderation decision needs at least two participants",
      );
    return {
      entry: {
        at: ctx.now().toISOString(),
        by: ctx.actor.id,
        kind: i.kind,
        subjectId: i.subjectId,
        outcome: i.outcome,
        basis: i.basis.trim(),
        participants: i.participants ?? [ctx.actor.id],
        immutable: true as const,
      },
    };
  },
);
