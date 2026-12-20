import { defineService, ensure } from "../../core/service";

export interface OralQuestionRecord {
  questionId: string;
  criterionId: string;
  asked: boolean;
  probesUsed: number;
  pointsHit: string[];
  modelPoints: string[];
  languageUsed?: string;
}
export interface OralSessionInput {
  sessionId: string;
  assessorId: string;
  learnerId: string;
  questions: OralQuestionRecord[];
  maxProbesPerQuestion: number;
  interpreterUsed?: boolean;
  interpreterId?: string;
  minPointsPct: number;
}
export interface OralSessionOutput {
  perQuestion: Array<{
    questionId: string;
    criterionId: string;
    pointsPct: number;
    satisfied: boolean;
  }>;
  criteriaSatisfied: string[];
  criteriaNotSatisfied: string[];
  problems: string[];
  recommendation: "consistent_with_competent" | "further_questioning_needed";
}

/** Scores an oral questioning session against model-answer points; recommends only and flags unrecorded probes or interpreter use. */
export default defineService<OralSessionInput, OralSessionOutput>(
  {
    code: "POE-ASMT-010",
    name: "Support questioning and oral assessment",
    roles: ["internal_assessor", "rpl_assessor", "external_assessor"],
  },
  (
    {
      assessorId,
      learnerId,
      questions,
      maxProbesPerQuestion,
      interpreterUsed,
      interpreterId,
      minPointsPct,
    },
    ctx,
  ) => {
    ensure(
      ctx.actor.id === assessorId,
      "the session must be recorded by the assessor who conducted it",
    );
    ensure(assessorId !== learnerId, "assessor and learner cannot be the same person");
    const problems: string[] = [];
    const perQuestion: OralSessionOutput["perQuestion"] = [];
    if (interpreterUsed && !interpreterId)
      problems.push("an interpreter was used but is not identified");
    for (const q of questions) {
      if (!q.asked) {
        problems.push(`${q.questionId}: planned question was not asked`);
        continue;
      }
      if (q.probesUsed > maxProbesPerQuestion)
        problems.push(
          `${q.questionId}: ${q.probesUsed} probes used; limit is ${maxProbesPerQuestion}`,
        );
      const stray = q.pointsHit.filter((p) => !q.modelPoints.includes(p));
      if (stray.length)
        problems.push(`${q.questionId}: points not in the model answer: ${stray.join(", ")}`);
      const hit = new Set(q.pointsHit.filter((p) => q.modelPoints.includes(p))).size;
      const pointsPct = q.modelPoints.length
        ? Math.round((hit / q.modelPoints.length) * 1000) / 10
        : 0;
      perQuestion.push({
        questionId: q.questionId,
        criterionId: q.criterionId,
        pointsPct,
        satisfied: pointsPct >= minPointsPct,
      });
    }
    const crit = [...new Set(questions.map((q) => q.criterionId))];
    const criteriaSatisfied = crit.filter(
      (c) =>
        perQuestion.filter((p) => p.criterionId === c).length > 0 &&
        perQuestion.filter((p) => p.criterionId === c).every((p) => p.satisfied),
    );
    const criteriaNotSatisfied = crit.filter((c) => !criteriaSatisfied.includes(c));
    return {
      perQuestion,
      criteriaSatisfied,
      criteriaNotSatisfied,
      problems,
      recommendation:
        criteriaNotSatisfied.length === 0 && problems.length === 0
          ? "consistent_with_competent"
          : "further_questioning_needed",
    };
  },
);
