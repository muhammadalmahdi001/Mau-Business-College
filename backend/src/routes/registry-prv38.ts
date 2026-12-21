// A38 PRV — mounted at /api/registry-prv38. Learner-facing privacy centre endpoints (notices, settings, sharing, deletion, withdrawal, AI choices, chat history) and the privacy team's tools.
import { Router } from "express";
import { z } from "zod/v3";
import { ep, date } from "./a33-route-kit.js";
import * as notice from "../lib/collection-notice-service.js";
import * as inventory from "../lib/data-inventory-report-service.js";
import * as settings from "../lib/student-privacy-setting-service.js";
import * as sharing from "../lib/data-sharing-grant-service.js";
import * as disclosure from "../lib/processor-disclosure-service.js";
import * as retention from "../lib/retention-enforcement-service.js";
import * as archival from "../lib/secure-archival-service.js";
import * as deletion from "../lib/deletion-request-service.js";
import * as withdrawal from "../lib/consent-withdrawal-service.js";
import * as processing from "../lib/processing-record-service.js";
import * as incidents from "../lib/privacy-incident-service.js";
import * as escalation from "../lib/breach-escalation-service.js";
import * as featureReview from "../lib/feature-privacy-review-service.js";
import * as ai from "../lib/ai-disclosure-service.js";
import * as chat from "../lib/ai-chat-retention-service.js";
import * as guardian from "../lib/guardian-access-service.js";
import * as examiner from "../lib/examiner-access-restriction-service.js";
import * as training from "../lib/privacy-training-service.js";
import * as auditReport from "../lib/privacy-audit-report-service.js";
export const registryPrv38Router = Router();
const R = registryPrv38Router,
  strs = z.array(z.string().max(120)).max(60);
