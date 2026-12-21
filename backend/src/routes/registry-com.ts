// A35 COM002–COM035 — mounted at /api/registry-com. Person-level endpoints (my consent, quiet hours, devices, deliveries) accept any signed-in user; sending, templates, bulk, bounces and audit are role-gated inside each service. One public endpoint: the bounce webhook, authenticated by BOUNCE_WEBHOOK_SECRET.
import { Router } from "express";
import { z } from "zod/v3";
import { ep, date, OFFICE } from "./a33-route-kit.js";
import { emailStatus, sendEmailToUser, sendTestEmail } from "../lib/email-notification-service.js";
import { previewSms, sendSmsToUser, sendTestSms, smsStatus } from "../lib/sms-gateway-service.js";
import {
  myDevices,
  pushStatus,
  sendPushToUser,
  subscribe,
  unsubscribe,
} from "../lib/push-notification-service.js";
import {
  deleteTemplate,
  listTemplates,
  previewTemplate,
  saveTemplate,
  sendFromTemplate,
  setActive,
} from "../lib/notification-template-service.js";
import {
  deliveryReport,
  deliveryStatus,
  myDeliveries,
  notificationStatus,
} from "../lib/delivery-tracking-service.js";
import { deadLetters, retryNow, sweepRetries } from "../lib/notification-retry-service.js";
import { duplicateReport, wouldBeDuplicate } from "../lib/notification-dedup-service.js";
import {
  ingestWebhook,
  liftSuppression,
  listSuppressed,
  myAddressHealth,
  recordBounce,
} from "../lib/bounce-handling-service.js";
import {
  getQuietHours,
  heldCount,
  resetQuietHours,
  setQuietHours,
  whatIfSentAt,
} from "../lib/quiet-hours-service.js";
import {
  consentHistory,
  myConsent,
  recordOnBehalf,
  setMutedCategories,
  setMyConsent,
} from "../lib/communication-consent-service.js";
import { audiencesIMayUse, sendGroupMessage } from "../lib/group-messaging-service.js";
import {
  cancelBulk,
  decideBulk,
  myBulkRequests,
  pendingBulk,
} from "../lib/bulk-authorization-service.js";
import { auditCsv, communicationAudit, personHistory } from "../lib/communication-audit-service.js";
import { escalationLog, sweepEscalations } from "../lib/notification-escalation-service.js";
import {
  cancelScheduled,
  myScheduled,
  scheduleNotification,
  sweepScheduled,
} from "../lib/scheduled-notification-service.js";
import { myUpcomingExams, remindSittingNow } from "../lib/exam-reminder-service.js";
import { sweepLiveClassReminders } from "../lib/live-class-reminder-service.js";
import {
  announceFeedbackAvailable,
  sweepScheduledFeedback,
} from "../lib/feedback-availability-alert-service.js";
import { announceAssignmentGrade } from "../lib/grade-publication-alert-service.js";
import { announceLessonUpdate } from "../lib/content-update-alert-service.js";
import {
  classifyAnnouncement,
  postUrgentAnnouncement,
  setImportance,
  urgentOnes,
} from "../lib/urgent-announcement-service.js";

