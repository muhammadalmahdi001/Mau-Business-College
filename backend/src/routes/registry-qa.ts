// A34 QA007,008,009,012,013,014,020,021,022,027,028,029 — mounted at /api/registry-qa.
import { Router } from "express";
import { z } from "zod/v3";
import { ep, date, OFFICE, OVERSIGHT, TEACH } from "./a33-route-kit.js";
import { unitQualityDashboard } from "../lib/question-bank-quality-service.js";
import {
  moderationPack,
  moderationStatus,
  submitModeration,
} from "../lib/marking-guide-moderation-service.js";
import {
  rubricPack,
  rubricReviewStatus,
  submitRubricReview,
} from "../lib/rubric-review-service.js";
import {
  resourcePack,
  submitResourceReview,
  unreviewedLessons,
} from "../lib/learning-resource-quality-service.js";
import {
  accessibilityBacklog,
  resolveFinding,
  reverify,
  submitAccessibilityReview,
} from "../lib/accessibility-review-workflow-service.js";
import {
  policyReviewCycle,
  policyReviewHistory,
  submitPolicyReview,
} from "../lib/integrity-policy-review-service.js";
import {
  assignReviewer,
  eligibleReviewers,
  myReviewQueue,
  reassignReview,
  reviewsForSubject,
  withdrawReview,
} from "../lib/review-assignment-service.js";
import {
  deadlineOverview,
  overdueReviews,
  setDueDate,
  sweepDeadlines,
} from "../lib/review-deadline-service.js";
import { addComment, resolveThread, threadsFor } from "../lib/review-comment-service.js";
import {
  applyUnitChange,
  cancelUnitChange,
  decideUnitChange,
  requestUnitChange,
  unitChanges,
} from "../lib/curriculum-change-approval-service.js";
import {
  applyAssessmentChange,
  assessmentChanges,
  cancelAssessmentChange,
  decideAssessmentChange,
  requestAssessmentChange,
} from "../lib/assessment-change-approval-service.js";
import {
  applyCourseRevision,
  cancelCourseRevision,
  courseRevisionRequests,
  decideCourseRevision,
  requestCourseRevision,
} from "../lib/course-revision-approval-service.js";
import { setRequirement, waitingForMe } from "../lib/change-approval-core.js";

