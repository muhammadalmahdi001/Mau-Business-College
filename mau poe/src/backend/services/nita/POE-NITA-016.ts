import { defineService } from "../../core/service";
import { Problems, words } from "../../core/validate";
export default defineService<
  {
    task: {
      title: string;
      steps: Array<{ n: number; text: string }>;
      timeLimitMin: number;
      materials: string[];
      tools: string[];
      safetyNotes: string[];
      marksOrCriteria: string[];
    };
  },
  { valid: boolean; problems: string[] }
>(
  {
    code: "POE-NITA-016",
    name: "Support practical task instructions",
    roles: ["internal_assessor", "trainer", "qa_officer"],
  },
  ({ task: t }) => {
    const p = new Problems();
    p.check(t.title.trim().length >= 5, "title required");
    p.check(t.steps.length >= 2, "at least 2 steps");
    t.steps.forEach((s, i) => {
      p.check(s.n === i + 1, `step numbering broken at ${i + 1}`);
      p.check(words(s.text) >= 3, `step ${i + 1}: too short`);
    });
    p.check(t.timeLimitMin >= 10 && t.timeLimitMin <= 600, "time limit 10-600 minutes");
    p.check(t.materials.length > 0 && t.tools.length > 0, "list materials and tools");
    p.check(t.safetyNotes.length > 0, "safety notes required");
    p.check(t.marksOrCriteria.length > 0, "state what is assessed");
    return { valid: p.ok, problems: p.list };
  },
);
