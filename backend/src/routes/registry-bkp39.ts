// A39 BKP — mounted at /api/registry-bkp39. Thin wrappers over the backup-and-recovery services (one service per feature). Role checks live in the services.
import { Router } from "express";
import { z } from "zod/v3";
import { ep, date } from "./a33-route-kit.js";
import * as dbJobs from "../lib/database-backup-job-service.js";
import * as fileJobs from "../lib/file-storage-backup-service.js";
import * as cfgBackup from "../lib/configuration-backup-service.js";
import * as encryption from "../lib/backup-encryption-service.js";
import * as access from "../lib/backup-access-service.js";
import * as retention from "../lib/backup-retention-service.js";
import * as integrity from "../lib/backup-integrity-service.js";
import * as drills from "../lib/restore-drill-schedule-service.js";
import * as pitr from "../lib/point-in-time-recovery-service.js";
import * as procedures from "../lib/dr-procedure-service.js";
import * as rto from "../lib/service-recovery-time-service.js";
import * as rpo from "../lib/service-recovery-point-service.js";
import * as exercises from "../lib/dr-exercise-service.js";
import * as alerts from "../lib/backup-alert-routing-service.js";
import * as history from "../lib/backup-history-service.js";
import * as auditReport from "../lib/dr-audit-report-service.js";
import * as deps from "../lib/critical-dependency-service.js";
import * as failover from "../lib/failover-readiness-service.js";
import * as reconcile from "../lib/post-recovery-reconciliation-service.js";
import * as continuity from "../lib/continuity-document-service.js";
export const registryBkp39Router = Router();
const job = z.object({
  name: z.string(),
  everyMinutes: z.number().int(),
  target: z.string(),
  retainDays: z.number().int().optional(),
  encrypted: z.boolean().optional(),
  ownerId: z.string().optional(),
});
const stepZ = z.object({
  instruction: z.string(),
  owner: z.string(),
  maxMinutes: z.number().int(),
});
/* BKP001 */
ep(registryBkp39Router, "get", "/db-jobs", [], null, ({ actor }) => dbJobs.list(actor));
ep(registryBkp39Router, "post", "/db-jobs", [], job, ({ actor, body }) =>
  dbJobs.define(actor, body),
);
ep(
  registryBkp39Router,
  "post",
  "/db-jobs/:id/active",
  [],
  z.object({ enabled: z.boolean() }),
  ({ actor, id, body }) => dbJobs.setActive(actor, id, body.enabled),
  200,
);
ep(registryBkp39Router, "get", "/db-jobs/due", [], null, ({ actor }) =>
  dbJobs.list(actor).then((rows) => (rows as { due: boolean }[]).filter((r) => r.due)),
);
/* BKP002 */
ep(registryBkp39Router, "get", "/file-jobs", [], null, ({ actor }) => fileJobs.list(actor));
ep(registryBkp39Router, "post", "/file-jobs", [], job, ({ actor, body }) =>
  fileJobs.define(actor, body),
);
ep(
  registryBkp39Router,
  "post",
  "/file-jobs/:id/active",
  [],
  z.object({ enabled: z.boolean() }),
  ({ actor, id, body }) => fileJobs.setActive(actor, id, body.enabled),
  200,
);
ep(registryBkp39Router, "get", "/file-jobs/scope", [], null, ({ actor }) => fileJobs.scope(actor));
/* BKP003 */
ep(registryBkp39Router, "get", "/config-jobs", [], null, ({ actor }) => cfgBackup.list(actor));
ep(registryBkp39Router, "post", "/config-jobs", [], job, ({ actor, body }) =>
  cfgBackup.define(actor, body),
);
ep(
  registryBkp39Router,
  "post",
  "/config-snapshots",
  [],
  z.object({ jobId: z.string().optional() }),
  ({ actor, body }) => cfgBackup.snapshot(actor, body.jobId),
);
ep(registryBkp39Router, "get", "/config-snapshots", [], null, ({ actor }) =>
  cfgBackup.snapshots(actor),
);
ep(registryBkp39Router, "get", "/config-snapshots/:id/compare", [], null, ({ actor, id }) =>
  cfgBackup.restoreView(actor, id),
);
/* BKP004 */
ep(
  registryBkp39Router,
  "post",
  "/runs/:id/encryption",
  [],
  z.object({ encrypted: z.boolean(), keyVersion: z.number().int().optional() }),
  ({ actor, id, body }) => encryption.stamp(actor, id, body.encrypted, body.keyVersion),
  200,
);
ep(registryBkp39Router, "get", "/encryption-check", [], null, ({ actor }) =>
  encryption.check(actor, false),
);
ep(
  registryBkp39Router,
  "post",
  "/encryption-check/alert",
  [],
  null,
  ({ actor }) => encryption.check(actor, true),
  200,
);
/* BKP005 */
ep(registryBkp39Router, "get", "/runs", [], null, ({ actor, q }) =>
  access.readRuns(actor, Number(q("take") ?? 50)),
);
ep(registryBkp39Router, "get", "/access-log", [], null, ({ actor }) => access.accessLog(actor));
ep(registryBkp39Router, "get", "/access-policy", [], null, () => Promise.resolve(access.policy()));
/* BKP006 */
ep(registryBkp39Router, "get", "/retention", [], null, ({ actor }) => retention.policy(actor));
ep(
  registryBkp39Router,
  "post",
  "/retention",
  [],
  z.object({ kind: z.string(), retainDays: z.number().int() }),
  ({ actor, body }) => retention.setRetention(actor, body.kind, body.retainDays),
  200,
);
ep(
  registryBkp39Router,
  "post",
  "/retention/sweep",
  [],
  z.object({ dryRun: z.boolean().default(true) }),
  ({ actor, body }) => retention.sweep(actor, body.dryRun),
  200,
);
/* BKP007 */
ep(
  registryBkp39Router,
  "post",
  "/runs/:id/verify",
  [],
  z.object({ checksum: z.string() }),
  ({ actor, id, body }) => integrity.verify(actor, id, body.checksum),
  200,
);
ep(registryBkp39Router, "get", "/integrity/unverified", [], null, ({ actor }) =>
  integrity.unverified(actor),
);
ep(registryBkp39Router, "get", "/integrity/damaged", [], null, ({ actor }) =>
  integrity.damaged(actor),
);
/* BKP008 */
ep(registryBkp39Router, "get", "/drills", [], null, ({ actor }) => drills.board(actor));
ep(
  registryBkp39Router,
  "post",
  "/drills",
  [],
  z.object({
    area: z.string(),
    everyDays: z.number().int(),
    firstDueAt: date.optional(),
    ownerId: z.string().optional(),
  }),
  ({ actor, body }) => drills.schedule(actor, body),
);
ep(
  registryBkp39Router,
  "post",
  "/drills/:id/complete",
  [],
  z.object({
    passed: z.boolean(),
    minutesTaken: z.number(),
    findings: z.array(z.string()).default([]),
    reportRef: z.string(),
  }),
  ({ actor, id, body }) => drills.complete(actor, id, body),
  200,
);
ep(
  registryBkp39Router,
  "post",
  "/drills/remind",
  [],
  null,
  ({ actor }) =>
    ["SUPER_ADMIN", "ICT_ADMIN"].includes(actor.role)
      ? drills.remindDue()
      : Promise.reject(Object.assign(new Error("Not allowed."), { status: 403 })),
  200,
);
/* BKP009 */
ep(registryBkp39Router, "get", "/pitr", [], null, ({ actor }) => pitr.window(actor));
ep(
  registryBkp39Router,
  "post",
  "/pitr",
  [],
  z.object({ enabled: z.boolean(), windowHours: z.number().int() }),
  ({ actor, body }) => pitr.configure(actor, body),
  200,
);
ep(
  registryBkp39Router,
  "post",
  "/pitr/archived",
  [],
  z.object({ archivedAt: date }),
  ({ actor, body }) => pitr.markArchived(actor, body.archivedAt),
  200,
);
ep(
  registryBkp39Router,
  "post",
  "/pitr/can-recover",
  [],
  z.object({ target: date }),
  ({ actor, body }) => pitr.canRecover(actor, body.target),
  200,
);
/* BKP010 */
ep(registryBkp39Router, "get", "/procedures/coverage", [], null, ({ actor }) =>
  procedures.coverage(actor),
);
ep(registryBkp39Router, "get", "/procedures/current/:id", [], null, ({ actor, id }) =>
  procedures.current(actor, id),
);
ep(
  registryBkp39Router,
  "post",
  "/procedures",
  [],
  z.object({ scenario: z.string(), title: z.string(), steps: z.array(stepZ) }),
  ({ actor, body }) => procedures.save(actor, body),
);
ep(
  registryBkp39Router,
  "post",
  "/procedures/:id/approve",
  [],
  null,
  ({ actor, id }) => procedures.approve(actor, id),
  200,
);
/* BKP011 + BKP012 */
ep(registryBkp39Router, "get", "/recovery-targets", [], null, ({ actor }) => rto.targets(actor));
ep(
  registryBkp39Router,
  "post",
  "/recovery-targets",
  [],
  z.object({
    service: z.string(),
    tier: z.number().int(),
    rtoMinutes: z.number().int(),
    rpoMinutes: z.number().int().optional(),
    backupKind: z.string().optional(),
  }),
  ({ actor, body }) => rto.setTarget(actor, body),
);
ep(registryBkp39Router, "get", "/recovery-targets/rto-report", [], null, ({ actor }) =>
  rto.report(actor),
);
ep(
  registryBkp39Router,
  "post",
  "/recovery-targets/rpo",
  [],
  z.object({
    service: z.string(),
    rpoMinutes: z.number().int(),
    backupKind: z.string().optional(),
  }),
  ({ actor, body }) => rpo.setRpo(actor, body.service, body.rpoMinutes, body.backupKind),
  200,
);
ep(registryBkp39Router, "get", "/recovery-targets/rpo-report", [], null, ({ actor }) =>
  rpo.compliance(actor),
);
ep(
  registryBkp39Router,
  "post",
  "/recovery-targets/rpo-alert",
  [],
  null,
  ({ actor }) =>
    ["SUPER_ADMIN", "ICT_ADMIN"].includes(actor.role)
      ? rpo.alertBreaches()
      : Promise.reject(Object.assign(new Error("Not allowed."), { status: 403 })),
  200,
);
/* BKP013 + BKP019 */
ep(registryBkp39Router, "get", "/exercises", [], null, ({ actor }) => exercises.list(actor));
ep(
  registryBkp39Router,
  "post",
  "/exercises",
  [],
  z.object({
    scenario: z.string(),
    kind: z.enum(["exercise", "incident"]).optional(),
    service: z.string().optional(),
  }),
  ({ actor, body }) => exercises.start(actor, body),
);
ep(registryBkp39Router, "get", "/exercises/:id", [], null, ({ actor, id }) =>
  exercises.get(actor, id),
);
ep(
  registryBkp39Router,
  "post",
  "/exercises/:id/tick",
  [],
  z.object({ key: z.string(), note: z.string().optional() }),
  ({ actor, id, body }) => exercises.tick(actor, id, body.key, body.note),
  200,
);
ep(
  registryBkp39Router,
  "post",
  "/exercises/:id/close",
  [],
  null,
  ({ actor, id }) => exercises.close(actor, id),
  200,
);
ep(
  registryBkp39Router,
  "post",
  "/exercises/:id/reconcile",
  [],
  z.object({ tolerancePct: z.number().min(0).max(100).default(0) }),
  ({ actor, id, body }) => reconcile.reconcile(actor, id, body.tolerancePct),
  200,
);
/* BKP014 */
ep(registryBkp39Router, "get", "/alert-routes", [], null, ({ actor }) => alerts.routes(actor));
ep(
  registryBkp39Router,
  "post",
  "/alert-routes",
  [],
  z.object({
    severity: z.string(),
    role: z.string(),
    level: z.number().int(),
    escalateAfterMinutes: z.number().int(),
  }),
  ({ actor, body }) => alerts.setRoute(actor, body),
);
ep(
  registryBkp39Router,
  "post",
  "/alert-routes/:id/remove",
  [],
  null,
  ({ actor, id }) => alerts.removeRoute(actor, id),
  200,
);
ep(registryBkp39Router, "get", "/alerts", [], null, ({ actor }) => alerts.openAlerts(actor));
ep(
  registryBkp39Router,
  "post",
  "/alerts/:id/resolve",
  [],
  null,
  ({ actor, id }) => alerts.resolve(actor, id),
  200,
);
ep(
  registryBkp39Router,
  "post",
  "/alerts/escalate",
  [],
  null,
  ({ actor }) =>
    ["SUPER_ADMIN", "ICT_ADMIN"].includes(actor.role)
      ? alerts.escalate()
      : Promise.reject(Object.assign(new Error("Not allowed."), { status: 403 })),
  200,
);
/* BKP015 */
ep(registryBkp39Router, "get", "/history", [], null, ({ actor, q }) =>
  history.history(actor, {
    kind: q("kind"),
    status: q("status"),
    from: q("from") ? new Date(q("from")!) : undefined,
    to: q("to") ? new Date(q("to")!) : undefined,
    limit: Number(q("limit") ?? 50),
  }),
);
/* BKP016 */
ep(
  registryBkp39Router,
  "post",
  "/audit-report",
  [],
  z.object({ from: date, to: date }),
  ({ actor, body }) => auditReport.report(actor, body.from, body.to),
  200,
);
/* BKP017 */
ep(registryBkp39Router, "get", "/dependencies", [], null, ({ actor }) => deps.list(actor));
ep(registryBkp39Router, "get", "/dependencies/gaps", [], null, ({ actor }) => deps.gaps(actor));
ep(
  registryBkp39Router,
  "post",
  "/dependencies",
  [],
  z.object({
    name: z.string(),
    kind: z.string(),
    vendor: z.string().optional(),
    processorId: z.string().optional(),
    impact: z.string(),
    fallback: z.string(),
    tier: z.number().int(),
    ownerId: z.string().optional(),
  }),
  ({ actor, body }) => deps.save(actor, body),
);
ep(
  registryBkp39Router,
  "post",
  "/dependencies/:id/retire",
  [],
  null,
  ({ actor, id }) => deps.retire(actor, id),
  200,
);
/* BKP018 */
ep(registryBkp39Router, "get", "/failover-readiness", [], null, ({ actor }) =>
  failover.check(actor),
);
/* BKP020 */
ep(
  registryBkp39Router,
  "post",
  "/continuity",
  [],
  z.object({ title: z.string(), body: z.string() }),
  ({ actor, body }) => continuity.newVersion(actor, body),
);
ep(
  registryBkp39Router,
  "post",
  "/continuity/:id/approve",
  [],
  null,
  ({ actor, id }) => continuity.approve(actor, id),
  200,
);
ep(registryBkp39Router, "get", "/continuity/versions", [], null, ({ actor, q }) =>
  continuity.versions(actor, q("title") ?? ""),
);
ep(registryBkp39Router, "get", "/continuity/current", [], null, ({ actor, q }) =>
  continuity.current(actor, q("title") ?? ""),
);
ep(registryBkp39Router, "get", "/continuity/diff", [], null, ({ actor, q }) =>
  continuity.diff(actor, q("a") ?? "", q("b") ?? ""),
);
ep(registryBkp39Router, "get", "/continuity/reviews-due", [], null, ({ actor }) =>
  continuity.reviewsDue(actor),
);
