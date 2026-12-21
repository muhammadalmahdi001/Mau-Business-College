// A34 STU006,010,011,012,014,015,026,029,030,034,035,038,040,043,045,046,049 — learner endpoints, mounted at /api/student-hub.
import { Router } from "express";
import { z } from "zod/v3";
import { requireAuth, requireRole, type AuthedRequest } from "../middleware/auth.js";
import { ep, date, sendError } from "./a33-route-kit.js";
import { resumeAnywhere, resumeCourse } from "../lib/resume-learning-service.js";
import { addGoal, dropGoal, myGoals, updateProgress } from "../lib/learning-goals-service.js";
import {
  acceptSuggestions,
  addBlock,
  completeBlock,
  myPlan,
  removeBlock,
  suggest,
} from "../lib/study-planner-service.js";
import { assignmentCalendar, assignmentIcs } from "../lib/assignment-calendar-service.js";
import { liveClassCalendar, liveClassIcs } from "../lib/live-class-calendar-service.js";
import { addReminder, cancelReminder, myReminders } from "../lib/learning-reminder-service.js";
import { acknowledge, feedbackWaiting } from "../lib/feedback-acknowledgement-service.js";
import {
  myTrainers,
  trainerResponsiveness,
  waitingForReply,
} from "../lib/student-trainer-messaging-service.js";
import { closeGroup, feed, leaveGroup, openGroups } from "../lib/study-group-service.js";
import {
  addEntry,
  deleteEntry,
  myEntries,
  shareWithTrainer,
} from "../lib/learner-reflection-service.js";
import { myOverview, rate } from "../lib/self-assessment-service.js";
import { getPreferences, savePreferences } from "../lib/learning-preference-service.js";
import {
  getLanguage,
  setLanguage,
  supportedLanguages,
} from "../lib/language-preference-service.js";
import { syncBatch } from "../lib/offline-sync-service.js";
import { completionAll, completionFor } from "../lib/course-completion-summary-service.js";
import { outstandingTasks } from "../lib/outstanding-task-summary-service.js";
import {
  myCertificates,
  openCertificate,
  shareCertificate,
} from "../lib/certificate-access-service.js";

