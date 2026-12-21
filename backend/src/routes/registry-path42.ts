// A42 PATH — mounted at /api/registry-path42. Unlock rules (prerequisite, sequential, completion, score, release, competency), optional/mandatory steps, remedial and enrichment paths, recommendations, goals, certificates, revisions, trainer assignment, analytics, diagnostics, RPL integration, referrals, accessibility options and export.
import { Router } from "express";
import { z } from "zod/v3";
import { ep, STAFF_ALL } from "./a33-route-kit.js";
import { sendTable, mustManagePath } from "../lib/a42-kit.js";
import * as prereq from "../lib/prerequisite-based-progression-service.js";
import * as seq from "../lib/sequential-lesson-progression-service.js";
import * as optional from "../lib/optional-activities-service.js";
import * as mandatory from "../lib/mandatory-activities-service.js";
import * as release from "../lib/conditional-content-release-service.js";
import * as completion from "../lib/completion-based-unlocking-service.js";
import * as score from "../lib/score-based-unlocking-service.js";
import * as comp from "../lib/competency-based-progression-service.js";
import * as remedial from "../lib/remedial-learning-path-service.js";
import * as enrich from "../lib/enrichment-learning-path-service.js";
import * as revise from "../lib/personalised-revision-recommendation-service.js";
import * as adaptive from "../lib/adaptive-practice-recommendation-service.js";
import * as altres from "../lib/alternative-resource-recommendation-service.js";
import * as goals from "../lib/learner-goal-selection-service.js";
import * as cert from "../lib/path-completion-certificate-service.js";
import * as rev from "../lib/path-revision-management-service.js";
import * as assign from "../lib/trainer-assigned-path-service.js";
import * as analytics from "../lib/path-analytics-service.js";
import * as diag from "../lib/prior-knowledge-diagnostic-service.js";
import * as rpl from "../lib/rpl-path-integration-service.js";
import * as referral from "../lib/path-support-referral-service.js";
import * as access from "../lib/path-accessibility-options-service.js";
import * as exp from "../lib/path-export-service.js";
export const registryPath42Router = Router();
const date = z
  .string()
  .datetime()
  .transform((v) => new Date(v));
