// A41 REL — mounted at /api/registry-rel41. Release versioning, notes and approval; test/staging deployment; secrets; migrations; smoke tests; rollback plans; audit chain; staged feature rollout; maintenance windows and downtime notices; dependency updates; production incident rollback.
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import * as versioning from "../lib/release-versioning-service.js";
import * as notes from "../lib/release-notes-service.js";
import * as approval from "../lib/release-approval-workflow-service.js";
import * as secrets from "../lib/environment-secret-register-service.js";
import * as migrations from "../lib/database-migration-deployment-service.js";
import * as testEnv from "../lib/testing-environment-deployment-service.js";
import * as stagingEnv from "../lib/staging-environment-deployment-service.js";
import * as smoke from "../lib/post-deployment-smoke-test-service.js";
import * as rollback from "../lib/rollback-procedure-service.js";
import * as audit from "../lib/deployment-audit-record-service.js";
import * as rollout from "../lib/feature-rollout-control-service.js";
import * as maintenance from "../lib/maintenance-window-management-service.js";
import * as downtime from "../lib/downtime-notification-service.js";
import * as deps from "../lib/dependency-update-management-service.js";
import * as incident from "../lib/production-incident-rollback-service.js";
export const registryRel41Router = Router();
const n = (v?: string) => (v ? Number(v) : undefined),
  env = z.enum(["test", "staging", "production"]);
