// A6 (CNT035) — QA decisions on a lesson edit that is waiting in `pending_review`.
//
// Bugs this fixes in the old approve/reject handlers:
//  * both acted on ANY lesson, so rejecting an already-approved lesson rolled it back to an older snapshot;
//  * rejecting a lesson that had never been approved found no snapshot and then marked the unreviewed edit "approved",
//    publishing exactly what QA had just rejected (the QA screen even promises "rejecting will hide it").

export type ApprovalState = { approvalStatus: string; isPublished: boolean };

export type DecisionPlan =
  | { kind: "refuse"; status: 409; message: string }
  | { kind: "approve" }
  | { kind: "revert" } // put the last approved snapshot back
  | { kind: "withdraw" }; // nothing approved exists: take the lesson off students' screens (back to draft)

const NOT_PENDING = "This lesson is not waiting for review.";

export function planApproval(lesson: ApprovalState): DecisionPlan {
  return lesson.approvalStatus === "pending_review"
    ? { kind: "approve" }
    : { kind: "refuse", status: 409, message: NOT_PENDING };
}

export function planRejection(lesson: ApprovalState, hasApprovedSnapshot: boolean): DecisionPlan {
  if (lesson.approvalStatus !== "pending_review")
    return { kind: "refuse", status: 409, message: NOT_PENDING };
  return hasApprovedSnapshot ? { kind: "revert" } : { kind: "withdraw" };
}

/** Text of the in-app notice sent to the lesson's trainer after a decision. */
export function decisionNotice(
  decision: "approved" | "rejected",
  lessonTitle: string,
  courseTitle: string,
  note?: string | null,
) {
  const reason = note?.trim() ? ` Reason: ${note.trim().slice(0, 300)}` : "";
  return decision === "approved"
    ? {
        title: `Lesson approved: ${lessonTitle}`.slice(0, 120),
        body: `Your edit to "${lessonTitle}" in ${courseTitle} was approved and is now live.${reason}`,
      }
    : {
        title: `Lesson edit rejected: ${lessonTitle}`.slice(0, 120),
        body: `Your edit to "${lessonTitle}" in ${courseTitle} was rejected and not shown to students.${reason}`,
      };
}
