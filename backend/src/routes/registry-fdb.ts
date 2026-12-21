// A35 FDB002–FDB025 — mounted at /api/registry-fdb. Learner endpoints (forms and answers) accept any signed-in user; the service checks enrolment/audience. Staff endpoints are role-gated and each calls one feature service.
import { Router } from "express";
import { z } from "zod/v3";
import { ep, date, OFFICE, OVERSIGHT, TEACH, actorOf, sendError } from "./a33-route-kit.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { questionsOf, submitResponse, surveyOf } from "../lib/survey-core.js";
import {
  lessonForm,
  lessonFeedbackSummary,
  submitLessonFeedback,
} from "../lib/lesson-feedback-service.js";
import {
  submitTrainerFeedback,
  trainerFeedbackSummary,
  trainerForm,
} from "../lib/trainer-feedback-service.js";
import {
  openFlags,
  resolveFlags,
  resourceFeedbackSummary,
  resourceForm,
  submitResourceFeedback,
} from "../lib/resource-feedback-service.js";
import { createSatisfactionSurvey, surveysForMe } from "../lib/satisfaction-survey-service.js";
import {
  assessmentSurveySummary,
  submitAssessmentSurvey,
  surveyAfterSubmit,
} from "../lib/assessment-survey-service.js";
import {
  anonymityReport,
  anonymousBreakdown,
  setAnonymous,
} from "../lib/anonymous-feedback-service.js";
import {
  cloneTemplate,
  deleteTemplate,
  listTemplates,
  saveAsTemplate,
} from "../lib/survey-template-service.js";
import {
  addQuestion,
  createDraftSurvey,
  questionTypeGuide,
  removeQuestion,
  reorderQuestions,
  surveyPreview,
  surveyResults,
  updateQuestion,
} from "../lib/survey-question-service.js";
import {
  closeNow,
  publishNow,
  scheduleSurvey,
  sweepSurveys,
} from "../lib/survey-schedule-service.js";
import {
  outstandingCount,
  remindNow,
  setReminderInterval,
  sweepReminders,
} from "../lib/survey-reminder-service.js";
import { exportSurveyCsv } from "../lib/survey-export-service.js";
import {
  confidentialityGuide,
  courseCommentAccess,
  setConfidentiality,
  whoCanSee,
} from "../lib/feedback-confidentiality-service.js";
import { moderate, moderationQueue } from "../lib/feedback-moderation-service.js";
import {
  actionsForSurvey,
  createActionFromFinding,
  suggestedFindings,
  sweepOverdueActions,
} from "../lib/feedback-action-tracking-service.js";
import {
  assignCourseReview,
  coursePack,
  coursesDueForReview,
  submitCourseReview,
} from "../lib/course-review-workflow-service.js";
import { markReviewed, reviewsDue, setReviewDate } from "../lib/content-review-date-service.js";
import { alertHistory, sweepOutdatedContent } from "../lib/outdated-content-alert-service.js";
import {
  linkReflection,
  myLinkedReflections,
  reflectionCoverage,
  unlinkReflection,
} from "../lib/reflection-finding-service.js";
import { myExperienceReport, reportFor } from "../lib/learning-experience-report-service.js";
import { entityHistory, qualityTrail, trailCsv } from "../lib/quality-audit-trail-service.js";

export const registryFdbRouter = Router();
const QA = [
  ...OFFICE,
  "QA_OFFICER",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
  "DEPUTY_PRINCIPAL",
] as const;
const READ = [...OVERSIGHT, ...TEACH, "DEPUTY_PRINCIPAL"] as const;
const ans = (a: { questionId: string; value?: unknown }[]) =>
  a.map((x) => ({ questionId: x.questionId, value: x.value }));
