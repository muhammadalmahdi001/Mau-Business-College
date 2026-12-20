import { defineService } from "../../core/service";
export default defineService<
  {
    checklist: Array<{ id: string; label: string; mandatory: boolean; weight: number }>;
    answers: Record<string, boolean | undefined>;
    passMarkPct: number;
  },
  { scorePct: number; passed: boolean; failedMandatory: string[]; unanswered: string[] }
>(
  {
    code: "POE-QUAL-006",
    name: "Provide configurable evidence-quality checklists",
    roles: ["internal_assessor", "internal_verifier", "rpl_assessor", "qa_officer"],
  },
  ({ checklist, answers, passMarkPct }) => {
    const un = checklist.filter((c) => answers[c.id] === undefined).map((c) => c.id);
    const total = checklist.reduce((a, c) => a + c.weight, 0);
    const got = checklist.filter((c) => answers[c.id] === true).reduce((a, c) => a + c.weight, 0);
    const fm = checklist.filter((c) => c.mandatory && answers[c.id] === false).map((c) => c.id);
    const pct = total ? Math.round((got / total) * 1000) / 10 : 0;
    return {
      scorePct: pct,
      passed: !un.length && !fm.length && pct >= passMarkPct,
      failedMandatory: fm,
      unanswered: un,
    };
  },
);
