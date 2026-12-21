// A37 SUP — mounted at /api/registry-sup37. Thin wrappers over the SUP services; the file upload itself uses the normal media endpoint.
import { Router } from "express";
import { z } from "zod/v3";
import { ep, date } from "./a33-route-kit.js";
import {
  list as listRules,
  preview as previewRoute,
  remove as removeRule,
  saveRule,
} from "../lib/support-routing-service.js";
import { history, transcript } from "../lib/ticket-conversation-service.js";
import {
  attach,
  downloadRef,
  list as listAttach,
  remove as removeAttach,
} from "../lib/ticket-attachment-service.js";
import {
  followUps,
  markFollowedUp,
  mine as myFeedback,
  submit as submitFeedback,
  summary as feedbackSummary,
} from "../lib/support-feedback-service.js";
import {
  candidates as faqCandidates,
  grouped as faqGrouped,
  listAll as faqAll,
  rate as rateFaq,
  remove as removeFaq,
  save as saveFaq,
  search as searchFaq,
} from "../lib/faq-service.js";
import {
  abandon,
  allFlows,
  answer as tsAnswer,
  flows as tsFlows,
  saveFlow,
  start as tsStart,
  stats as tsStats,
} from "../lib/troubleshooting-service.js";
import {
  close as closeChat,
  open as openChat,
  say as sayChat,
  transcript as chatTranscript,
} from "../lib/support-chatbot-service.js";
import { handOverRequest, queue as chatQueue } from "../lib/chat-escalation-service.js";
import {
  check as checkDuplicates,
  decide as decideDuplicate,
  suggestions as duplicateSuggestions,
} from "../lib/duplicate-ticket-service.js";
import {
  setConfidential,
  status as privacyStatus,
  suggest as privacySuggest,
} from "../lib/ticket-privacy-service.js";
import * as appt from "../lib/appointment-request-service.js";
import {
  setPolicy as setAttachmentPolicy,
  status as attachmentRetentionStatus,
  sweep as attachmentSweep,
} from "../lib/attachment-retention-service.js";
import {
  csv as analyticsCsv,
  overview as analyticsOverview,
} from "../lib/support-analytics-service.js";
export const registrySup37Router = Router();
const node = z.object({
  id: z.string().max(30),
  type: z.enum(["question", "answer", "escalate"]),
  text: z.string().max(1000),
  options: z.array(z.object({ label: z.string().max(100), next: z.string().max(30) })).optional(),
});
/* SUP005 */
ep(registrySup37Router, "get", "/routing", [], null, ({ actor }) => listRules(actor));
ep(
  registrySup37Router,
  "post",
  "/routing",
  [],
  z.object({
    id: z.string().optional(),
    category: z.string(),
    keywords: z.array(z.string()).default([]),
    teamRole: z.string(),
    assigneeUserId: z.string().optional(),
    priorityBoost: z.boolean().optional(),
    order: z.number().int().optional(),
    active: z.boolean().optional(),
  }),
  ({ actor, body }) => saveRule(actor, body),
  200,
);
ep(registrySup37Router, "delete", "/routing/:id", [], null, ({ actor, id }) =>
  removeRule(actor, id),
);
ep(
  registrySup37Router,
  "post",
  "/routing/preview",
  [],
  z.object({ category: z.string(), subject: z.string(), body: z.string() }),
  ({ actor, body }) => previewRoute(actor, body),
  200,
);
/* SUP008 / SUP009 */
ep(registrySup37Router, "get", "/tickets/:id/history", [], null, ({ actor, id, q }) =>
  history(actor, id, { q: q("q"), after: q("after") ?? null, size: Number(q("size") ?? 50) }),
);
ep(registrySup37Router, "get", "/tickets/:id/transcript", [], null, ({ actor, id }) =>
  transcript(actor, id),
);
ep(registrySup37Router, "get", "/tickets/:id/attachments", [], null, ({ actor, id }) =>
  listAttach(actor, id),
);
ep(
  registrySup37Router,
  "post",
  "/tickets/:id/attachments",
  [],
  z.object({ assetId: z.string(), messageId: z.string().optional() }),
  ({ actor, id, body }) => attach(actor, id, body.assetId, body.messageId),
);
ep(registrySup37Router, "get", "/attachments/:id/download", [], null, ({ actor, id }) =>
  downloadRef(actor, id),
);
ep(registrySup37Router, "delete", "/attachments/:id", [], null, ({ actor, id }) =>
  removeAttach(actor, id),
);
/* SUP016 */
ep(
  registrySup37Router,
  "post",
  "/feedback",
  [],
  z.object({
    channel: z.string(),
    refId: z.string().optional(),
    score: z.number().int(),
    comment: z.string().max(1000).optional(),
  }),
  ({ actor, body }) => submitFeedback(actor, body),
);
ep(registrySup37Router, "get", "/feedback/mine", [], null, ({ actor }) => myFeedback(actor));
ep(registrySup37Router, "get", "/feedback/follow-ups", [], null, ({ actor }) => followUps(actor));
ep(
  registrySup37Router,
  "post",
  "/feedback/:id/followed-up",
  [],
  null,
  ({ actor, id }) => markFollowedUp(actor, id),
  200,
);
ep(registrySup37Router, "get", "/feedback/summary", [], null, ({ actor, q }) =>
  feedbackSummary(actor, Number(q("days") ?? 90)),
);
/* SUP023 */
ep(registrySup37Router, "get", "/faq", [], null, ({ q }) =>
  q("q") ? searchFaq(q("q")!, q("category")) : faqGrouped(),
);
ep(
  registrySup37Router,
  "post",
  "/faq/:id/rate",
  [],
  z.object({ helpful: z.boolean() }),
  ({ id, body }) => rateFaq(id, body.helpful),
  200,
);
ep(registrySup37Router, "get", "/faq/manage", [], null, ({ actor }) => faqAll(actor));
ep(registrySup37Router, "get", "/faq/candidates", [], null, ({ actor }) => faqCandidates(actor));
ep(
  registrySup37Router,
  "post",
  "/faq",
  [],
  z.object({
    id: z.string().optional(),
    question: z.string(),
    answer: z.string(),
    category: z.string(),
    pinned: z.boolean().optional(),
    published: z.boolean().optional(),
    sortOrder: z.number().int().optional(),
  }),
  ({ actor, body }) => saveFaq(actor, body),
  200,
);
ep(registrySup37Router, "delete", "/faq/:id", [], null, ({ actor, id }) => removeFaq(actor, id));
/* SUP024 */
ep(registrySup37Router, "get", "/guides", [], null, () => tsFlows());
ep(registrySup37Router, "get", "/guides/manage", [], null, ({ actor }) => allFlows(actor));
ep(registrySup37Router, "get", "/guides/stats", [], null, ({ actor }) => tsStats(actor));
ep(
  registrySup37Router,
  "post",
  "/guides",
  [],
  z.object({
    slug: z.string(),
    title: z.string(),
    category: z.string().default("technical"),
    startId: z.string(),
    nodes: z.array(node),
    published: z.boolean().optional(),
  }),
  ({ actor, body }) => saveFlow(actor, body),
  200,
);
ep(
  registrySup37Router,
  "post",
  "/guides/:id/start",
  [],
  null,
  ({ actor, id }) => tsStart(actor, id),
  200,
);
ep(
  registrySup37Router,
  "post",
  "/guides/runs/:id/answer",
  [],
  z.object({ choice: z.number().int().min(0).max(5) }),
  ({ actor, id, body }) => tsAnswer(actor, id, body.choice),
  200,
);
ep(
  registrySup37Router,
  "post",
  "/guides/runs/:id/abandon",
  [],
  null,
  ({ actor, id }) => abandon(actor, id),
  200,
);
/* SUP025 / SUP026 */
ep(registrySup37Router, "post", "/chat", [], null, ({ actor }) => openChat(actor), 201);
ep(
  registrySup37Router,
  "post",
  "/chat/:id/say",
  [],
  z.object({ text: z.string().max(600) }),
  ({ actor, id, body }) => sayChat(actor, id, body.text),
  200,
);
ep(registrySup37Router, "get", "/chat/:id", [], null, ({ actor, id }) => chatTranscript(actor, id));
ep(
  registrySup37Router,
  "post",
  "/chat/:id/human",
  [],
  null,
  ({ actor, id }) => handOverRequest(actor, id),
  200,
);
ep(
  registrySup37Router,
  "post",
  "/chat/:id/close",
  [],
  null,
  ({ actor, id }) => closeChat(actor, id),
  200,
);
ep(registrySup37Router, "get", "/chat-queue", [], null, ({ actor }) => chatQueue(actor));
/* SUP028 / SUP029 */
ep(
  registrySup37Router,
  "post",
  "/duplicates/check",
  [],
  z.object({
    subject: z.string(),
    body: z.string().default(""),
    category: z.string().default("other"),
    courseId: z.string().optional(),
  }),
  ({ actor, body }) => checkDuplicates(actor, body),
  200,
);
ep(registrySup37Router, "get", "/duplicates", [], null, ({ actor }) => duplicateSuggestions(actor));
ep(
  registrySup37Router,
  "post",
  "/duplicates/:id/decide",
  [],
  z.object({ merge: z.boolean() }),
  ({ actor, id, body }) => decideDuplicate(actor, id, body.merge),
  200,
);
ep(registrySup37Router, "get", "/tickets/:id/privacy", [], null, ({ actor, id }) =>
  privacyStatus(actor, id),
);
ep(
  registrySup37Router,
  "post",
  "/tickets/:id/privacy",
  [],
  z.object({
    confidential: z.boolean(),
    allowedUserIds: z.array(z.string()).default([]),
    reason: z.string().default(""),
  }),
  ({ actor, id, body }) => setConfidential(actor, id, body),
  200,
);
ep(
  registrySup37Router,
  "post",
  "/privacy/suggest",
  [],
  z.object({
    category: z.string().default("other"),
    subject: z.string(),
    body: z.string().default(""),
  }),
  ({ body }) => Promise.resolve(privacySuggest(body.category, body.subject, body.body)),
  200,
);
/* SUP031 */
ep(
  registrySup37Router,
  "post",
  "/appointments",
  [],
  z.object({ topic: z.string(), reason: z.string(), options: z.array(date).min(1).max(3) }),
  ({ actor, body }) => appt.request(actor, body),
);
ep(registrySup37Router, "get", "/appointments/mine", [], null, ({ actor }) => appt.mine(actor));
ep(registrySup37Router, "get", "/appointments/queue", [], null, ({ actor }) => appt.queue(actor));
ep(
  registrySup37Router,
  "post",
  "/appointments/:id/offer",
  [],
  z.object({
    startsAt: date,
    endsAt: date,
    location: z.string().default("Student services"),
    confirmNow: z.boolean().optional(),
  }),
  ({ actor, id, body }) => appt.offer(actor, id, body),
  200,
);
ep(
  registrySup37Router,
  "post",
  "/appointments/:id/respond",
  [],
  z.object({ accept: z.boolean() }),
  ({ actor, id, body }) => appt.respond(actor, id, body.accept),
  200,
);
ep(
  registrySup37Router,
  "post",
  "/appointments/:id/decline",
  [],
  z.object({ note: z.string() }),
  ({ actor, id, body }) => appt.decline(actor, id, body.note),
  200,
);
ep(
  registrySup37Router,
  "post",
  "/appointments/:id/conclude",
  [],
  z.object({ outcome: z.enum(["completed", "no_show"]) }),
  ({ actor, id, body }) => appt.conclude(actor, id, body.outcome),
  200,
);
ep(
  registrySup37Router,
  "post",
  "/appointments/:id/cancel",
  [],
  null,
  ({ actor, id }) => appt.cancel(actor, id),
  200,
);
/* SUP034 / SUP035 */
ep(registrySup37Router, "get", "/attachment-retention", [], null, ({ actor }) =>
  attachmentRetentionStatus(actor),
);
ep(
  registrySup37Router,
  "post",
  "/attachment-retention",
  [],
  z.object({ normalDays: z.number().int(), confidentialDays: z.number().int() }),
  ({ actor, body }) => setAttachmentPolicy(actor, body.normalDays, body.confidentialDays),
  200,
);
ep(
  registrySup37Router,
  "post",
  "/attachment-retention/sweep",
  ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR"],
  z.object({ dryRun: z.boolean().default(true) }),
  ({ body }) => attachmentSweep(new Date(), body.dryRun),
  200,
);
ep(registrySup37Router, "get", "/analytics", [], null, ({ actor, q }) =>
  analyticsOverview(actor, Number(q("days") ?? 30)),
);
ep(registrySup37Router, "get", "/analytics.csv", [], null, async ({ actor, q, res }) => {
  const body = await analyticsCsv(actor, Number(q("days") ?? 30));
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.status(200).send(body);
  return undefined;
});
