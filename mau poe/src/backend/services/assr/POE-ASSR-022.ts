import { defineService, ensure } from "../../core/service";
export interface Vocab {
  bodyId: string;
  version: string;
  outcomes: Array<{ value: string; label: string; competent: boolean }>;
  verified: boolean;
}
export default defineService<
  { vocab: Vocab; outcome: string; bodyId: string },
  { label: string; competent: boolean; vocabVersion: string; vocabVerified: boolean }
>(
  {
    code: "POE-ASSR-022",
    name: "Support approved body-specific outcome vocabularies",
    roles: "any",
    covers: ["POE-DEC-001", "POE-DEC-003", "POE-CDACC-012"],
  },
  ({ vocab, outcome, bodyId }) => {
    ensure(vocab.bodyId === bodyId, "vocabulary belongs to a different assessment body");
    const o = vocab.outcomes.find((x) => x.value === outcome);
    ensure(!!o, `outcome '${outcome}' is not in the ${vocab.bodyId} vocabulary`);
    return {
      label: o.label,
      competent: o.competent,
      vocabVersion: vocab.version,
      vocabVerified: vocab.verified,
    };
  },
);