const answers = z.object({
  answers: z.array(z.object({ questionId: z.string(), value: z.unknown() })).max(60),
});
const question = z.object({
  type: z.string(),
  prompt: z.string().max(300),
  options: z.array(z.string().max(120)).max(12).nullish(),
  required: z.boolean().nullish(),
});
const checklist = z.object({
  checklist: z.record(z.boolean()),
  note: z.string().max(2000).nullish(),
});
// FDB002
ep(registryFdbRouter, "get", "/lessons/:id/form", [], null, ({ id, actor }) =>
  lessonForm(id, actor.id),
);
ep(registryFdbRouter, "post", "/lessons/:id/feedback", [], answers, ({ id, body, actor }) =>
  submitLessonFeedback(id, actor.id, ans(body.answers)),
);
ep(registryFdbRouter, "get", "/lessons/:id/feedback", READ, null, ({ id, actor }) =>
  lessonFeedbackSummary(id, actor),
);
// FDB003
ep(registryFdbRouter, "get", "/courses/:id/trainer-form", [], null, ({ id, actor }) =>
  trainerForm(id, actor.id),
);
ep(registryFdbRouter, "post", "/courses/:id/trainer-feedback", [], answers, ({ id, body, actor }) =>
  submitTrainerFeedback(id, actor.id, ans(body.answers)),
);
ep(registryFdbRouter, "get", "/courses/:id/trainer-feedback", READ, null, ({ id, actor }) =>
  trainerFeedbackSummary(id, actor),
);
// FDB004
ep(registryFdbRouter, "get", "/resources/:id/form", [], null, ({ id, actor, q }) =>
  resourceForm(q("type") ?? "lesson", id, actor.id),
);
ep(
  registryFdbRouter,
  "post",
  "/resources/:id/feedback",
  [],
  answers.extend({
    type: z.enum(["lesson", "library_resource"]),
    reason: z.string().nullish(),
    detail: z.string().max(500).nullish(),
  }),
  ({ id, body, actor }) =>
    submitResourceFeedback(body.type, id, actor.id, ans(body.answers), {
      reason: body.reason ?? undefined,
      detail: body.detail ?? undefined,
    }),
);
ep(registryFdbRouter, "get", "/resources/flags", [...QA, "LIBRARIAN"], null, ({ actor }) =>
  openFlags(actor),
);
ep(
  registryFdbRouter,
  "post",
  "/resources/:id/flags/resolve",
  [...QA, "LIBRARIAN"],
  z.object({ type: z.enum(["lesson", "library_resource"]) }),
  ({ id, body, actor }) => resolveFlags(body.type, id, actor),
  200,
);
ep(
  registryFdbRouter,
  "get",
  "/resources/:id/feedback",
  [...QA, "LIBRARIAN", "TRAINER"],
  null,
  ({ id, actor, q }) => resourceFeedbackSummary(q("type") ?? "lesson", id, actor),
);
// FDB005
ep(
  registryFdbRouter,
  "post",
  "/satisfaction",
  [...QA],
  z.object({
    title: z.string().max(200).nullish(),
    description: z.string().max(1000).nullish(),
    questions: z.array(question).max(40).nullish(),
    audience: z.record(z.unknown()),
    opensAt: date.nullish(),
    closesAt: date.nullish(),
    anonymous: z.boolean().nullish(),
    minResponses: z.number().int().nullish(),
    reminderEveryDays: z.number().int().nullish(),
  }),
  ({ body, actor }) =>
    createSatisfactionSurvey(actor, {
      title: body.title ?? undefined,
      description: body.description ?? undefined,
      questions: (body.questions ?? undefined) as never,
      audience: body.audience,
      opensAt: body.opensAt ?? null,
      closesAt: body.closesAt ?? null,
      anonymous: body.anonymous ?? undefined,
      minResponses: body.minResponses ?? undefined,
      reminderEveryDays: body.reminderEveryDays ?? undefined,
    }),
);
ep(registryFdbRouter, "get", "/surveys/mine", [], null, ({ actor }) => surveysForMe(actor.id));
ep(registryFdbRouter, "post", "/surveys/:id/respond", [], answers, ({ id, body, actor }) =>
  submitResponse(id, actor.id, ans(body.answers)),
);
ep(registryFdbRouter, "get", "/surveys/:id/form", [], null, async ({ id }) => {
  const s = await surveyOf(id);
  return {
    id: s.id,
    title: s.title,
    description: s.description,
    anonymous: s.anonymous,
    closesAt: s.closesAt,
    questions: await questionsOf(id),
  };
});
// FDB007
ep(
  registryFdbRouter,
  "get",
  "/assessments/:id/survey",
  [],
  null,
  async ({ id, actor }) => (await surveyAfterSubmit(id, actor.id)) ?? { survey: null },
);
ep(registryFdbRouter, "post", "/assessments/:id/survey", [], answers, ({ id, body, actor }) =>
  submitAssessmentSurvey(id, actor.id, ans(body.answers)),
);
ep(registryFdbRouter, "get", "/assessments/:id/survey/summary", [...READ], null, ({ id, actor }) =>
  assessmentSurveySummary(id, actor),
);
// FDB008
ep(
  registryFdbRouter,
  "put",
  "/surveys/:id/anonymous",
  READ,
  z.object({ anonymous: z.boolean() }),
  ({ id, body, actor }) => setAnonymous(id, body.anonymous, actor),
  200,
);
ep(registryFdbRouter, "get", "/surveys/:id/anonymity", READ, null, ({ id, actor }) =>
  anonymityReport(id, actor),
);
ep(registryFdbRouter, "get", "/surveys/:id/breakdown", READ, null, ({ id, actor, q }) =>
  anonymousBreakdown(id, q("by") === "course" ? "course" : "week", actor),
);
// FDB009
ep(
  registryFdbRouter,
  "post",
  "/surveys/:id/save-template",
  READ,
  z.object({ name: z.string().max(200).nullish() }),
  ({ id, body, actor }) => saveAsTemplate(id, actor, body.name ?? undefined),
);
ep(registryFdbRouter, "get", "/templates", READ, null, ({ actor, q }) =>
  listTemplates(actor, q("kind")),
);
ep(
  registryFdbRouter,
  "post",
  "/templates/:id/clone",
  READ,
  z.object({
    title: z.string().max(200).nullish(),
    courseId: z.string().nullish(),
    targetType: z.string().nullish(),
    targetId: z.string().nullish(),
  }),
  ({ id, body, actor }) =>
    cloneTemplate(id, actor, {
      title: body.title ?? undefined,
      courseId: body.courseId,
      targetType: body.targetType,
      targetId: body.targetId,
    }),
);
ep(registryFdbRouter, "delete", "/templates/:id", READ, null, ({ id, actor }) =>
  deleteTemplate(id, actor),
);
// FDB010
ep(registryFdbRouter, "get", "/question-types", READ, null, () =>
  Promise.resolve(questionTypeGuide()),
);
ep(
  registryFdbRouter,
  "post",
  "/surveys",
  READ,
  z.object({
    kind: z.string(),
    title: z.string().max(200),
    description: z.string().max(1000).nullish(),
    courseId: z.string().nullish(),
    targetType: z.string().nullish(),
    targetId: z.string().nullish(),
    anonymous: z.boolean().nullish(),
    minResponses: z.number().int().nullish(),
    questions: z.array(question).min(1).max(40),
  }),
  ({ body, actor }) =>
    createDraftSurvey(actor, {
      ...body,
      description: body.description ?? undefined,
      anonymous: body.anonymous ?? undefined,
      minResponses: body.minResponses ?? undefined,
      questions: body.questions as never,
    }),
);
ep(registryFdbRouter, "get", "/surveys/:id/preview", READ, null, ({ id, actor }) =>
  surveyPreview(id, actor),
);
ep(registryFdbRouter, "get", "/surveys/:id/results", READ, null, ({ id, actor }) =>
  surveyResults(id, actor),
);
ep(registryFdbRouter, "post", "/surveys/:id/questions", READ, question, ({ id, body, actor }) =>
  addQuestion(id, body as never, actor),
);
ep(
  registryFdbRouter,
  "put",
  "/questions/:id",
  READ,
  question.partial(),
  ({ id, body, actor }) => updateQuestion(id, body as never, actor),
  200,
);
ep(registryFdbRouter, "delete", "/questions/:id", READ, null, ({ id, actor }) =>
  removeQuestion(id, actor),
);
ep(
  registryFdbRouter,
  "put",
  "/surveys/:id/order",
  READ,
  z.object({ questionIds: z.array(z.string()).max(40) }),
  ({ id, body, actor }) => reorderQuestions(id, body.questionIds, actor),
  200,
);
// FDB011
ep(
  registryFdbRouter,
  "put",
  "/surveys/:id/schedule",
  READ,
  z.object({ opensAt: date.nullish(), closesAt: date.nullish() }),
  ({ id, body, actor }) => scheduleSurvey(id, body.opensAt ?? null, body.closesAt ?? null, actor),
  200,
);
ep(
  registryFdbRouter,
  "post",
  "/surveys/:id/publish",
  READ,
  null,
  ({ id, actor }) => publishNow(id, actor),
  200,
);
ep(
  registryFdbRouter,
  "post",
  "/surveys/:id/close",
  READ,
  null,
  ({ id, actor }) => closeNow(id, actor),
  200,
);
ep(
  registryFdbRouter,
  "post",
  "/surveys/sweep",
  [...QA],
  null,
  async () => ({ surveys: await sweepSurveys(), reminders: await sweepReminders() }),
  200,
);
// FDB012
ep(
  registryFdbRouter,
  "put",
  "/surveys/:id/reminders",
  READ,
  z.object({ everyDays: z.number().int() }),
  ({ id, body, actor }) => setReminderInterval(id, body.everyDays, actor),
  200,
);
ep(registryFdbRouter, "get", "/surveys/:id/outstanding", READ, null, ({ id, actor }) =>
  outstandingCount(id, actor),
);
ep(
  registryFdbRouter,
  "post",
  "/surveys/:id/remind",
  READ,
  null,
  ({ id, actor }) => remindNow(id, actor),
  200,
);
// FDB014
registryFdbRouter.get(
  "/surveys/:id/export.csv",
  requireAuth,
  requireRole(...READ),
  async (req, res) => {
    try {
      const out = await exportSurveyCsv(String(req.params.id), actorOf(req as never));
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${out.filename}"`);
      res.send(out.csv);
    } catch (e) {
      sendError(res, e);
    }
  },
);
ep(registryFdbRouter, "get", "/surveys/:id/export", READ, null, ({ id, actor }) =>
  exportSurveyCsv(id, actor),
);
// FDB015
ep(registryFdbRouter, "get", "/confidentiality", READ, null, () =>
  Promise.resolve(confidentialityGuide()),
);
ep(
  registryFdbRouter,
  "put",
  "/surveys/:id/confidentiality",
  READ,
  z.object({ level: z.string() }),
  ({ id, body, actor }) => setConfidentiality(id, body.level, actor),
  200,
);
ep(registryFdbRouter, "get", "/surveys/:id/who-can-see", READ, null, ({ id, actor }) =>
  whoCanSee(id, actor),
);
ep(registryFdbRouter, "get", "/courses/:id/comment-access", READ, null, ({ id, actor }) =>
  courseCommentAccess(id, actor),
);
// FDB016
ep(registryFdbRouter, "get", "/moderation/queue", [...QA], null, ({ actor, q }) =>
  moderationQueue(actor, q("courseId")),
);
ep(
  registryFdbRouter,
  "post",
  "/moderation",
  [...QA],
  z.object({
    sourceType: z.enum(["course_feedback", "survey_answer"]),
    sourceId: z.string(),
    status: z.enum(["hidden", "restored", "flagged"]),
    reason: z.string().max(300).nullish(),
  }),
  ({ body, actor }) =>
    moderate(body.sourceType, body.sourceId, body.status, body.reason ?? null, actor),
  200,
);
// FDB018
ep(registryFdbRouter, "get", "/surveys/:id/findings", [...QA], null, ({ id, actor }) =>
  suggestedFindings(id, actor),
);
ep(
  registryFdbRouter,
  "post",
  "/surveys/:id/actions",
  [...QA],
  z.object({
    questionId: z.string().nullish(),
    finding: z.string().max(1000),
    title: z.string().max(300),
    ownerUserId: z.string(),
    dueDate: date.nullish(),
    courseId: z.string().nullish(),
  }),
  ({ id, body, actor }) =>
    createActionFromFinding(id, { ...body, dueDate: body.dueDate ?? null }, actor),
);
ep(registryFdbRouter, "get", "/surveys/:id/actions", [...QA, "AUDITOR"], null, ({ id, actor }) =>
  actionsForSurvey(id, actor),
);
ep(registryFdbRouter, "post", "/actions/sweep", [...QA], null, () => sweepOverdueActions(), 200);
// FDB019
ep(
  registryFdbRouter,
  "get",
  "/courses/:id/review-pack",
  [...QA, "EXAMINATION_OFFICER"],
  null,
  ({ id }) => coursePack(id),
);
ep(
  registryFdbRouter,
  "post",
  "/courses/:id/review",
  [...QA, "EXAMINATION_OFFICER"],
  z.object({ reviewerId: z.string(), dueAt: date.nullish() }),
  ({ id, body, actor }) =>
    assignCourseReview(
      id,
      body.reviewerId,
      body.dueAt === undefined ? undefined : body.dueAt,
      actor,
    ),
);
ep(
  registryFdbRouter,
  "post",
  "/course-reviews/:id/submit",
  [...QA, "EXAMINATION_OFFICER"],
  checklist,
  ({ id, body, actor }) =>
    submitCourseReview(id, { checklist: body.checklist, note: body.note ?? null }, actor),
  200,
);
ep(registryFdbRouter, "get", "/courses-due-for-review", [...QA], null, ({ q }) =>
  coursesDueForReview(Number(q("months") ?? 12)),
);
// FDB021
ep(
  registryFdbRouter,
  "put",
  "/lessons/:id/review-date",
  READ,
  z.object({ reviewDueDate: date.nullable(), reason: z.string().max(300).nullish() }),
  ({ id, body, actor }) => setReviewDate(id, body.reviewDueDate, body.reason ?? null, actor),
  200,
);
ep(
  registryFdbRouter,
  "post",
  "/lessons/:id/reviewed",
  READ,
  z.object({ nextInMonths: z.number().int().default(12) }),
  ({ id, body, actor }) => markReviewed(id, body.nextInMonths, actor),
  200,
);
ep(registryFdbRouter, "get", "/content-reviews/due", READ, null, ({ actor, q }) =>
  reviewsDue(q("courseId") ?? null, actor, q("state")),
);
// FDB022
ep(
  registryFdbRouter,
  "post",
  "/content-alerts/sweep",
  [...QA],
  null,
  () => sweepOutdatedContent(),
  200,
);
ep(registryFdbRouter, "get", "/lessons/:id/alerts", READ, null, ({ id, actor }) =>
  alertHistory(id, actor),
);
// FDB023
ep(
  registryFdbRouter,
  "post",
  "/reflections/:id/link",
  ["TRAINER"],
  z.object({
    surveyId: z.string(),
    questionId: z.string().nullish(),
    finding: z.string().max(1000),
  }),
  ({ id, body, actor }) =>
    linkReflection(
      id,
      body.surveyId,
      { questionId: body.questionId, finding: body.finding },
      actor,
    ),
);
ep(
  registryFdbRouter,
  "post",
  "/reflections/:id/unlink",
  ["TRAINER"],
  z.object({ surveyId: z.string() }),
  ({ id, body, actor }) => unlinkReflection(id, body.surveyId, actor),
  200,
);
ep(registryFdbRouter, "get", "/reflections/linked", ["TRAINER"], null, ({ actor }) =>
  myLinkedReflections(actor),
);
ep(registryFdbRouter, "get", "/surveys/:id/reflection-coverage", [...QA], null, ({ id, actor }) =>
  reflectionCoverage(id, actor),
);
// FDB024
ep(registryFdbRouter, "get", "/experience-report", [], null, ({ actor }) =>
  myExperienceReport(actor.id),
);
ep(
  registryFdbRouter,
  "get",
  "/students/:id/experience-report",
  ["COUNSELLOR", ...OFFICE],
  null,
  ({ id, actor }) => reportFor(id, actor),
);
// FDB025
ep(
  registryFdbRouter,
  "get",
  "/audit-trail",
  [...OVERSIGHT, "DEPUTY_PRINCIPAL"],
  null,
  ({ actor, q }) =>
    qualityTrail(
      {
        prefix: q("prefix"),
        entityType: q("entityType"),
        entityId: q("entityId"),
        userId: q("userId"),
        from: q("from") ? new Date(q("from")!) : undefined,
        to: q("to") ? new Date(q("to")!) : undefined,
        limit: q("limit") ? Number(q("limit")) : undefined,
        before: q("before"),
      },
      actor,
    ),
);
ep(
  registryFdbRouter,
  "get",
  "/audit-trail/export",
  [...OVERSIGHT, "DEPUTY_PRINCIPAL"],
  null,
  ({ actor, q }) => trailCsv({ prefix: q("prefix") }, actor),
);
ep(
  registryFdbRouter,
  "get",
  "/audit-trail/entity/:id",
  [...OVERSIGHT, "DEPUTY_PRINCIPAL"],
  null,
  ({ id, actor, q }) => entityHistory(q("entityType") ?? "Survey", id, actor),
);
