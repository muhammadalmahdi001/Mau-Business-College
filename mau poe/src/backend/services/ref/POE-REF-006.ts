import { defineService } from "../../core/service";
import { words } from "../../core/validate";
export default defineService<
  { challenges: Array<{ challenge: string; cause?: string; action: string; result: string }> },
  { valid: boolean; problems: string[]; completeCount: number }
>(
  {
    code: "POE-REF-006",
    name: "Allow learners to document challenges and corrective actions",
    roles: ["student"],
    covers: ["POE-REF-005", "POE-REF-007"],
  },
  ({ challenges }) => {
    const p: string[] = [];
    let ok = 0;
    challenges.forEach((c, i) => {
      const n = i + 1;
      const before = p.length;
      if (words(c.challenge) < 6) p.push(`${n}: describe the challenge (6+ words)`);
      if (words(c.action) < 6) p.push(`${n}: describe the corrective action (6+ words)`);
      if (words(c.result) < 4) p.push(`${n}: describe the result`);
      if (p.length === before) ok++;
    });
    if (!challenges.length) p.push("add at least one challenge or state none arose");
    return { valid: !p.length, problems: p, completeCount: ok };
  },
);