/* PRV002 / PRV003 */
ep(registryPrv38Router, "get", "/notices", [], null, () => notice.published());
ep(registryPrv38Router, "get", "/notices/:id", [], null, ({ id }) => notice.forForm(id));
ep(
  registryPrv38Router,
  "post",
  "/notices",
  [],
  z.object({
    formKey: z.string(),
    title: z.string(),
    fields: strs,
    publish: z.boolean().optional(),
  }),
  ({ actor, body }) => notice.save(actor, body),
  200,
);
ep(registryPrv38Router, "get", "/notices-unmapped", [], null, ({ actor }) =>
  notice.unnoticedFields(actor),
);
ep(registryPrv38Router, "get", "/inventory", [], null, ({ actor }) => inventory.report(actor));
ep(
  registryPrv38Router,
  "post",
  "/inventory/review",
  [],
  z.object({ model: z.string() }),
  ({ actor, body }) => inventory.reviewModel(actor, body.model),
  200,
);
ep(registryPrv38Router, "get", "/inventory.csv", [], null, async ({ actor, res }) => {
  const t = await inventory.csv(actor);
  res.type("text/csv").send(t);
  return undefined;
});
/* PRV007 / PRV008 / PRV009 */
ep(registryPrv38Router, "get", "/settings", [], null, ({ actor }) => settings.mine(actor.id));
ep(
  registryPrv38Router,
  "post",
  "/settings",
  [],
  z.object({
    showInDirectory: z.boolean().optional(),
    shareWithGuardian: z.boolean().optional(),
    shareWithEmployers: z.boolean().optional(),
    allowAnalytics: z.boolean().optional(),
    allowMarketing: z.boolean().optional(),
  }),
  ({ actor, body }) => settings.save(actor.id, body),
  200,
);
ep(registryPrv38Router, "get", "/sharing", [], null, ({ actor }) => sharing.mine(actor.id));
ep(
  registryPrv38Router,
  "post",
  "/sharing",
  [],
  z.object({
    recipientType: z.string(),
    recipientRef: z.string().max(200),
    categories: strs,
    purpose: z.string().max(300),
    days: z.number().int(),
  }),
  ({ actor, body }) => sharing.grant(actor.id, body),
);
ep(
  registryPrv38Router,
  "post",
  "/sharing/:id/revoke",
  [],
  null,
  ({ actor, id }) => sharing.revoke(actor.id, id),
  200,
);
ep(registryPrv38Router, "get", "/processors", [], null, () => disclosure.publicList());
ep(registryPrv38Router, "get", "/processors/gaps", [], null, ({ actor }) => disclosure.gaps(actor));
/* PRV011 / PRV012 */
ep(
  registryPrv38Router,
  "post",
  "/retention/seed",
  [],
  null,
  ({ actor }) => retention.seed(actor),
  200,
);
ep(registryPrv38Router, "get", "/retention/status", [], null, ({ actor }) =>
  retention.status(actor),
);
ep(
  registryPrv38Router,
  "post",
  "/retention/run",
  [],
  z.object({ dryRun: z.boolean().default(true) }),
  ({ actor, body }) => retention.enforceNow(actor, body.dryRun),
  200,
);
ep(
  registryPrv38Router,
  "post",
  "/archives",
  [],
  z.object({ recordClass: z.string(), recordId: z.string(), retainYears: z.number().int() }),
  ({ actor, body }) => archival.archive(actor, body.recordClass, body.recordId, body.retainYears),
);
ep(registryPrv38Router, "get", "/archives", [], null, ({ actor, q }) =>
  archival.list(actor, q("recordClass")),
);
ep(
  registryPrv38Router,
  "post",
  "/archives/:id/open",
  [],
  z.object({ reason: z.string() }),
  ({ actor, id, body }) => archival.open(actor, id, body.reason),
  200,
);
ep(registryPrv38Router, "get", "/archives/:id/verify", [], null, ({ actor, id }) =>
  archival.verify(actor, id),
);
/* PRV013 / PRV017 */
ep(
  registryPrv38Router,
  "post",
  "/deletion",
  [],
  z.object({ scopes: strs, reason: z.string().max(500) }),
  ({ actor, body }) => deletion.request(actor.id, body.scopes, body.reason),
);
ep(registryPrv38Router, "get", "/deletion/mine", [], null, ({ actor }) => deletion.mine(actor.id));
ep(
  registryPrv38Router,
  "post",
  "/deletion/:id/withdraw",
  [],
  null,
  ({ actor, id }) => deletion.withdraw(actor.id, id),
  200,
);
ep(registryPrv38Router, "get", "/deletion/queue", [], null, ({ actor }) => deletion.queue(actor));
ep(
  registryPrv38Router,
  "post",
  "/deletion/:id/decide",
  [],
  z.object({ approve: z.boolean(), note: z.string().max(500).default("") }),
  ({ actor, id, body }) => deletion.decide(actor, id, body.approve, body.note),
  200,
);
ep(
  registryPrv38Router,
  "post",
  "/deletion/:id/execute",
  [],
  null,
  ({ actor, id }) => deletion.execute(actor, id),
  200,
);
ep(
  registryPrv38Router,
  "post",
  "/consent/withdraw",
  [],
  z.object({ category: z.string(), userId: z.string().optional() }),
  ({ actor, body }) => withdrawal.withdraw(actor, body.userId ?? actor.id, body.category),
);
ep(registryPrv38Router, "get", "/consent/withdrawals", [], null, ({ actor, q }) =>
  withdrawal.history(actor, q("userId") ?? actor.id),
);
/* PRV018 */
ep(registryPrv38Router, "get", "/processing", [], null, ({ actor }) => processing.register(actor));
ep(
  registryPrv38Router,
  "post",
  "/processing",
  [],
  z.object({
    name: z.string(),
    purpose: z.string(),
    legalBasis: z.string(),
    dataCategories: strs,
    dataSubjects: strs,
    recipients: strs,
    retention: z.string(),
    transfers: z.string().optional(),
  }),
  ({ actor, body }) => processing.save(actor, body),
  200,
);
ep(
  registryPrv38Router,
  "post",
  "/processing/:id/review",
  [],
  null,
  ({ actor, id }) => processing.review(actor, id),
  200,
);
/* PRV019 / PRV020 */
ep(
  registryPrv38Router,
  "post",
  "/incidents",
  [],
  z.object({
    title: z.string(),
    severity: z.string(),
    description: z.string(),
    discoveredAt: date,
    affectedCount: z.number().int().optional(),
    dataCategories: strs.optional(),
    containment: z.string().optional(),
  }),
  ({ actor, body }) => incidents.log(actor, body),
);
ep(registryPrv38Router, "get", "/incidents", [], null, ({ actor, q }) =>
  incidents.register(actor, q("status")),
);
ep(registryPrv38Router, "get", "/incidents/mine", [], null, ({ actor }) => incidents.mine(actor));
ep(
  registryPrv38Router,
  "post",
  "/incidents/:id/note",
  [],
  z.object({ text: z.string() }),
  ({ actor, id, body }) => incidents.note(actor, id, body.text),
  200,
);
ep(
  registryPrv38Router,
  "post",
  "/incidents/:id/move",
  [],
  z.object({ to: z.string(), text: z.string().default("") }),
  ({ actor, id, body }) => incidents.move(actor, id, body.to, body.text),
  200,
);
ep(
  registryPrv38Router,
  "post",
  "/incidents/:id/escalate",
  [],
  z.object({ specialCategory: z.boolean().optional() }),
  ({ actor, id, body }) => escalation.escalate(actor, id, body),
);
ep(registryPrv38Router, "get", "/incidents-overdue", [], null, ({ actor }) =>
  escalation.overdue(actor),
);
/* PRV021 / PRV022 / PRV023 */
ep(
  registryPrv38Router,
  "post",
  "/feature-reviews",
  [],
  z.object({
    featureCode: z.string(),
    collectsPersonalData: z.boolean(),
    summary: z.string(),
    assessmentId: z.string().optional(),
  }),
  ({ actor, body }) => featureReview.request(actor, body),
);
ep(
  registryPrv38Router,
  "post",
  "/feature-reviews/:id/decide",
  [],
  z.object({ to: z.string(), note: z.string().default("") }),
  ({ actor, id, body }) => featureReview.decide(actor, id, body.to, body.note),
  200,
);
ep(
  registryPrv38Router,
  "post",
  "/feature-reviews/:id/reopen",
  [],
  null,
  ({ actor, id }) => featureReview.reopen(actor, id),
  200,
);
ep(registryPrv38Router, "get", "/feature-reviews/pending", [], null, ({ actor }) =>
  featureReview.pending(actor),
);
ep(registryPrv38Router, "get", "/feature-reviews/coverage", [], null, ({ actor }) =>
  featureReview.coverage(actor),
);
ep(registryPrv38Router, "get", "/ai", [], null, ({ actor }) => ai.published(actor.id));
ep(
  registryPrv38Router,
  "post",
  "/ai",
  [],
  z.object({
    feature: z.string(),
    provider: z.string(),
    dataSent: strs,
    retention: z.string(),
    optOutAllowed: z.boolean(),
    publish: z.boolean().optional(),
  }),
  ({ actor, body }) => ai.save(actor, body),
  200,
);
ep(
  registryPrv38Router,
  "post",
  "/ai/:id/opt-out",
  [],
  null,
  ({ actor, id }) => ai.optOut(actor.id, id),
  200,
);
ep(
  registryPrv38Router,
  "post",
  "/ai/:id/opt-in",
  [],
  null,
  ({ actor, id }) => ai.optIn(actor.id, id),
  200,
);
ep(registryPrv38Router, "get", "/chat-retention", [], null, ({ actor }) => chat.status(actor));
ep(
  registryPrv38Router,
  "post",
  "/chat-retention",
  [],
  z.object({ days: z.number().int() }),
  ({ actor, body }) => chat.setDays(actor, body.days),
  200,
);
ep(
  registryPrv38Router,
  "post",
  "/chat-retention/sweep",
  [],
  z.object({ dryRun: z.boolean().default(true) }),
  ({ actor, body }) => chat.sweep(actor, body.dryRun),
  200,
);
ep(
  registryPrv38Router,
  "post",
  "/chat-history/delete",
  [],
  null,
  ({ actor }) => chat.deleteMine(actor.id),
  200,
);
/* PRV026 / PRV027 */
ep(
  registryPrv38Router,
  "post",
  "/guardians",
  [],
  z.object({
    studentUserId: z.string(),
    guardianUserId: z.string(),
    relationship: z.string(),
    scopes: strs,
    days: z.number().int(),
  }),
  ({ actor, body }) => guardian.link(actor, body),
);
ep(
  registryPrv38Router,
  "post",
  "/guardians/:id/verify",
  [],
  null,
  ({ actor, id }) => guardian.verify(actor, id),
  200,
);
ep(
  registryPrv38Router,
  "post",
  "/guardians/:id/revoke",
  [],
  null,
  ({ actor, id }) => guardian.revoke(actor, id),
  200,
);
ep(registryPrv38Router, "get", "/guardians/mine", [], null, ({ actor }) =>
  guardian.forLearner(actor.id),
);
ep(registryPrv38Router, "get", "/guardians/for-guardian", [], null, ({ actor }) =>
  guardian.forGuardian(actor.id),
);
ep(
  registryPrv38Router,
  "post",
  "/examiner-restrictions",
  [],
  z.object({
    examinerUserId: z.string(),
    courseId: z.string().optional(),
    categories: strs,
    anonymise: z.boolean(),
    days: z.number().int(),
  }),
  ({ actor, body }) => examiner.set(actor, body),
);
ep(registryPrv38Router, "get", "/examiner-restrictions", [], null, ({ actor, q }) =>
  examiner.list(actor, q("examinerUserId")),
);
ep(
  registryPrv38Router,
  "post",
  "/examiner-restrictions/:id/revoke",
  [],
  null,
  ({ actor, id }) => examiner.revoke(actor, id),
  200,
);
/* PRV029 / PRV030 */
ep(
  registryPrv38Router,
  "post",
  "/training",
  [],
  z.object({
    code: z.string(),
    title: z.string(),
    requiredRoles: strs,
    dueDays: z.number().int(),
    newVersion: z.boolean().optional(),
    active: z.boolean().optional(),
  }),
  ({ actor, body }) => training.define(actor, body),
  200,
);
ep(registryPrv38Router, "get", "/training/mine", [], null, ({ actor }) => training.mine(actor));
ep(
  registryPrv38Router,
  "post",
  "/training/:id/acknowledge",
  [],
  null,
  ({ actor, id }) => training.acknowledge(actor, id),
  200,
);
ep(registryPrv38Router, "get", "/training/compliance", [], null, ({ actor }) =>
  training.compliance(actor),
);
ep(
  registryPrv38Router,
  "post",
  "/training/remind",
  [],
  null,
  ({ actor }) => training.remind(actor),
  200,
);
ep(
  registryPrv38Router,
  "post",
  "/audit-reports",
  [],
  z.object({ periodDays: z.number().int().default(365) }),
  ({ actor, body }) => auditReport.generate(actor, body.periodDays),
);
ep(registryPrv38Router, "get", "/audit-reports", [], null, ({ actor }) =>
  auditReport.history(actor),
);
ep(registryPrv38Router, "get", "/audit-reports/:id", [], null, ({ actor, id }) =>
  auditReport.get(actor, id),
);
