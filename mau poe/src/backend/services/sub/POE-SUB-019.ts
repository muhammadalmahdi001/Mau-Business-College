import { defineService, ensure, forbidden } from "../../core/service";
export default defineService<
  {
    exception: {
      learnerId: string;
      kind:
        | "late_submission"
        | "missing_evidence_type"
        | "format_not_accepted"
        | "technical_failure";
      reason: string;
      supportingRefs: string[];
      requestedUntil?: string;
    };
    decisionMaker?: { id: string };
    priorExceptions: number;
    maxExceptions?: number;
  },
  {
    record: {
      learnerId: string;
      kind: string;
      granted: boolean;
      decidedBy: string;
      at: string;
      conditions: string[];
    };
  }
>(
  {
    code: "POE-SUB-019",
    name: "Support documented submission exceptions",
    roles: ["programme_coordinator", "registrar", "centre_manager"],
  },
  ({ exception: e, priorExceptions, maxExceptions = 2 }, ctx) => {
    if (ctx.actor.id === e.learnerId) throw forbidden("cannot decide own exception");
    ensure(e.reason.trim().length >= 30, "reason of at least 30 characters required");
    const cond: string[] = [];
    let granted = true;
    if (priorExceptions >= maxExceptions) {
      granted = false;
      cond.push("maximum exceptions reached; escalate to the institutional administrator");
    }
    if (["technical_failure", "late_submission"].includes(e.kind) && !e.supportingRefs.length) {
      granted = false;
      cond.push("supporting documentation required");
    }
    if (granted)
      cond.push(
        "standard of evidence is unchanged",
        e.requestedUntil ? `new date: ${e.requestedUntil}` : "date to be set by coordinator",
      );
    return {
      record: {
        learnerId: e.learnerId,
        kind: e.kind,
        granted,
        decidedBy: ctx.actor.id,
        at: ctx.now().toISOString(),
        conditions: cond,
      },
    };
  },
);
