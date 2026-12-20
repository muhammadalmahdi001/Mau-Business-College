import { defineService } from "../../core/service";
export default defineService<
  {
    questions: Array<{
      id: string;
      criterionId: string;
      text: string;
      type: "open" | "scenario" | "closed";
      modelAnswerPoints: string[];
      difficulty?: "basic" | "intermediate" | "advanced";
    }>;
    minQuestionsPerCriterion?: number;
    criterionIds: string[];
  },
  {
    problems: Array<{ id: string; issue: string }>;
    coverage: Record<string, number>;
    uncoveredCriteria: string[];
    openQuestionPct: number;
  }
>(
  {
    code: "POE-ASMT-029",
    name: "Support oral-question records",
    roles: ["trainer", "internal_assessor", "rpl_assessor", "qa_officer"],
  },
  ({ questions, minQuestionsPerCriterion = 1, criterionIds }) => {
    const problems: Array<{ id: string; issue: string }> = [];
    const cov: Record<string, number> = {};
    for (const q of questions) {
      cov[q.criterionId] = (cov[q.criterionId] ?? 0) + 1;
      if (!q.text.trim().endsWith("?") && q.type !== "scenario")
        problems.push({ id: q.id, issue: "question should end with a question mark" });
      if (/\b(true or false|yes or no|do you understand)\b/i.test(q.text))
        problems.push({ id: q.id, issue: "closed/leading wording does not test understanding" });
      if (q.modelAnswerPoints.length < 2)
        problems.push({ id: q.id, issue: "model answer needs at least 2 points" });
      if (!criterionIds.includes(q.criterionId))
        problems.push({ id: q.id, issue: "criterion not in unit" });
    }
    const unc = criterionIds.filter((c) => (cov[c] ?? 0) < minQuestionsPerCriterion);
    return {
      problems,
      coverage: cov,
      uncoveredCriteria: unc,
      openQuestionPct: questions.length
        ? Math.round(
            (questions.filter((q) => q.type !== "closed").length / questions.length) * 1000,
          ) / 10
        : 0,
    };
  },
);