export const registryComRouter = Router();
const ADMIN = [...OFFICE, "ICT_ADMIN"] as const;
const SENDERS = [
  ...ADMIN,
  "DEPUTY_PRINCIPAL",
  "TRAINER",
  "FINANCE_OFFICER",
  "EXAMINATION_OFFICER",
  "ADMISSIONS_OFFICER",
  "PROGRAMME_COORDINATOR",
  "DEPARTMENT_HEAD",
] as const;
const READERS = [...ADMIN, "DEPUTY_PRINCIPAL", "AUDITOR"] as const;
const msg = z.object({
  title: z.string().min(1).max(200),
  body: z.string().min(1).max(4000),
  category: z.string().nullish(),
  priority: z.enum(["normal", "urgent"]).nullish(),
});
const audience = z.record(z.unknown());
const chans = z.array(z.enum(["in_app", "email", "sms", "push"])).max(4);
// COM002 / COM003 / COM004
ep(registryComRouter, "get", "/email/status", ADMIN, null, () => Promise.resolve(emailStatus()));
ep(registryComRouter, "post", "/users/:id/email", SENDERS, msg, ({ id, body, actor }) =>
  sendEmailToUser(
    id,
    {
      title: body.title,
      body: body.body,
      category: body.category ?? undefined,
      priority: body.priority ?? undefined,
    },
    actor,
  ),
);
ep(
  registryComRouter,
  "post",
  "/email/test",
  ADMIN,
  z.object({ to: z.string().email() }),
  ({ body, actor }) => sendTestEmail(body.to, actor),
  200,
);
ep(registryComRouter, "get", "/sms/status", ADMIN, null, () => Promise.resolve(smsStatus()));
ep(registryComRouter, "get", "/sms/preview", SENDERS, null, ({ q }) =>
  Promise.resolve(previewSms(q("text") ?? "", q("phone") ?? "")),
);
ep(
  registryComRouter,
  "post",
  "/users/:id/sms",
  [...ADMIN, "DEPUTY_PRINCIPAL", "FINANCE_OFFICER", "EXAMINATION_OFFICER"],
  msg,
  ({ id, body, actor }) =>
    sendSmsToUser(
      id,
      {
        title: body.title,
        body: body.body,
        category: body.category ?? undefined,
        priority: body.priority ?? undefined,
      },
      actor,
    ),
);
ep(
  registryComRouter,
  "post",
  "/sms/test",
  ADMIN,
  z.object({ phone: z.string() }),
  ({ body, actor }) => sendTestSms(body.phone, actor),
  200,
);
ep(registryComRouter, "get", "/push/status", [], null, () => Promise.resolve(pushStatus()));
ep(
  registryComRouter,
  "post",
  "/push/subscribe",
  [],
  z.object({
    endpoint: z.string().max(1000),
    p256dh: z.string().max(300),
    authKey: z.string().max(300),
    userAgent: z.string().max(300).nullish(),
  }),
  ({ body, actor }) => subscribe(actor.id, body),
);
ep(
  registryComRouter,
  "post",
  "/push/unsubscribe",
  [],
  z.object({ endpoint: z.string() }),
  ({ body, actor }) => unsubscribe(actor.id, body.endpoint),
  200,
);
ep(registryComRouter, "get", "/push/devices", [], null, ({ actor }) => myDevices(actor.id));
ep(
  registryComRouter,
  "post",
  "/users/:id/push",
  [...ADMIN, "TRAINER", "EXAMINATION_OFFICER"],
  msg,
  ({ id, body, actor }) =>
    sendPushToUser(
      id,
      {
        title: body.title,
        body: body.body,
        category: body.category ?? undefined,
        priority: body.priority ?? undefined,
      },
      actor,
    ),
);
// COM022
ep(registryComRouter, "get", "/templates", SENDERS, null, ({ q }) => listTemplates(q("key")));
ep(
  registryComRouter,
  "post",
  "/templates",
  ADMIN,
  z.object({
    key: z.string(),
    language: z.string(),
    channel: z.string(),
    subject: z.string().max(200).nullish(),
    body: z.string(),
    placeholders: z.array(z.string()).max(30),
  }),
  ({ body, actor }) => saveTemplate(body, actor),
);
ep(
  registryComRouter,
  "post",
  "/templates/preview",
  SENDERS,
  z.object({
    key: z.string(),
    language: z.string(),
    channel: z.string(),
    vars: z.record(z.union([z.string(), z.number()])),
  }),
  ({ body }) => previewTemplate(body.key, body.language, body.channel, body.vars),
  200,
);
ep(
  registryComRouter,
  "put",
  "/templates/:id/active",
  ADMIN,
  z.object({ active: z.boolean() }),
  ({ id, body, actor }) => setActive(id, body.active, actor),
  200,
);
ep(registryComRouter, "delete", "/templates/:id", ADMIN, null, ({ id, actor }) =>
  deleteTemplate(id, actor),
);
ep(
  registryComRouter,
  "post",
  "/users/:id/from-template",
  SENDERS,
  z.object({
    key: z.string(),
    vars: z.record(z.union([z.string(), z.number()])),
    channels: chans.nullish(),
    category: z.string().nullish(),
    priority: z.enum(["normal", "urgent"]).nullish(),
  }),
  ({ id, body, actor }) =>
    sendFromTemplate(
      id,
      body.key,
      body.vars,
      {
        channels: body.channels ?? undefined,
        category: body.category ?? undefined,
        priority: body.priority ?? undefined,
      },
      actor,
    ),
);
// COM023 / COM024 / COM025
ep(registryComRouter, "get", "/deliveries/mine", [], null, ({ actor }) => myDeliveries(actor.id));
ep(registryComRouter, "get", "/deliveries/report", READERS, null, ({ actor, q }) =>
  deliveryReport(actor, {
    status: q("status"),
    channel: q("channel"),
    since: q("since") ? new Date(q("since")!) : undefined,
  }),
);
ep(registryComRouter, "get", "/deliveries/:id", [], null, ({ id, actor }) =>
  deliveryStatus(id, actor),
);
ep(registryComRouter, "get", "/notifications/:id/status", [], null, ({ id, actor }) =>
  notificationStatus(id, actor),
);
ep(registryComRouter, "post", "/deliveries/sweep", ADMIN, null, () => sweepRetries(), 200);
ep(
  registryComRouter,
  "post",
  "/deliveries/:id/retry",
  ADMIN,
  null,
  ({ id, actor }) => retryNow(id, actor),
  200,
);
ep(registryComRouter, "get", "/deliveries-dead", READERS, null, ({ actor }) => deadLetters(actor));
ep(registryComRouter, "get", "/dedupe/check", SENDERS, null, ({ actor, q }) =>
  wouldBeDuplicate(
    q("userId") ?? actor.id,
    q("channel") ?? "email",
    q("category") ?? "announcement",
    q("title") ?? "",
    q("body") ?? "",
    q("ref"),
    q("windowMin") ? Number(q("windowMin")) : undefined,
  ),
);
ep(registryComRouter, "get", "/dedupe/report", READERS, null, ({ actor, q }) =>
  duplicateReport(actor, Number(q("days") ?? 7)),
);
// COM031
ep(
  registryComRouter,
  "post",
  "/bounces",
  ADMIN,
  z.object({ channel: z.enum(["email", "sms"]), address: z.string(), reason: z.string().max(300) }),
  ({ body, actor }) => recordBounce(body.channel, body.address, body.reason, "staff", actor.id),
  200,
);
registryComRouter.post("/webhooks/bounce", async (req, res) => {
  try {
    res.json(await ingestWebhook(String(req.headers["x-webhook-secret"] ?? ""), req.body ?? {}));
  } catch (e) {
    const s = (e as { status?: number }).status ?? 500;
    res
      .status(s)
      .json({ message: s === 500 ? "Something went wrong on our side." : (e as Error).message });
  }
});
ep(registryComRouter, "get", "/suppressions", ADMIN, null, ({ actor, q }) =>
  listSuppressed(actor, q("all") !== "1"),
);
ep(
  registryComRouter,
  "post",
  "/suppressions/lift",
  ADMIN,
  z.object({ channel: z.enum(["email", "sms"]), address: z.string() }),
  ({ body, actor }) => liftSuppression(body.channel, body.address, actor),
  200,
);
ep(registryComRouter, "get", "/address-health", [], null, ({ actor }) => myAddressHealth(actor.id));
// COM029 / COM035
ep(registryComRouter, "get", "/quiet-hours", [], null, ({ actor }) => getQuietHours(actor.id));
ep(
  registryComRouter,
  "put",
  "/quiet-hours",
  [],
  z.object({
    enabled: z.boolean(),
    startHour: z.number().int(),
    endHour: z.number().int(),
    utcOffsetMinutes: z.number().int(),
  }),
  ({ body, actor }) => setQuietHours(actor.id, body),
  200,
);
ep(registryComRouter, "delete", "/quiet-hours", [], null, ({ actor }) => resetQuietHours(actor.id));
ep(registryComRouter, "get", "/users/:id/quiet-check", SENDERS, null, ({ id, q }) =>
  whatIfSentAt(id, q("at") ? new Date(q("at")!) : new Date()),
);
ep(registryComRouter, "get", "/held", [], null, async ({ actor }) => ({
  held: await heldCount(actor.id),
}));
ep(registryComRouter, "get", "/consent", [], null, ({ actor }) => myConsent(actor.id));
ep(
  registryComRouter,
  "post",
  "/consent",
  [],
  z.object({
    channel: z.enum(["email", "sms", "push"]),
    category: z.string().default("*"),
    granted: z.boolean(),
  }),
  ({ body, actor }) => setMyConsent(actor.id, body.channel, body.category, body.granted),
);
ep(
  registryComRouter,
  "post",
  "/users/:id/consent",
  [...ADMIN, "ADMISSIONS_OFFICER"],
  z.object({
    channel: z.enum(["email", "sms", "push"]),
    category: z.string().default("*"),
    granted: z.boolean(),
  }),
  ({ id, body, actor }) => recordOnBehalf(id, body.channel, body.category, body.granted, actor),
);
ep(registryComRouter, "get", "/users/:id/consent-history", [], null, ({ id, actor }) =>
  consentHistory(id, actor),
);
ep(
  registryComRouter,
  "put",
  "/muted-categories",
  [],
  z.object({ muted: z.array(z.string()).max(12) }),
  ({ body, actor }) => setMutedCategories(actor.id, body.muted),
  200,
);
// COM009 / COM034 / COM010
ep(registryComRouter, "get", "/audiences", [], null, ({ actor }) => audiencesIMayUse(actor));
ep(
  registryComRouter,
  "post",
  "/group-messages",
  SENDERS,
  z.object({
    audience,
    title: z.string().max(120),
    body: z.string().max(4000),
    channels: chans.nullish(),
    priority: z.enum(["normal", "urgent"]).nullish(),
  }),
  ({ body, actor }) =>
    sendGroupMessage(actor, {
      audience: body.audience,
      title: body.title,
      body: body.body,
      channels: body.channels ?? undefined,
      priority: body.priority ?? undefined,
    }),
);
ep(registryComRouter, "get", "/bulk/pending", [...ADMIN, "DEPUTY_PRINCIPAL"], null, ({ actor }) =>
  pendingBulk(actor),
);
ep(registryComRouter, "get", "/bulk/mine", SENDERS, null, ({ actor }) => myBulkRequests(actor));
ep(
  registryComRouter,
  "post",
  "/bulk/:id/decide",
  [...ADMIN, "DEPUTY_PRINCIPAL"],
  z.object({ outcome: z.enum(["approved", "rejected"]), note: z.string().max(500).nullish() }),
  ({ id, body, actor }) => decideBulk(id, body.outcome, body.note ?? null, actor),
  200,
);
ep(
  registryComRouter,
  "post",
  "/bulk/:id/cancel",
  SENDERS,
  null,
  ({ id, actor }) => cancelBulk(id, actor),
  200,
);
ep(
  registryComRouter,
  "post",
  "/scheduled",
  SENDERS,
  z.object({
    audience,
    title: z.string().max(120),
    body: z.string().max(4000),
    channels: chans.nullish(),
    priority: z.enum(["normal", "urgent"]).nullish(),
    runAt: date,
  }),
  ({ body, actor }) =>
    scheduleNotification(actor, {
      audience: body.audience,
      title: body.title,
      body: body.body,
      channels: body.channels ?? undefined,
      priority: body.priority ?? undefined,
      runAt: body.runAt,
    }),
);
ep(registryComRouter, "get", "/scheduled", SENDERS, null, ({ actor, q }) =>
  myScheduled(actor, q("status") ?? "pending"),
);
ep(
  registryComRouter,
  "post",
  "/scheduled/:id/cancel",
  SENDERS,
  null,
  ({ id, actor }) => cancelScheduled(id, actor),
  200,
);
ep(registryComRouter, "post", "/scheduled/sweep", ADMIN, null, () => sweepScheduled(), 200);
// COM030 / COM032
ep(registryComRouter, "get", "/audit", READERS, null, ({ actor, q }) =>
  communicationAudit(actor, {
    action: q("action"),
    entityType: q("entityType"),
    entityId: q("entityId"),
    userId: q("userId"),
    from: q("from") ? new Date(q("from")!) : undefined,
    to: q("to") ? new Date(q("to")!) : undefined,
    limit: q("limit") ? Number(q("limit")) : undefined,
  }),
);
ep(registryComRouter, "get", "/audit/export", READERS, null, ({ actor, q }) =>
  auditCsv(actor, { action: q("action") }),
);
ep(registryComRouter, "get", "/users/:id/history", [], null, ({ id, actor }) =>
  personHistory(id, actor),
);
ep(registryComRouter, "post", "/escalations/sweep", ADMIN, null, () => sweepEscalations(), 200);
ep(registryComRouter, "get", "/escalations", READERS, null, () => escalationLog());
// COM012 / COM014 / COM015 / COM016 / COM017
ep(registryComRouter, "get", "/exams/upcoming", [], null, ({ actor }) => myUpcomingExams(actor.id));
ep(
  registryComRouter,
  "post",
  "/assessments/:id/remind",
  [...SENDERS],
  null,
  ({ id, actor }) => remindSittingNow(id, actor),
  200,
);
ep(
  registryComRouter,
  "post",
  "/live-reminders/sweep",
  ADMIN,
  null,
  () => sweepLiveClassReminders(),
  200,
);
ep(
  registryComRouter,
  "post",
  "/assessments/:id/feedback-available",
  [...SENDERS],
  z.object({ title: z.string().max(200) }),
  ({ id, body }) => announceFeedbackAvailable(id, body.title),
  200,
);
ep(
  registryComRouter,
  "post",
  "/feedback-release/sweep",
  ADMIN,
  null,
  () => sweepScheduledFeedback(),
  200,
);
ep(
  registryComRouter,
  "post",
  "/submissions/:id/grade-alert",
  [...SENDERS],
  null,
  ({ id }) => announceAssignmentGrade(id),
  200,
);
ep(
  registryComRouter,
  "post",
  "/lessons/:id/update-alert",
  [...SENDERS],
  z.object({ kind: z.enum(["published", "changed"]) }),
  ({ id, body }) => announceLessonUpdate(id, body.kind),
  200,
);
// COM028
ep(registryComRouter, "get", "/announcements/classify", SENDERS, null, ({ q }) =>
  Promise.resolve(classifyAnnouncement(q("title") ?? "", q("body") ?? "")),
);
ep(
  registryComRouter,
  "post",
  "/courses/:id/urgent-announcement",
  SENDERS,
  z.object({ title: z.string().max(100), content: z.string().max(4000) }),
  ({ id, body, actor }) => postUrgentAnnouncement(actor, { courseId: id, ...body }),
);
ep(
  registryComRouter,
  "put",
  "/announcements/:id/importance",
  SENDERS,
  z.object({ importance: z.enum(["normal", "urgent"]) }),
  ({ id, body, actor }) => setImportance(id, body.importance, actor),
  200,
);
ep(registryComRouter, "get", "/courses/:id/urgent", SENDERS, null, ({ id }) => urgentOnes(id));