export const registryStuRouter = Router();
const L = ["STUDENT"] as const;
const sendIcs = async (
  res: import("express").Response,
  name: string,
  make: () => Promise<string>,
) => {
  try {
    res.setHeader("Content-Type", "text/calendar; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${name}.ics"`);
    res.send(await make());
  } catch (e) {
    sendError(res, e);
  }
};
// STU006 / STU045 / STU046
ep(registryStuRouter, "get", "/resume", L, null, ({ actor }) => resumeAnywhere(actor.id));
ep(registryStuRouter, "get", "/courses/:id/resume", L, null, ({ id, actor }) =>
  resumeCourse(actor.id, id),
);
ep(registryStuRouter, "get", "/completion", L, null, ({ actor }) => completionAll(actor.id));
ep(registryStuRouter, "get", "/courses/:id/completion", L, null, ({ id, actor }) =>
  completionFor(actor.id, id),
);
ep(registryStuRouter, "get", "/outstanding", L, null, ({ actor }) => outstandingTasks(actor.id));
// STU010
ep(
  registryStuRouter,
  "post",
  "/goals",
  L,
  z.object({
    title: z.string().max(140),
    courseId: z.string().nullish(),
    targetDate: date.nullish(),
    note: z.string().max(500).nullish(),
  }),
  ({ body, actor }) =>
    addGoal(actor.id, {
      ...body,
      courseId: body.courseId ?? null,
      targetDate: body.targetDate ?? null,
    }),
);
ep(registryStuRouter, "get", "/goals", L, null, ({ actor }) => myGoals(actor.id));
ep(
  registryStuRouter,
  "put",
  "/goals/:id/progress",
  L,
  z.object({ progress: z.number().int() }),
  ({ id, body, actor }) => updateProgress(actor.id, id, body.progress),
  200,
);
ep(
  registryStuRouter,
  "post",
  "/goals/:id/drop",
  L,
  null,
  ({ id, actor }) => dropGoal(actor.id, id),
  200,
);
// STU011
ep(
  registryStuRouter,
  "post",
  "/plan",
  L,
  z.object({
    title: z.string().max(120),
    kind: z.string().nullish(),
    courseId: z.string().nullish(),
    startsAt: date,
    endsAt: date,
  }),
  ({ body, actor }) =>
    addBlock(actor.id, { ...body, kind: body.kind ?? undefined, courseId: body.courseId ?? null }),
);
ep(registryStuRouter, "get", "/plan", L, null, ({ actor }) => myPlan(actor.id));
ep(registryStuRouter, "get", "/plan/suggestions", L, null, ({ actor }) => suggest(actor.id));
ep(
  registryStuRouter,
  "post",
  "/plan/suggestions/accept",
  L,
  null,
  ({ actor }) => acceptSuggestions(actor.id),
  200,
);
ep(
  registryStuRouter,
  "post",
  "/plan/:id/done",
  L,
  null,
  ({ id, actor }) => completeBlock(actor.id, id),
  200,
);
ep(registryStuRouter, "delete", "/plan/:id", L, null, ({ id, actor }) => removeBlock(actor.id, id));
// STU012 / STU014
ep(registryStuRouter, "get", "/calendar/assignments", L, null, ({ actor, q }) =>
  assignmentCalendar(actor.id, new Date(), Number(q("days") ?? 45)),
);
ep(registryStuRouter, "get", "/calendar/live-classes", L, null, ({ actor, q }) =>
  liveClassCalendar(actor.id, new Date(), Number(q("days") ?? 30)),
);
registryStuRouter.get(
  "/calendar/assignments.ics",
  requireAuth,
  requireRole("STUDENT"),
  (req: AuthedRequest, res) => sendIcs(res, "assignments", () => assignmentIcs(req.user!.id)),
);
registryStuRouter.get(
  "/calendar/live-classes.ics",
  requireAuth,
  requireRole("STUDENT"),
  (req: AuthedRequest, res) => sendIcs(res, "live-classes", () => liveClassIcs(req.user!.id)),
);
// STU015
ep(
  registryStuRouter,
  "post",
  "/reminders",
  L,
  z.object({
    kind: z.string().nullish(),
    title: z.string().max(120),
    remindAt: date,
    repeat: z.enum(["none", "daily", "weekly"]).nullish(),
  }),
  ({ body, actor }) =>
    addReminder(actor.id, { ...body, kind: body.kind ?? "custom", repeat: body.repeat ?? "none" }),
);
ep(registryStuRouter, "get", "/reminders", L, null, ({ actor }) => myReminders(actor.id));
ep(
  registryStuRouter,
  "post",
  "/reminders/:id/cancel",
  L,
  null,
  ({ id, actor }) => cancelReminder(actor.id, id),
  200,
);
// STU026
ep(
  registryStuRouter,
  "post",
  "/feedback/:id/acknowledge",
  L,
  z.object({ understood: z.boolean(), question: z.string().max(1000).nullish() }),
  ({ id, body, actor }) =>
    acknowledge(actor.id, id, { understood: body.understood, question: body.question ?? null }),
);
ep(registryStuRouter, "get", "/feedback/waiting", L, null, ({ actor }) =>
  feedbackWaiting(actor.id),
);
// STU029
ep(registryStuRouter, "get", "/trainers", L, null, ({ actor }) => myTrainers(actor.id));
ep(registryStuRouter, "get", "/messages/waiting", L, null, ({ actor }) =>
  waitingForReply(actor.id),
);
ep(
  registryStuRouter,
  "get",
  "/trainers/:id/responsiveness",
  ["TRAINER", "SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "DEPARTMENT_HEAD", "QA_OFFICER"],
  null,
  ({ id, actor }) => trainerResponsiveness(id, actor),
);
// STU030
ep(registryStuRouter, "get", "/courses/:id/groups", L, null, ({ id, actor }) =>
  openGroups(actor.id, id),
);
ep(
  registryStuRouter,
  "post",
  "/groups/:id/leave",
  L,
  null,
  ({ id, actor }) => leaveGroup(actor.id, id),
  200,
);
ep(
  registryStuRouter,
  "post",
  "/groups/:id/close",
  L,
  null,
  ({ id, actor }) => closeGroup(actor.id, id),
  200,
);
ep(registryStuRouter, "get", "/groups/:id/feed", L, null, ({ id, actor }) => feed(actor.id, id));
// STU034 / STU035
ep(
  registryStuRouter,
  "post",
  "/reflections",
  L,
  z.object({
    prompt: z.string().max(200),
    body: z.string().max(5000),
    courseId: z.string().nullish(),
  }),
  ({ body, actor }) => addEntry(actor.id, { ...body, courseId: body.courseId ?? null }),
);
ep(registryStuRouter, "get", "/reflections", L, null, ({ actor, q }) =>
  myEntries(actor.id, q("courseId")),
);
ep(registryStuRouter, "delete", "/reflections/:id", L, null, ({ id, actor }) =>
  deleteEntry(actor.id, id),
);
ep(
  registryStuRouter,
  "post",
  "/reflections/:id/share",
  L,
  z.object({ trainerUserId: z.string() }),
  ({ id, body, actor }) => shareWithTrainer(actor.id, id, body.trainerUserId),
  200,
);
ep(
  registryStuRouter,
  "post",
  "/self-assessment",
  L,
  z.object({
    courseId: z.string(),
    outcomeId: z.string(),
    rating: z.number().int(),
    note: z.string().max(300).nullish(),
  }),
  ({ body, actor }) => rate(actor.id, { ...body, note: body.note ?? null }),
);
ep(registryStuRouter, "get", "/courses/:id/self-assessment", L, null, ({ id, actor }) =>
  myOverview(actor.id, id),
);
// STU038 / STU040
ep(registryStuRouter, "get", "/preferences", L, null, ({ actor }) => getPreferences(actor.id));
ep(
  registryStuRouter,
  "put",
  "/preferences",
  L,
  z.object({
    pace: z.string().nullish(),
    format: z.string().nullish(),
    studyDays: z.array(z.number().int()).nullish(),
    studyStartHour: z.number().int().nullish(),
    dailyGoalMinutes: z.number().int().nullish(),
    remindersOn: z.boolean().nullish(),
  }),
  ({ body, actor }) =>
    savePreferences(actor.id, {
      pace: body.pace ?? undefined,
      format: body.format ?? undefined,
      studyDays: body.studyDays ?? undefined,
      studyStartHour: body.studyStartHour,
      dailyGoalMinutes: body.dailyGoalMinutes,
      remindersOn: body.remindersOn ?? undefined,
    }),
  200,
);
ep(registryStuRouter, "get", "/language", L, null, async ({ actor }) => ({
  language: await getLanguage(actor.id),
  supported: supportedLanguages(),
}));
ep(
  registryStuRouter,
  "put",
  "/language",
  L,
  z.object({ language: z.string() }),
  ({ body, actor }) => setLanguage(actor.id, body.language),
  200,
);
// STU043
ep(
  registryStuRouter,
  "post",
  "/sync",
  L,
  z.object({
    ops: z
      .array(
        z.object({
          clientOpId: z.string().max(64),
          kind: z.string().max(40),
          clientTime: date,
          payload: z.record(z.unknown()),
        }),
      )
      .max(50),
  }),
  ({ body, actor }) => syncBatch(actor.id, body.ops),
  200,
);
// STU049
ep(registryStuRouter, "get", "/certificates", L, null, ({ actor }) => myCertificates(actor.id));
ep(registryStuRouter, "get", "/certificates/:id/document", L, null, ({ id, actor, q }) =>
  openCertificate(actor, id, q("format") === "txt" ? "txt" : "html"),
);
ep(
  registryStuRouter,
  "post",
  "/certificates/:id/share",
  L,
  z.object({ ttlHours: z.number().int(), maxViews: z.number().int() }),
  ({ id, body, actor }) => shareCertificate(actor, id, body),
);
