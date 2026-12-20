import { defineService } from "../../core/service";

export interface VblTaskResult {
  activityId: string;
  taskId: string;
  autoScore: number;
  autoPass: boolean;
}
export interface TaskPolicy {
  taskId: string;
  requiresDemonstratedCompetence: boolean;
  assessorReviewed?: boolean;
  reviewedBy?: string;
}
export interface VblReviewGateOutput {
  decisions: Array<{
    activityId: string;
    status:
      | "auto_accepted_as_supporting"
      | "pending_assessor_review"
      | "assessor_reviewed"
      | "auto_failed";
    mayCountAsCompetence: boolean;
    reason: string;
  }>;
}

/** Where a task needs demonstrated competence, an automatic VBL pass is never enough: it waits for a named assessor's review before it can count. */
export default defineService<
  { results: VblTaskResult[]; policies: TaskPolicy[]; learnerId: string },
  VblReviewGateOutput
>(
  {
    code: "POE-VBL-016",
    name: "Require assessor review when a task requires demonstrated competence",
    roles: ["internal_assessor", "trainer", "system_admin", "qa_officer"],
  },
  ({ results, policies, learnerId }) => ({
    decisions: results.map((r) => {
      const p = policies.find((x) => x.taskId === r.taskId);
      if (!p)
        return {
          activityId: r.activityId,
          status: "pending_assessor_review" as const,
          mayCountAsCompetence: false,
          reason: "no policy for this task; treated as needing review",
        };
      if (!r.autoPass)
        return {
          activityId: r.activityId,
          status: "auto_failed" as const,
          mayCountAsCompetence: false,
          reason: "automatic result did not reach the pass mark",
        };
      if (!p.requiresDemonstratedCompetence)
        return {
          activityId: r.activityId,
          status: "auto_accepted_as_supporting" as const,
          mayCountAsCompetence: false,
          reason: "supporting evidence only; competence is still the assessor's decision",
        };
      if (p.assessorReviewed && p.reviewedBy && p.reviewedBy !== learnerId)
        return {
          activityId: r.activityId,
          status: "assessor_reviewed" as const,
          mayCountAsCompetence: true,
          reason: `reviewed by ${p.reviewedBy}`,
        };
      return {
        activityId: r.activityId,
        status: "pending_assessor_review" as const,
        mayCountAsCompetence: false,
        reason: "the task requires demonstrated competence; an assessor must review",
      };
    }),
  }),
);
