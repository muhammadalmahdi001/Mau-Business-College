// A40 APL — mounted at /api/registry-apl40. Appeal services: requests, evidence, deadlines, eligibility, case and reviewer assignment, conflict checks, confidentiality, notifications, reporting, retention and workflow configuration.
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import * as clarification from "../lib/grade-clarification-request-service.js";
import * as markingReview from "../lib/marking-review-request-service.js";
import * as evidence from "../lib/appeal-evidence-service.js";
import * as deadline from "../lib/appeal-deadline-service.js";
import * as eligibility from "../lib/appeal-eligibility-service.js";
import * as cases from "../lib/appeal-case-assignment-service.js";
import * as independent from "../lib/independent-reviewer-assignment-service.js";
import * as conflicts from "../lib/reviewer-conflict-check-service.js";
import * as notifyOutcome from "../lib/appeal-outcome-notification-service.js";
import * as confidentiality from "../lib/appeal-confidentiality-service.js";
import * as reporting from "../lib/appeal-reporting-service.js";
import * as retention from "../lib/appeal-retention-service.js";
import * as workflow from "../lib/appeal-workflow-config-service.js";
export const registryApl40Router = Router();
/* APL002 */
ep(
  registryApl40Router,
  "post",
  "/clarification",
  [],
  z.object({ assessmentId: z.string(), question: z.string() }),
  ({ actor, body }) => clarification.ask(actor, body),
);
ep(registryApl40Router, "get", "/clarification/mine", [], null, ({ actor }) =>
  clarification.mine(actor),
);
ep(
  registryApl40Router,
  "post",
  "/clarification/:id/answer",
  [],
  z.object({ text: z.string() }),
  async ({ actor, id, body }) => {
    const r = await clarification.answer(actor, id, body.text);
    return r;
  },
  200,
);
ep(
  registryApl40Router,
  "post",
  "/clarification/:id/escalate",
  [],
  z.object({ reason: z.string() }),
  ({ actor, id, body }) => clarification.escalate(actor, id, body.reason),
);
/* APL003 */
ep(
  registryApl40Router,
  "post",
  "/marking-review",
  [],
  z.object({
    assignmentId: z.string(),
    reason: z.string(),
    evidenceUrl: z.string().url().optional(),
  }),
  ({ actor, body }) => markingReview.request(actor, body),
);
ep(registryApl40Router, "get", "/marking-review/:id", [], null, ({ actor, id }) =>
  markingReview.status(actor, id),
);
/* APL006 */
ep(
  registryApl40Router,
  "post",
  "/evidence/:id",
  [],
  z.object({
    fileName: z.string(),
    url: z.string(),
    mimeType: z.string().optional(),
    size: z.number().int().optional(),
  }),
  ({ actor, id, body }) => evidence.attach(actor, id, body),
);
ep(registryApl40Router, "get", "/evidence/:id", [], null, ({ actor, id }) =>
  evidence.list(actor, id),
);
ep(
  registryApl40Router,
  "post",
  "/evidence/:id/remove",
  [],
  null,
  ({ actor, id }) => evidence.remove(actor, id),
  200,
);
/* APL007 + APL008 */
ep(registryApl40Router, "get", "/deadline/assessment/:id", [], null, ({ actor, id }) =>
  deadline.forAssessment(actor.id, id),
);
ep(registryApl40Router, "get", "/deadline/assignment/:id", [], null, ({ actor, id }) =>
  deadline.forAssignment(actor.id, id),
);
ep(registryApl40Router, "get", "/eligibility/assessment/:id", [], null, ({ actor, id }) =>
  eligibility.forAssessment(actor.id, id),
);
ep(registryApl40Router, "get", "/eligibility/assignment/:id", [], null, ({ actor, id }) =>
  eligibility.forAssignment(actor.id, id),
);
/* APL009 + APL010 + APL011 */
ep(
  registryApl40Router,
  "post",
  "/cases/:id/assign",
  [],
  z.object({ reviewerUserId: z.string() }),
  ({ actor, id, body }) => cases.assign(actor, id, body.reviewerUserId),
);
ep(registryApl40Router, "get", "/cases/mine", [], null, ({ actor }) => cases.mine(actor));
ep(registryApl40Router, "get", "/cases/:id", [], null, ({ actor, id }) =>
  cases.forAppeal(actor, id),
);
ep(registryApl40Router, "get", "/cases/:id/suggest", [], null, ({ actor, id }) =>
  independent.suggest(actor, id),
);
ep(registryApl40Router, "post", "/cases/:id/assign-independent", [], null, ({ actor, id }) =>
  independent.assignIndependent(actor, id),
);
ep(registryApl40Router, "get", "/cases/:id/conflicts/:reviewer", [], null, ({ actor, id, req }) =>
  conflicts.check(actor, id, String(req.params.reviewer)),
);
ep(registryApl40Router, "get", "/cases/:id/candidates", [], null, ({ actor, id }) =>
  conflicts.candidates(actor, id),
);
/* APL013 */
ep(
  registryApl40Router,
  "post",
  "/outcome/:id/notify",
  [],
  null,
  ({ id }) => notifyOutcome.notifyOutcome(id),
  200,
);
/* APL015 */
ep(
  registryApl40Router,
  "post",
  "/confidential/:id",
  [],
  z.object({ reason: z.string() }),
  ({ actor, id, body }) => confidentiality.mark(actor, id, body.reason),
  200,
);
ep(
  registryApl40Router,
  "post",
  "/confidential/:id/lift",
  [],
  null,
  ({ actor, id }) => confidentiality.lift(actor, id),
  200,
);
ep(registryApl40Router, "get", "/confidential", [], null, ({ actor }) =>
  confidentiality.flagged(actor),
);
/* APL018 */
ep(
  registryApl40Router,
  "post",
  "/report",
  [],
  z.object({ period: z.string().optional() }),
  ({ actor, body }) => reporting.generate(actor, body),
  200,
);
/* APL019 */
ep(registryApl40Router, "get", "/retention/plan", [], null, ({ actor }) => retention.plan(actor));
ep(
  registryApl40Router,
  "post",
  "/retention/enforce",
  [],
  z.object({ confirm: z.boolean() }),
  ({ actor, body }) => retention.enforce(actor, body.confirm),
  200,
);
/* APL020 */
ep(registryApl40Router, "get", "/workflow", [], null, ({ actor }) => workflow.active(actor));
ep(registryApl40Router, "get", "/workflow/history", [], null, ({ actor }) =>
  workflow.history(actor),
);
ep(
  registryApl40Router,
  "post",
  "/workflow",
  [],
  z.object({
    stages: z.array(z.object({ key: z.string(), label: z.string(), slaDays: z.number().int() })),
    note: z.string(),
  }),
  ({ actor, body }) => workflow.publish(actor, body.stages, body.note),
);
ep(
  registryApl40Router,
  "post",
  "/workflow/rollback",
  [],
  z.object({ version: z.number().int() }),
  ({ actor, body }) => workflow.rollback(actor, body.version),
  200,
);
