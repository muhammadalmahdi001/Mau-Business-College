import { defineService } from "../../core/service";
import { words } from "../../core/validate";
export default defineService<
  {
    template: {
      prompts: Array<{ key: string; label: string; required: boolean; minWords: number }>;
    };
    answers: Record<string, string | undefined>;
  },
  {
    complete: boolean;
    missing: string[];
    tooShort: Array<{ key: string; words: number; need: number }>;
    progressPct: number;
  }
>(
  {
    code: "POE-REF-011",
    name: "Support configurable reflection templates",
    roles: ["student", "trainer"],
    covers: ["POE-REF-001", "POE-REF-002", "POE-REF-003"],
  },
  ({ template, answers }) => {
    const req = template.prompts.filter((p) => p.required);
    const missing = req.filter((p) => !(answers[p.key] ?? "").trim()).map((p) => p.key);
    const short = template.prompts
      .filter((p) => (answers[p.key] ?? "").trim() && words(answers[p.key]) < p.minWords)
      .map((p) => ({ key: p.key, words: words(answers[p.key]), need: p.minWords }));
    const done = template.prompts.filter((p) => words(answers[p.key]) >= p.minWords).length;
    return {
      complete: !missing.length && !short.length,
      missing,
      tooShort: short,
      progressPct: template.prompts.length
        ? Math.round((done / template.prompts.length) * 100)
        : 100,
    };
  },
);