/* REL008 versioning */
ep(registryRel41Router, "get", "/releases", [], null, ({ actor }) => versioning.list(actor));
ep(registryRel41Router, "get", "/releases/suggest", [], null, ({ actor }) =>
  versioning.suggest(actor),
);
ep(
  registryRel41Router,
  "post",
  "/releases",
  [],
  z.object({
    version: z.string(),
    channel: z.string().optional(),
    summary: z.string(),
    commitSha: z.string().optional(),
    migrationNames: z.array(z.string()).optional(),
  }),
  ({ actor, body }) => versioning.create(actor, body),
);
ep(registryRel41Router, "get", "/releases/:id", [], null, ({ actor, id }) =>
  versioning.get(actor, id),
);
/* REL009 notes */
ep(
  registryRel41Router,
  "post",
  "/releases/:id/notes",
  [],
  z.object({ category: z.string(), text: z.string(), audience: z.string().optional() }),
  ({ actor, id, body }) => notes.add(actor, id, body),
);
ep(
  registryRel41Router,
  "post",
  "/release-notes/:id/remove",
  [],
  null,
  ({ actor, id }) => notes.remove(actor, id),
  200,
);
ep(registryRel41Router, "get", "/releases/:id/notes", [], null, ({ actor, id, q }) =>
  notes.render(actor, id, q("audience") === "public" ? "public" : "staff"),
);
ep(registryRel41Router, "get", "/release-notes/public", [], null, () => notes.publicList());
/* REL018 approval */
ep(
  registryRel41Router,
  "post",
  "/releases/:id/submit",
  [],
  null,
  ({ actor, id }) => approval.submit(actor, id),
  200,
);
ep(
  registryRel41Router,
  "post",
  "/releases/:id/decide",
  [],
  z.object({ decision: z.enum(["approve", "reject"]), comment: z.string().optional() }),
  ({ actor, id, body }) => approval.decide(actor, id, body.decision, body.comment),
  200,
);
ep(registryRel41Router, "get", "/releases/:id/approval", [], null, ({ id }) => approval.status(id));
ep(
  registryRel41Router,
  "post",
  "/releases/:id/rework",
  [],
  null,
  ({ actor, id }) => approval.rework(actor, id),
  200,
);
ep(registryRel41Router, "get", "/approvals/waiting", [], null, ({ actor }) =>
  approval.waiting(actor),
);
/* REL005 secrets */
ep(
  registryRel41Router,
  "post",
  "/secrets",
  [],
  z.object({
    environment: env,
    keyName: z.string(),
    required: z.boolean().optional(),
    value: z.string().optional(),
  }),
  ({ actor, body }) => secrets.register(actor, body),
);
ep(
  registryRel41Router,
  "post",
  "/secrets/rotate",
  [],
  z.object({ environment: env, keyName: z.string(), value: z.string() }),
  ({ actor, body }) => secrets.rotate(actor, body.environment, body.keyName, body.value),
  200,
);
ep(registryRel41Router, "get", "/secrets/check", [], null, ({ actor, q }) =>
  secrets.check(actor, q("environment") ?? "production"),
);
ep(registryRel41Router, "get", "/secrets/drift", [], null, ({ actor, q }) =>
  secrets.drift(actor, q("a") ?? "staging", q("b") ?? "production"),
);
/* REL007 migrations */
ep(registryRel41Router, "get", "/migrations/plan", [], null, ({ actor }) => migrations.plan(actor));
ep(
  registryRel41Router,
  "post",
  "/migrations/run",
  [],
  z.object({
    environment: env,
    releaseId: z.string().optional(),
    dryRun: z.boolean().optional(),
    acknowledge: z.array(z.string()).optional(),
  }),
  ({ actor, body }) => migrations.run(actor, body),
  200,
);
ep(registryRel41Router, "get", "/migrations/history", [], null, ({ actor }) =>
  migrations.history(actor),
);
/* REL002 / REL003 environments */
ep(
  registryRel41Router,
  "post",
  "/deploy/test",
  [],
  z.object({ releaseId: z.string(), note: z.string().optional() }),
  ({ actor, body }) => testEnv.request(actor, body.releaseId, body.note),
);
ep(
  registryRel41Router,
  "post",
  "/deploy/test/:id/finish",
  [],
  z.object({ outcome: z.enum(["succeeded", "failed"]), note: z.string().optional() }),
  ({ actor, id, body }) => testEnv.finish(actor, id, body.outcome, body.note),
  200,
);
ep(registryRel41Router, "get", "/deploy/test", [], null, ({ actor }) => testEnv.history(actor));
ep(
  registryRel41Router,
  "post",
  "/deploy/staging",
  [],
  z.object({ releaseId: z.string(), note: z.string().optional() }),
  ({ actor, body }) => stagingEnv.request(actor, body.releaseId, body.note),
);
ep(
  registryRel41Router,
  "post",
  "/deploy/staging/:id/finish",
  [],
  z.object({ outcome: z.enum(["succeeded", "failed"]), note: z.string().optional() }),
  ({ actor, id, body }) => stagingEnv.finish(actor, id, body.outcome, body.note),
  200,
);
ep(registryRel41Router, "get", "/deploy/staging", [], null, ({ actor }) =>
  stagingEnv.history(actor),
);
/* REL012 smoke tests */
ep(
  registryRel41Router,
  "post",
  "/smoke/run",
  [],
  z.object({
    environment: env,
    releaseId: z.string().optional(),
    baseUrl: z.string().url().optional(),
  }),
  ({ actor, body }) => smoke.run(actor, body),
  200,
);
ep(registryRel41Router, "get", "/smoke", [], null, ({ actor, q }) =>
  smoke.history(actor, q("environment")),
);
/* REL010 rollback procedure */
ep(
  registryRel41Router,
  "post",
  "/releases/:id/rollback-plan",
  [],
  z.object({ targetVersion: z.string().optional() }),
  ({ actor, id, body }) => rollback.build(actor, id, body.targetVersion),
  200,
);
ep(
  registryRel41Router,
  "post",
  "/rollback-plans/:id/rehearsed",
  [],
  null,
  ({ actor, id }) => rollback.rehearsed(actor, id),
  200,
);
ep(registryRel41Router, "get", "/releases/:id/rollback-plans", [], null, ({ actor, id }) =>
  rollback.forRelease(actor, id),
);
/* REL013 audit */
ep(registryRel41Router, "get", "/audit", [], null, ({ actor, q }) =>
  audit.list(actor, {
    releaseId: q("releaseId"),
    environment: q("environment"),
    page: n(q("page")),
  }),
);
ep(registryRel41Router, "get", "/audit/verify", [], null, ({ actor }) => audit.verify(actor));
/* REL014 rollout */
ep(registryRel41Router, "get", "/rollouts", [], null, ({ actor }) => rollout.list(actor));
ep(
  registryRel41Router,
  "post",
  "/rollouts",
  [],
  z.object({
    flagKey: z.string(),
    releaseId: z.string().optional(),
    stages: z.array(z.number()).optional(),
  }),
  ({ actor, body }) => rollout.start(actor, body),
);
ep(
  registryRel41Router,
  "post",
  "/rollouts/:id/advance",
  [],
  null,
  ({ actor, id }) => rollout.advance(actor, id),
  200,
);
ep(
  registryRel41Router,
  "post",
  "/rollouts/:id/halt",
  [],
  z.object({ reason: z.string() }),
  ({ actor, id, body }) => rollout.halt(actor, id, body.reason),
  200,
);
ep(
  registryRel41Router,
  "post",
  "/rollouts/:id/resume",
  [],
  null,
  ({ actor, id }) => rollout.resume(actor, id),
  200,
);
/* REL015 maintenance windows */
ep(registryRel41Router, "get", "/maintenance", [], null, ({ actor }) => maintenance.list(actor));
ep(registryRel41Router, "get", "/maintenance/conflicts", [], null, ({ q }) =>
  maintenance.conflicts(new Date(q("startsAt") ?? ""), new Date(q("endsAt") ?? "")),
);
ep(
  registryRel41Router,
  "post",
  "/maintenance",
  [],
  z.object({
    startsAt: z.string(),
    endsAt: z.string(),
    kind: z.enum(["planned", "emergency"]),
    reason: z.string(),
    owner: z.string(),
    scope: z.array(z.string()).optional(),
    rollbackNote: z.string().optional(),
    acknowledgeConflicts: z.boolean().optional(),
  }),
  ({ actor, body }) => maintenance.plan(actor, body),
);
ep(
  registryRel41Router,
  "post",
  "/maintenance/:id/cancel",
  [],
  null,
  ({ actor, id }) => maintenance.cancel(actor, id),
  200,
);
ep(
  registryRel41Router,
  "post",
  "/maintenance/:id/close",
  [],
  z.object({ closingNote: z.string() }),
  ({ actor, id, body }) => maintenance.close(actor, id, body.closingNote),
  200,
);
/* REL016 downtime notices */
ep(registryRel41Router, "get", "/downtime/upcoming", [], null, ({ actor }) =>
  downtime.upcoming(actor),
);
ep(registryRel41Router, "get", "/downtime/:id/log", [], null, ({ id }) => downtime.log(id));
ep(registryRel41Router, "post", "/downtime/sweep", [], null, () => downtime.sweep(), 200);
/* REL019 dependency updates */
ep(registryRel41Router, "get", "/dependencies", [], null, ({ actor, q }) =>
  deps.list(actor, q("status")),
);
ep(registryRel41Router, "get", "/dependencies/summary", [], null, ({ actor }) =>
  deps.summary(actor),
);
ep(
  registryRel41Router,
  "post",
  "/dependencies/ingest",
  [],
  z.object({
    area: z.enum(["backend", "frontend"]),
    outdated: z.record(
      z.object({
        current: z.string().optional(),
        wanted: z.string().optional(),
        latest: z.string().optional(),
      }),
    ),
    advisories: z.array(z.string()).optional(),
  }),
  ({ actor, body }) => deps.ingest(actor, body.area, body.outdated, body.advisories),
  200,
);
ep(
  registryRel41Router,
  "post",
  "/dependencies/:id/move",
  [],
  z.object({ to: z.string(), note: z.string().optional(), testPassed: z.boolean().optional() }),
  ({ actor, id, body }) => deps.move(actor, id, body.to, body),
  200,
);
/* REL020 incident rollback */
ep(registryRel41Router, "get", "/incident-rollbacks", [], null, ({ actor }) =>
  incident.list(actor),
);
ep(
  registryRel41Router,
  "post",
  "/incident-rollbacks",
  [],
  z.object({
    incidentRef: z.string(),
    reason: z.string(),
    severity: z.string(),
    toVersion: z.string().optional(),
  }),
  ({ actor, body }) => incident.request(actor, body),
);
ep(
  registryRel41Router,
  "post",
  "/incident-rollbacks/:id/approve",
  [],
  null,
  ({ actor, id }) => incident.approve(actor, id),
  200,
);
ep(
  registryRel41Router,
  "post",
  "/incident-rollbacks/:id/start",
  [],
  null,
  ({ actor, id }) => incident.started(actor, id),
  200,
);
ep(
  registryRel41Router,
  "post",
  "/incident-rollbacks/:id/verify",
  [],
  z.object({ step: z.string(), ok: z.boolean() }),
  ({ actor, id, body }) => incident.verify(actor, id, body.step, body.ok),
  200,
);
ep(
  registryRel41Router,
  "post",
  "/incident-rollbacks/:id/complete",
  [],
  null,
  ({ actor, id }) => incident.complete(actor, id),
  200,
);
ep(
  registryRel41Router,
  "post",
  "/incident-rollbacks/:id/failed",
  [],
  z.object({ note: z.string() }),
  ({ actor, id, body }) => incident.fail_(actor, id, body.note),
  200,
);
