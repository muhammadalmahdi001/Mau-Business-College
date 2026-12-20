import { defineService, ensure, forbidden } from "../../core/service";
const METHODS = [
  "original_sighted",
  "learner_interview",
  "witness_confirmation",
  "hash_match",
  "supervisor_confirmation",
  "work_demonstrated_again",
];
export default defineService<
  {
    evidenceId: string;
    uploaderId: string;
    methods: string[];
    outcome: "verified" | "not_verified" | "inconclusive";
    notes: string;
  },
  {
    record: {
      evidenceId: string;
      methods: string[];
      outcome: string;
      verifiedBy: string;
      at: string;
      strength: "strong" | "moderate" | "weak";
    };
  }
>(
  {
    code: "POE-QUAL-007",
    name: "Support manual authenticity verification",
    roles: ["internal_assessor", "rpl_assessor", "internal_verifier"],
  },
  ({ evidenceId, uploaderId, methods, outcome, notes }, ctx) => {
    if (ctx.actor.id === uploaderId) throw forbidden("uploader cannot verify their own evidence");
    ensure(
      methods.length > 0 && methods.every((m) => METHODS.includes(m)),
      "unknown or missing verification method",
    );
    ensure(notes.trim().length >= 20, "notes of at least 20 characters required");
    const strong = methods.filter((m) =>
      [
        "learner_interview",
        "witness_confirmation",
        "work_demonstrated_again",
        "original_sighted",
      ].includes(m),
    ).length;
    return {
      record: {
        evidenceId,
        methods,
        outcome,
        verifiedBy: ctx.actor.id,
        at: ctx.now().toISOString(),
        strength: strong >= 2 ? "strong" : strong === 1 ? "moderate" : "weak",
      },
    };
  },
);
