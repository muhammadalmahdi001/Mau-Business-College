import { defineService, ensure } from "../../core/service";
export const REASONS = [
  "not_authentic",
  "not_valid",
  "insufficient",
  "not_current",
  "unreadable",
  "wrong_mapping",
  "duplicate",
  "other",
] as const;
export default defineService<
  {
    evidenceId: string;
    reasonCode: (typeof REASONS)[number];
    explanation: string;
    remediation?: string;
  },
  {
    rejection: {
      evidenceId: string;
      reasonCode: string;
      explanation: string;
      remediation?: string;
      by: string;
      at: string;
    };
  }
>(
  {
    code: "POE-QUAL-020",
    name: "Support documented evidence rejection reasons",
    roles: ["internal_assessor", "rpl_assessor", "internal_verifier"],
    covers: ["POE-ASSR-011"],
  },
  (i, ctx) => {
    ensure(REASONS.includes(i.reasonCode), "unknown rejection reason code");
    ensure(i.explanation.trim().length >= 20, "explanation of at least 20 characters is required");
    if (i.reasonCode === "other")
      ensure(i.explanation.trim().length >= 40, "'other' requires a fuller explanation");
    return { rejection: { ...i, by: ctx.actor.id, at: ctx.now().toISOString() } };
  },
);
