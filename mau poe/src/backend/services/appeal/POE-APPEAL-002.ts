import { defineService } from "../../core/service";
import { words } from "../../core/validate";
const GROUNDS = [
  "procedural_irregularity",
  "evidence_overlooked",
  "inconsistent_application",
  "bias_or_conflict",
  "adjustment_not_applied",
  "assessment_conditions",
  "new_evidence_not_previously_available",
];
export default defineService<
  { grounds: Array<{ code: string; statement: string }>; decisionId: string; learnerId: string },
  { valid: boolean; problems: string[]; acceptedGrounds: string[] }
>(
  {
    code: "POE-APPEAL-002",
    name: "Capture appeal grounds",
    roles: ["student"],
    covers: ["POE-APPEAL-001"],
  },
  ({ grounds }, ctx) => {
    const p: string[] = [];
    if (!grounds.length) p.push("state at least one ground");
    const seen = new Set<string>();
    for (const g of grounds) {
      if (!GROUNDS.includes(g.code)) p.push(`unknown ground '${g.code}'`);
      if (seen.has(g.code)) p.push(`duplicate ground ${g.code}`);
      seen.add(g.code);
      if (words(g.statement) < 15) p.push(`${g.code}: explain in at least 15 words`);
    }
    void ctx;
    return {
      valid: !p.length,
      problems: p,
      acceptedGrounds: grounds
        .filter((g) => GROUNDS.includes(g.code) && words(g.statement) >= 15)
        .map((g) => g.code),
    };
  },
);
