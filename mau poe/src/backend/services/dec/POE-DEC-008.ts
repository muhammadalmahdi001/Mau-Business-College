import { defineService } from "../../core/service";
import { tokens, jaccard } from "../../core/text";

export interface RationaleEntry {
  decisionId: string;
  outcome: string;
  rationale: string;
  citedEvidenceIds: string[];
}
export interface RationaleOutput {
  problems: Array<{ decisionId: string; problem: string }>;
  nearDuplicates: Array<[string, string]>;
  acceptable: boolean;
}

/** Checks decision rationales are specific: long enough, tied to cited evidence, and not copy-pasted between decisions. */
export default defineService<
  { entries: RationaleEntry[]; minWords?: number; similarityLimit?: number },
  RationaleOutput
>(
  {
    code: "POE-DEC-008",
    name: "Record decision rationale",
    roles: ["internal_assessor", "rpl_assessor", "external_assessor", "internal_verifier"],
  },
  ({ entries, minWords = 12, similarityLimit = 0.85 }) => {
    const problems: RationaleOutput["problems"] = [];
    const toks = new Map<string, string[]>();
    for (const e of entries) {
      const t = tokens(e.rationale);
      toks.set(e.decisionId, t);
      if (t.length < minWords)
        problems.push({
          decisionId: e.decisionId,
          problem: `rationale has ${t.length} words; at least ${minWords} expected`,
        });
      if (e.citedEvidenceIds.length === 0)
        problems.push({ decisionId: e.decisionId, problem: "cites no evidence" });
      else if (
        !e.citedEvidenceIds.some((id) => e.rationale.toLowerCase().includes(id.toLowerCase()))
      )
        problems.push({
          decisionId: e.decisionId,
          problem: "rationale does not mention any cited evidence item",
        });
    }
    const nearDuplicates: Array<[string, string]> = [];
    for (let i = 0; i < entries.length; i++)
      for (let j = i + 1; j < entries.length; j++) {
        if (
          entries[i].outcome === entries[j].outcome &&
          jaccard(toks.get(entries[i].decisionId)!, toks.get(entries[j].decisionId)!) >=
            similarityLimit
        )
          nearDuplicates.push([entries[i].decisionId, entries[j].decisionId]);
      }
    return {
      problems,
      nearDuplicates,
      acceptable: problems.length === 0 && nearDuplicates.length === 0,
    };
  },
);
