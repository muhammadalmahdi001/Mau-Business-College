import { defineService, ensure } from "../../core/service";

export interface RplInterview {
  learnerId: string;
  assessorId: string;
  startedAt: string;
  endedAt: string;
  recordingConsent: boolean;
  recordingSha256?: string;
  questions: Array<{ criterionId: string; asked: boolean; satisfactory?: boolean }>;
  interpreterNeeded?: boolean;
  interpreterId?: string;
}
export interface RplInterviewOutput {
  valid: boolean;
  problems: string[];
  durationMin: number;
  criteriaSatisfied: string[];
  criteriaOpen: string[];
  recommendation: "sufficient_to_support_credit" | "further_evidence_needed";
}

/** Records an RPL assessor interview: assessor independent of the learner, consent for any recording, duration plausible, and which criteria the answers supported. */
export default defineService<
  {
    interview: RplInterview;
    criterionIds: string[];
    minDurationMin: number;
    priorTrainerIds?: string[];
  },
  RplInterviewOutput
>(
  {
    code: "POE-RPL-009",
    name: "Support assessor interviews",
    roles: ["rpl_assessor", "internal_assessor"],
  },
  ({ interview: v, criterionIds, minDurationMin, priorTrainerIds = [] }, ctx) => {
    ensure(
      ctx.actor.id === v.assessorId,
      "the interview is recorded by the assessor who conducted it",
    );
    const problems: string[] = [];
    if (v.assessorId === v.learnerId) problems.push("assessor and learner are the same person");
    if (priorTrainerIds.includes(v.assessorId))
      problems.push("the assessor previously trained this learner");
    const durationMin = Math.round((Date.parse(v.endedAt) - Date.parse(v.startedAt)) / 60000);
    if (durationMin < minDurationMin)
      problems.push(
        `interview lasted ${Math.max(0, durationMin)} min; at least ${minDurationMin} expected`,
      );
    if (v.recordingSha256 && !v.recordingConsent)
      problems.push("a recording exists without recorded consent");
    if (v.interpreterNeeded && !v.interpreterId)
      problems.push("an interpreter was needed but is not identified");
    const asked = v.questions.filter((q) => q.asked);
    const criteriaSatisfied = criterionIds.filter(
      (c) =>
        asked.some((q) => q.criterionId === c) &&
        asked.filter((q) => q.criterionId === c).every((q) => q.satisfactory === true),
    );
    const criteriaOpen = criterionIds.filter((c) => !criteriaSatisfied.includes(c));
    return {
      valid: problems.length === 0,
      problems,
      durationMin: Math.max(0, durationMin),
      criteriaSatisfied,
      criteriaOpen,
      recommendation:
        problems.length === 0 && criteriaOpen.length === 0
          ? "sufficient_to_support_credit"
          : "further_evidence_needed",
    };
  },
);
