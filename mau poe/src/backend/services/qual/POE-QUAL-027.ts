import { defineService } from "../../core/service";
import type { Evidence } from "../../core/types";
export default defineService<
  {
    rules: {
      bodyId: string;
      allowedKinds: string[];
      maxAgeDays: number;
      requireIndividualOrStatement: boolean;
      allowSimulated: boolean;
    };
    evidence: Evidence[];
    asOf: string;
  },
  Array<{ evidenceId: string; acceptable: boolean; reasons: string[] }>
>(
  {
    code: "POE-QUAL-027",
    name: "Support evidence acceptance criteria by assessment body",
    roles: ["internal_assessor", "internal_verifier", "qa_officer", "rpl_assessor"],
  },
  ({ rules: r, evidence, asOf }) =>
    evidence.map((e) => {
      const reasons: string[] = [];
      if (!r.allowedKinds.includes(e.kind))
        reasons.push(`kind ${e.kind} not accepted by ${r.bodyId}`);
      const age = Math.floor((Date.parse(asOf) - Date.parse(e.collectedAt)) / 86400000);
      if (age > r.maxAgeDays) reasons.push(`older than ${r.maxAgeDays} days`);
      if (
        r.requireIndividualOrStatement &&
        e.individual === false &&
        (e.contributionStatement ?? "").trim().length < 50
      )
        reasons.push("team evidence lacks contribution statement");
      if (!r.allowSimulated && (e.simulated || e.source === "vbl"))
        reasons.push("simulated evidence not accepted for this body");
      return { evidenceId: e.id, acceptable: !reasons.length, reasons };
    }),
);
