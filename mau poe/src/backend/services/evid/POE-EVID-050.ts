import { defineService } from "../../core/service";
import { canonicalJson, sha256Hex } from "../../core/hash";
import type { Evidence } from "../../core/types";
export default defineService<
  {
    evidence: Evidence[];
    mappings: Array<{ evidenceId: string; criterionId: string }>;
    redact?: string[];
  },
  { metadataJson: string; metadataSha256: string; count: number }
>(
  {
    code: "POE-EVID-050",
    name: "Support evidence export with its metadata",
    roles: [
      "student",
      "trainer",
      "internal_assessor",
      "internal_verifier",
      "qa_officer",
      "registrar",
    ],
  },
  ({ evidence, mappings, redact = [] }, ctx) => {
    const items = evidence
      .map((e) => {
        const o: Record<string, unknown> = {
          ...e,
          criterionIds: mappings
            .filter((m) => m.evidenceId === e.id)
            .map((m) => m.criterionId)
            .sort(),
        };
        for (const k of redact) delete o[k];
        return o;
      })
      .sort((a, b) => String(a.id).localeCompare(String(b.id)));
    const metadataJson = canonicalJson({
      schema: "poe.evidence-export.v1",
      exportedAt: ctx.now().toISOString(),
      exportedBy: ctx.actor.id,
      items,
    });
    return { metadataJson, metadataSha256: sha256Hex(metadataJson), count: items.length };
  },
);