export const registryQaRouter = Router();
const REVIEWERS = [
  ...TEACH,
  ...OVERSIGHT,
  "EXTERNAL_EXAMINER",
  "EXAMINATION_OFFICER",
  "DEPUTY_PRINCIPAL",
] as const;
const checklist = z.record(z.boolean());
const finding = z.object({
  item: z.string().max(120),
  severity: z.enum(["minor", "major", "blocker"]),
  status: z.enum(["open", "fixed", "accepted"]).nullish(),
  detail: z.string().max(500).nullish(),
});
const change = z.object({
  title: z.string().max(120),
  summary: z.string().max(2000),
  proposal: z.record(z.unknown()),
  steps: z.array(z.string()).max(4).nullish(),
});
const decide = z.object({
  outcome: z.enum(["approved", "rejected"]),
  note: z.string().max(1000).nullish(),
});
// QA007
ep(registryQaRouter, "get", "/units/:id/quality", REVIEWERS, null, ({ id, actor }) =>
  unitQualityDashboard(id, actor),
);
// QA020
ep(
  registryQaRouter,
  "post",
  "/reviews",
  REVIEWERS,
  z.object({
    kind: z.string(),
    subjectType: z.string(),
    subjectId: z.string(),
    reviewerId: z.string(),
    dueAt: date.nullish(),
  }),
  ({ body, actor }) =>
    assignReviewer(
      {
        kind: body.kind,
        subjectType: body.subjectType,
        subjectId: body.subjectId,
        reviewerId: body.reviewerId,
        dueAt: body.dueAt === undefined ? undefined : body.dueAt,
      },
      actor,
    ),
);
ep(
  registryQaRouter,
  "post",
  "/reviews/:id/reassign",
  REVIEWERS,
  z.object({ reviewerId: z.string() }),
  ({ id, body, actor }) => reassignReview(id, body.reviewerId, actor),
  200,
);
ep(
  registryQaRouter,
  "post",
  "/reviews/:id/withdraw",
  REVIEWERS,
  z.object({ reason: z.string().max(300) }),
  ({ id, body, actor }) => withdrawReview(id, body.reason, actor),
  200,
);
ep(registryQaRouter, "get", "/reviews/mine", REVIEWERS, null, ({ actor }) =>
  myReviewQueue(actor.id),
);
ep(registryQaRouter, "get", "/reviews/eligible", REVIEWERS, null, ({ q }) =>
  eligibleReviewers(q("kind") ?? "", q("subjectType") ?? "", q("subjectId") ?? ""),
);
ep(registryQaRouter, "get", "/subjects/:id/reviews", REVIEWERS, null, ({ id, q }) =>
  reviewsForSubject(q("subjectType") ?? "", id),
);
// QA021
ep(
  registryQaRouter,
  "put",
  "/reviews/:id/due",
  REVIEWERS,
  z.object({ dueAt: date, reason: z.string().max(300).nullish() }),
  ({ id, body, actor }) => setDueDate(id, body.dueAt, body.reason ?? "", actor),
  200,
);
ep(registryQaRouter, "get", "/reviews/overdue", REVIEWERS, null, () => overdueReviews());
ep(registryQaRouter, "get", "/reviews/deadlines", REVIEWERS, null, () => deadlineOverview());
ep(
  registryQaRouter,
  "post",
  "/reviews/deadlines/sweep",
  [...OFFICE, "QA_OFFICER"],
  null,
  () => sweepDeadlines(),
  200,
);
// QA022
ep(
  registryQaRouter,
  "post",
  "/comments",
  REVIEWERS,
  z.object({
    subjectType: z.string(),
    subjectId: z.string(),
    reviewId: z.string().nullish(),
    parentId: z.string().nullish(),
    body: z.string().max(4000),
  }),
  ({ body, actor }) =>
    addComment(
      { ...body, reviewId: body.reviewId ?? null, parentId: body.parentId ?? null },
      actor,
    ),
);
ep(registryQaRouter, "get", "/comments", REVIEWERS, null, ({ q, actor }) =>
  threadsFor(q("subjectType") ?? "", q("subjectId") ?? "", actor, q("reviewId")),
);
ep(
  registryQaRouter,
  "post",
  "/comments/:id/resolve",
  REVIEWERS,
  null,
  ({ id, actor }) => resolveThread(id, actor),
  200,
);
// QA008 / QA009
ep(registryQaRouter, "get", "/assignments/:id/guide-moderation", REVIEWERS, null, ({ id }) =>
  moderationPack(id),
);
ep(
  registryQaRouter,
  "get",
  "/assignments/:id/guide-moderation/status",
  REVIEWERS,
  null,
  ({ id, actor }) => moderationStatus(id, actor),
);
ep(
  registryQaRouter,
  "post",
  "/reviews/:id/moderation",
  REVIEWERS,
  z.object({ checklist, note: z.string().max(1000).nullish() }),
  ({ id, body, actor }) =>
    submitModeration(id, { checklist: body.checklist, note: body.note ?? null }, actor),
  200,
);
ep(registryQaRouter, "get", "/assignments/:id/rubric-review", REVIEWERS, null, ({ id }) =>
  rubricPack(id),
);
ep(
  registryQaRouter,
  "get",
  "/assignments/:id/rubric-review/status",
  REVIEWERS,
  null,
  ({ id, actor }) => rubricReviewStatus(id, actor),
);
ep(
  registryQaRouter,
  "post",
  "/reviews/:id/rubric",
  REVIEWERS,
  z.object({ checklist, note: z.string().max(1000).nullish() }),
  ({ id, body, actor }) =>
    submitRubricReview(id, { checklist: body.checklist, note: body.note ?? null }, actor),
  200,
);
// QA012
ep(registryQaRouter, "get", "/resources/:id/quality", REVIEWERS, null, ({ id, q }) =>
  resourcePack(q("subjectType") ?? "", id),
);
ep(
  registryQaRouter,
  "post",
  "/reviews/:id/resource",
  REVIEWERS,
  z.object({ checklist, note: z.string().max(1000).nullish() }),
  ({ id, body, actor }) =>
    submitResourceReview(id, { checklist: body.checklist, note: body.note ?? null }, actor),
  200,
);
ep(registryQaRouter, "get", "/courses/:id/unreviewed-lessons", REVIEWERS, null, ({ id }) =>
  unreviewedLessons(id),
);
// QA013
ep(
  registryQaRouter,
  "post",
  "/reviews/:id/accessibility",
  REVIEWERS,
  z.object({ checklist, findings: z.array(finding).max(50), note: z.string().max(1000).nullish() }),
  ({ id, body, actor }) =>
    submitAccessibilityReview(
      id,
      {
        checklist: body.checklist,
        findings: body.findings.map((f) => ({
          item: f.item,
          severity: f.severity,
          status: f.status ?? "open",
          detail: f.detail ?? undefined,
        })),
        note: body.note ?? null,
      },
      actor,
    ),
  200,
);
ep(
  registryQaRouter,
  "post",
  "/reviews/:id/accessibility/findings/:index",
  REVIEWERS,
  z.object({ status: z.enum(["fixed", "accepted"]), note: z.string().max(500) }),
  ({ req, id, body, actor }) =>
    resolveFinding(id, Number(req.params.index), body.status, body.note, actor),
  200,
);
ep(
  registryQaRouter,
  "post",
  "/reviews/:id/accessibility/reverify",
  REVIEWERS,
  null,
  ({ id, actor }) => reverify(id, actor),
  200,
);
ep(registryQaRouter, "get", "/accessibility/backlog", REVIEWERS, null, () =>
  accessibilityBacklog(),
);
// QA014
ep(
  registryQaRouter,
  "post",
  "/reviews/:id/policy",
  REVIEWERS,
  z.object({ checklist, note: z.string().max(1000).nullish() }),
  ({ id, body, actor }) =>
    submitPolicyReview(id, { checklist: body.checklist, note: body.note ?? null }, actor),
  200,
);
ep(registryQaRouter, "get", "/policies/cycle", REVIEWERS, null, () => policyReviewCycle());
ep(registryQaRouter, "get", "/policies/:id/history", REVIEWERS, null, ({ id }) =>
  policyReviewHistory(id),
);
// QA027 / QA028 / QA029
const CHANGE = [
  ...OFFICE,
  "QA_OFFICER",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
  "PRINCIPAL",
] as const;
ep(
  registryQaRouter,
  "put",
  "/change-approval/:id/requirement",
  [...OFFICE, "QA_OFFICER"],
  z.object({ required: z.boolean() }),
  ({ req, body, actor }) =>
    setRequirement(
      z.enum(["curriculum", "assessment", "course"]).parse(req.params.id),
      body.required,
      actor,
    ),
  200,
);
ep(registryQaRouter, "get", "/change-approval/waiting", CHANGE, null, ({ actor }) =>
  waitingForMe(actor),
);
ep(registryQaRouter, "post", "/units/:id/change-requests", CHANGE, change, ({ id, body, actor }) =>
  requestUnitChange(id, { ...body, steps: body.steps ?? undefined }, actor),
);
ep(registryQaRouter, "get", "/units/change-requests", CHANGE, null, ({ q }) =>
  unitChanges({ subjectId: q("unitId"), status: q("status") }),
);
ep(
  registryQaRouter,
  "post",
  "/units/change-requests/:id/decide",
  CHANGE,
  decide,
  ({ id, body, actor }) => decideUnitChange(id, body.outcome, body.note ?? null, actor),
  200,
);
ep(
  registryQaRouter,
  "post",
  "/units/change-requests/:id/cancel",
  CHANGE,
  null,
  ({ id, actor }) => cancelUnitChange(id, actor),
  200,
);
ep(
  registryQaRouter,
  "post",
  "/units/change-requests/:id/apply",
  CHANGE,
  null,
  ({ id, actor }) => applyUnitChange(id, actor),
  200,
);
ep(
  registryQaRouter,
  "post",
  "/assessments/:id/change-requests",
  CHANGE.concat("TRAINER" as never),
  change,
  ({ id, body, actor }) =>
    requestAssessmentChange(id, { ...body, steps: body.steps ?? undefined }, actor),
);
ep(
  registryQaRouter,
  "get",
  "/assessments/change-requests",
  CHANGE.concat("TRAINER" as never),
  null,
  ({ q }) => assessmentChanges({ subjectId: q("assessmentId"), status: q("status") }),
);
ep(
  registryQaRouter,
  "post",
  "/assessments/change-requests/:id/decide",
  CHANGE,
  decide,
  ({ id, body, actor }) => decideAssessmentChange(id, body.outcome, body.note ?? null, actor),
  200,
);
ep(
  registryQaRouter,
  "post",
  "/assessments/change-requests/:id/cancel",
  CHANGE.concat("TRAINER" as never),
  null,
  ({ id, actor }) => cancelAssessmentChange(id, actor),
  200,
);
ep(
  registryQaRouter,
  "post",
  "/assessments/change-requests/:id/apply",
  CHANGE.concat("TRAINER" as never),
  null,
  ({ id, actor }) => applyAssessmentChange(id, actor),
  200,
);
ep(
  registryQaRouter,
  "post",
  "/courses/:id/revision-requests",
  CHANGE.concat("TRAINER" as never),
  change,
  ({ id, body, actor }) =>
    requestCourseRevision(id, { ...body, steps: body.steps ?? undefined }, actor),
);
ep(
  registryQaRouter,
  "get",
  "/courses/revision-requests",
  CHANGE.concat("TRAINER" as never),
  null,
  ({ q }) => courseRevisionRequests({ subjectId: q("courseId"), status: q("status") }),
);
ep(
  registryQaRouter,
  "post",
  "/courses/revision-requests/:id/decide",
  CHANGE,
  decide,
  ({ id, body, actor }) => decideCourseRevision(id, body.outcome, body.note ?? null, actor),
  200,
);
ep(
  registryQaRouter,
  "post",
  "/courses/revision-requests/:id/cancel",
  CHANGE.concat("TRAINER" as never),
  null,
  ({ id, actor }) => cancelCourseRevision(id, actor),
  200,
);
ep(
  registryQaRouter,
  "post",
  "/courses/revision-requests/:id/apply",
  CHANGE,
  null,
  ({ id, actor }) => applyCourseRevision(id, actor),
  200,
);