const MGR = [
  "SUPER_ADMIN",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "REGISTRAR",
  "PROGRAMME_COORDINATOR",
  "DEPARTMENT_HEAD",
];
void mustManagePath;
/* PATH002-009 rules (managers) and the learner view of each */
ep(
  registryPath42Router,
  "put",
  "/steps/:id/prerequisites",
  MGR,
  z.object({ unitIds: z.array(z.string().max(40)).max(20) }),
  ({ actor, id, body }) => prereq.setPrerequisites(actor, id, body.unitIds),
  200,
);
ep(registryPath42Router, "get", "/paths/:id/prerequisites", [], null, ({ actor, id }) =>
  prereq.mine(actor, id),
);
ep(
  registryPath42Router,
  "put",
  "/courses/:id/sequential",
  ["TRAINER", ...MGR],
  z.object({ sequential: z.boolean() }),
  ({ actor, id, body }) => seq.setSequential(actor, id, body.sequential),
  200,
);
ep(registryPath42Router, "get", "/courses/:id/lesson-sequence", [], null, ({ actor, id }) =>
  seq.mine(actor, id),
);
ep(
  registryPath42Router,
  "put",
  "/steps/:id/optional",
  MGR,
  z.object({ optional: z.boolean() }),
  ({ actor, id, body }) => optional.setOptional(actor, id, body.optional),
  200,
);
ep(registryPath42Router, "get", "/paths/:id/optional", [], null, ({ actor, id }) =>
  optional.mine(actor, id),
);
ep(registryPath42Router, "get", "/paths/:id/mandatory", [], null, ({ actor, id }) =>
  mandatory.mine(actor, id),
);
ep(
  registryPath42Router,
  "put",
  "/paths/:id/steps/:stepId/release",
  MGR,
  z.object({
    releaseAt: date.nullable().optional(),
    releaseAfterStepId: z.string().max(40).nullable().optional(),
    releaseAfterDays: z.number().int().min(0).max(365).nullable().optional(),
    minAttendancePct: z.number().min(1).max(100).nullable().optional(),
  }),
  ({ actor, id, body, req }) => release.setRelease(actor, id, String(req.params.stepId), body),
  200,
);
ep(registryPath42Router, "get", "/paths/:id/release", [], null, ({ actor, id }) =>
  release.mine(actor, id),
);
ep(
  registryPath42Router,
  "put",
  "/paths/:id/steps/:stepId/completion-rule",
  MGR,
  z.object({
    mode: z.enum(["free", "sequential"]).optional(),
    requirePreviousComplete: z.boolean().optional(),
  }),
  ({ actor, id, body, req }) => completion.setRule(actor, id, String(req.params.stepId), body),
  200,
);
ep(registryPath42Router, "get", "/paths/:id/completion-unlocking", [], null, ({ actor, id }) =>
  completion.mine(actor, id),
);
ep(
  registryPath42Router,
  "put",
  "/paths/:id/steps/:stepId/score-gate",
  MGR,
  z.object({
    minScore: z.number().min(1).max(100).nullable(),
    scoreUnitId: z.string().max(40).nullable(),
  }),
  ({ actor, id, body, req }) =>
    score.setGate(actor, id, String(req.params.stepId), body.minScore, body.scoreUnitId),
  200,
);
ep(registryPath42Router, "get", "/paths/:id/score-gates", [], null, ({ actor, id }) =>
  score.mine(actor, id),
);
ep(
  registryPath42Router,
  "put",
  "/paths/:id/steps/:stepId/competency-gate",
  MGR,
  z.object({
    competencyIds: z.array(z.string().max(40)).max(10),
    minLevel: z.string().max(20).optional(),
  }),
  ({ actor, id, body, req }) =>
    comp.setGate(actor, id, String(req.params.stepId), body.competencyIds, body.minLevel),
  200,
);
ep(registryPath42Router, "get", "/paths/:id/competency-gates", [], null, ({ actor, id }) =>
  comp.mine(actor, id),
);
/* PATH010, PATH011, PATH019 */
ep(
  registryPath42Router,
  "put",
  "/paths/:id/remedial",
  MGR,
  z.object({ triggerUnitId: z.string().max(40), belowPct: z.number().min(1).max(100) }),
  ({ actor, id, body }) => remedial.configure(actor, id, body),
  200,
);
ep(registryPath42Router, "get", "/paths/:id/remedial/candidates", MGR, null, ({ actor, id }) =>
  remedial.candidates(actor, id),
);
ep(
  registryPath42Router,
  "put",
  "/paths/:id/enrichment",
  MGR,
  z.object({ triggerUnitId: z.string().max(40), atOrAbovePct: z.number().min(50).max(100) }),
  ({ actor, id, body }) => enrich.configure(actor, id, body),
  200,
);
ep(registryPath42Router, "get", "/enrichment/mine", [], null, ({ actor }) => enrich.mine(actor));
ep(
  registryPath42Router,
  "post",
  "/paths/:id/assign/:studentId",
  ["TRAINER", ...MGR],
  z.object({
    source: z.string().max(20).optional(),
    reason: z.string().max(300).optional(),
    dueAt: date.optional(),
  }),
  ({ actor, id, body, req }) => assign.assign(actor, id, String(req.params.studentId), body),
);
ep(
  registryPath42Router,
  "post",
  "/assignments/:id/withdraw",
  ["TRAINER", ...MGR],
  null,
  ({ actor, id }) => assign.withdraw(actor, id),
  200,
);
ep(registryPath42Router, "get", "/assignments/mine", [], null, ({ actor }) => assign.mine(actor));
ep(
  registryPath42Router,
  "get",
  "/students/:id/assignments",
  ["TRAINER", ...MGR],
  null,
  ({ actor, id }) => assign.forStudent(actor, id),
);
/* PATH012-015 */
ep(registryPath42Router, "get", "/recommendations/revision", [], null, ({ actor, q }) =>
  revise.forMe(actor, { pathId: q("pathId") }),
);
ep(
  registryPath42Router,
  "post",
  "/recommendations/:id/close",
  [],
  z.object({ status: z.enum(["done", "dismissed"]) }),
  ({ actor, id, body }) => revise.markDone(actor, id, body.status),
  200,
);
ep(registryPath42Router, "get", "/recommendations/practice", [], null, ({ actor, q }) =>
  adaptive.next(actor, q("skill") ?? "general"),
);
ep(registryPath42Router, "get", "/units/:id/alternative-resources", [], null, ({ actor, id }) =>
  altres.forUnit(actor, id),
);
ep(
  registryPath42Router,
  "post",
  "/goals",
  [],
  z.object({
    title: z.string().min(3).max(160),
    pathId: z.string().max(40).optional(),
    targetDate: date.optional(),
    targetUnitIds: z.array(z.string().max(40)).max(30).optional(),
  }),
  ({ actor, body }) => goals.create(actor, body),
);
ep(registryPath42Router, "get", "/goals", [], null, ({ actor }) => goals.mine(actor));
ep(
  registryPath42Router,
  "post",
  "/goals/:id/close",
  [],
  z.object({ status: z.enum(["achieved", "dropped"]) }),
  ({ actor, id, body }) => goals.close(actor, id, body.status),
  200,
);
/* PATH017 */
ep(
  registryPath42Router,
  "put",
  "/paths/:id/certificate",
  MGR,
  z.object({ awarded: z.boolean() }),
  ({ actor, id, body }) => cert.setAwarded(actor, id, body.awarded),
  200,
);
ep(
  registryPath42Router,
  "post",
  "/paths/:id/certificate/claim",
  [],
  null,
  ({ actor, id }) => cert.claim(actor, id),
  200,
);
ep(registryPath42Router, "get", "/certificates/mine", [], null, ({ actor }) => cert.mine(actor));
ep(
  registryPath42Router,
  "post",
  "/certificates/revoke",
  MGR,
  z.object({ code: z.string().max(40), reason: z.string().min(10).max(300) }),
  ({ actor, body }) => cert.revoke(actor, body.code, body.reason),
  200,
);
registryPath42Router.get("/certificates/verify/:code", async (req, res) => {
  try {
    res.json(await cert.verify(String(req.params.code)));
  } catch {
    res.status(500).json({ message: "Something went wrong on our side." });
  }
});
/* PATH018 */
ep(registryPath42Router, "get", "/paths/:id/revisions", [...STAFF_ALL], null, ({ actor, id }) =>
  rev.list(actor, id),
);
ep(
  registryPath42Router,
  "get",
  "/paths/:id/revisions/compare",
  [...STAFF_ALL],
  null,
  ({ actor, id, q }) =>
    rev.compare(actor, id, Number(q("from")), q("to") ? Number(q("to")) : undefined),
);
ep(
  registryPath42Router,
  "get",
  "/paths/:id/revisions/impact",
  [...STAFF_ALL],
  null,
  ({ actor, id, q }) => rev.impact(actor, id, Number(q("from"))),
);
ep(
  registryPath42Router,
  "post",
  "/paths/:id/revisions",
  MGR,
  z.object({ reason: z.string().min(5).max(300) }),
  ({ actor, id, body }) => rev.recordRevision(actor, id, body.reason),
);
ep(
  registryPath42Router,
  "post",
  "/paths/:id/revisions/:version/restore",
  MGR,
  null,
  ({ actor, id, req }) => rev.restoreOrder(actor, id, Number(req.params.version)),
  200,
);
/* PATH020, PATH025 */
ep(
  registryPath42Router,
  "get",
  "/paths/:id/analytics",
  [...STAFF_ALL],
  null,
  async ({ actor, id, q, res }) => {
    if (q("format")) {
      await sendTable(res, await analytics.asTable(actor, id), q("format"));
      return;
    }
    return analytics.report(actor, id);
  },
);
ep(
  registryPath42Router,
  "get",
  "/paths/:id/export",
  [...STAFF_ALL],
  null,
  async ({ actor, id, q, res }) => {
    const t =
      q("what") === "progress" ? await exp.progress(actor, id) : await exp.structure(actor, id);
    if (q("format")) {
      await sendTable(res, t, q("format"));
      return;
    }
    return t;
  },
);
/* PATH021 */
ep(
  registryPath42Router,
  "put",
  "/paths/:id/diagnostic",
  MGR,
  z.object({
    questions: z
      .array(
        z.object({
          id: z.string().min(1).max(30),
          unitId: z.string().max(40),
          prompt: z.string().min(3).max(400),
          options: z.array(z.string().min(1).max(200)).min(2).max(6),
          answer: z.number().int().min(0).max(5),
        }),
      )
      .min(1)
      .max(60),
    skipAtPct: z.number().optional(),
    fastTrackAtPct: z.number().optional(),
  }),
  ({ actor, id, body }) =>
    diag.setQuestions(actor, id, body.questions, body.skipAtPct, body.fastTrackAtPct),
  200,
);
ep(registryPath42Router, "get", "/paths/:id/diagnostic", [], null, ({ actor, id }) =>
  diag.forLearner(actor, id),
);
ep(
  registryPath42Router,
  "post",
  "/paths/:id/diagnostic",
  [],
  z.object({ answers: z.record(z.number().int()) }),
  ({ actor, id, body }) => diag.submit(actor, id, body.answers),
);
ep(
  registryPath42Router,
  "post",
  "/diagnostics/:id/confirm",
  MGR,
  null,
  ({ actor, id }) => diag.confirmSkips(actor, id),
  200,
);
/* PATH022 */
ep(registryPath42Router, "get", "/paths/:id/rpl", [], null, ({ actor, id }) => rpl.mine(actor, id));
ep(
  registryPath42Router,
  "get",
  "/paths/:id/rpl/:studentId",
  [...STAFF_ALL],
  null,
  ({ actor, id, req }) => rpl.forStudent(actor, id, String(req.params.studentId)),
);
/* PATH023 */
ep(registryPath42Router, "get", "/referrals", [...STAFF_ALL], null, ({ actor, q }) =>
  referral.list(actor, q("status") ?? "open"),
);
ep(
  registryPath42Router,
  "post",
  "/referrals/scan",
  [...STAFF_ALL],
  null,
  async () => referral.sweep(),
  200,
);
ep(
  registryPath42Router,
  "post",
  "/referrals/:id/handle",
  [...STAFF_ALL],
  z.object({ status: z.enum(["handled", "declined"]), note: z.string().max(200).optional() }),
  ({ actor, id, body }) => referral.handle(actor, id, body.status, body.note),
  200,
);
/* PATH024 */
ep(
  registryPath42Router,
  "put",
  "/paths/:id/access-options",
  MGR,
  z.record(z.unknown()),
  ({ actor, id, body }) => access.set(actor, id, body as Record<string, unknown>),
  200,
);
ep(registryPath42Router, "get", "/paths/:id/access-options", [], null, ({ actor, id }) =>
  access.effective(actor, id),
);
