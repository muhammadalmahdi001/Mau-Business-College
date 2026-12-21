// A39 ADM — mounted at /api/registry-adm39. Thin wrappers over the admin-console services (one service per feature). Role checks live in the services.
import { Router } from "express";
import { z } from "zod/v3";
import { ep, date } from "./a33-route-kit.js";
import * as categories from "../lib/course-category-service.js";
import * as grading from "../lib/grading-policy-admin-service.js";
import * as aiBudget from "../lib/ai-budget-service.js";
import * as privacyPolicy from "../lib/privacy-policy-config-service.js";
import * as backupBoard from "../lib/backup-monitoring-dashboard-service.js";
import * as failedJobs from "../lib/failed-job-recovery-service.js";
import * as tasks from "../lib/scheduled-task-management-service.js";
import * as maintenance from "../lib/maintenance-dashboard-service.js";
import * as flagAdmin from "../lib/feature-flag-management-service.js";
import * as archival from "../lib/course-archival-management-service.js";
import * as a11y from "../lib/accessibility-compliance-tracker-service.js";
import * as changes from "../lib/config-change-approval-service.js";
import * as delegation from "../lib/area-delegation-service.js";
import * as configExport from "../lib/config-export-service.js";
export const registryAdm39Router = Router();
/* ADM007 */
ep(registryAdm39Router, "get", "/categories", [], null, () => categories.tree());
ep(
  registryAdm39Router,
  "post",
  "/categories",
  [],
  z.object({
    code: z.string(),
    name: z.string(),
    parentId: z.string().nullable().optional(),
    sortOrder: z.number().int().optional(),
  }),
  ({ actor, body }) => categories.create(actor, body),
);
ep(
  registryAdm39Router,
  "post",
  "/categories/:id/rename",
  [],
  z.object({ name: z.string() }),
  ({ actor, id, body }) => categories.rename(actor, id, body.name),
  200,
);
ep(
  registryAdm39Router,
  "post",
  "/categories/:id/move",
  [],
  z.object({ parentId: z.string().nullable() }),
  ({ actor, id, body }) => categories.move(actor, id, body.parentId),
  200,
);
ep(
  registryAdm39Router,
  "post",
  "/categories/:id/retire",
  [],
  null,
  ({ actor, id }) => categories.retire(actor, id),
  200,
);
ep(
  registryAdm39Router,
  "post",
  "/categories/assign",
  [],
  z.object({ courseId: z.string(), categoryId: z.string() }),
  ({ actor, body }) => categories.assign(actor, body.courseId, body.categoryId),
);
/* ADM011 */
ep(registryAdm39Router, "get", "/grading-policy", [], null, ({ actor }) => grading.overview(actor));
ep(
  registryAdm39Router,
  "post",
  "/grading-policy",
  [],
  z.object({
    key: z.string(),
    value: z.union([z.number(), z.boolean()]),
    note: z.string().optional(),
  }),
  ({ actor, body }) => grading.change(actor, body.key, body.value, body.note),
  200,
);
ep(
  registryAdm39Router,
  "post",
  "/grading-policy/reset",
  [],
  z.object({ key: z.string() }),
  ({ actor, body }) => grading.revert(actor, body.key),
  200,
);
ep(
  registryAdm39Router,
  "post",
  "/grading-policy/preview",
  [],
  z.object({
    scores: z.array(z.number()),
    passMark: z.number(),
    latePenaltyPct: z.number().optional(),
    lateCount: z.number().int().optional(),
  }),
  async ({ body }) =>
    grading.preview(body.scores, body.passMark, body.latePenaltyPct, body.lateCount),
  200,
);
/* ADM016 */
ep(registryAdm39Router, "get", "/ai-budgets", [], null, ({ actor }) => aiBudget.status(actor));
ep(
  registryAdm39Router,
  "post",
  "/ai-budgets",
  [],
  z.object({
    scope: z.string(),
    monthlyRequests: z.number().int(),
    monthlyChars: z.number().int().optional(),
    alertPct: z.number().int().optional(),
    enabled: z.boolean().optional(),
  }),
  ({ actor, body }) => aiBudget.set(actor, body),
  200,
);
ep(
  registryAdm39Router,
  "post",
  "/ai-budgets/remove",
  [],
  z.object({ scope: z.string() }),
  ({ actor, body }) => aiBudget.remove(actor, body.scope),
  200,
);
ep(
  registryAdm39Router,
  "post",
  "/ai-budgets/check",
  [],
  z.object({ feature: z.string() }),
  ({ body }) => aiBudget.check(body.feature),
  200,
);
/* ADM018 */
ep(registryAdm39Router, "get", "/privacy-policy", [], null, () => privacyPolicy.current());
ep(registryAdm39Router, "get", "/privacy-policy/versions", [], null, ({ actor }) =>
  privacyPolicy.versions(actor),
);
ep(
  registryAdm39Router,
  "post",
  "/privacy-policy",
  [],
  z.object({
    title: z.string(),
    body: z.string(),
    contactEmail: z.string(),
    effectiveFrom: date,
    requiresReaccept: z.boolean().optional(),
  }),
  ({ actor, body }) => privacyPolicy.draft(actor, body),
);
ep(
  registryAdm39Router,
  "post",
  "/privacy-policy/:id/publish",
  [],
  null,
  ({ actor, id }) => privacyPolicy.publish(actor, id),
  200,
);
ep(registryAdm39Router, "get", "/privacy-policy/diff", [], null, ({ actor, q }) =>
  privacyPolicy.diff(actor, q("a") ?? "", q("b") ?? ""),
);
ep(registryAdm39Router, "get", "/privacy-policy/must-accept", [], null, ({ q }) =>
  privacyPolicy.mustAccept(q("accepted") ? Number(q("accepted")) : null),
);
/* ADM020 */
ep(registryAdm39Router, "get", "/backup-dashboard", [], null, ({ actor }) =>
  backupBoard.dashboard(actor),
);
/* ADM024 */
ep(registryAdm39Router, "get", "/failed-jobs", [], null, ({ actor, q }) =>
  failedJobs.failed(actor, Number(q("days") ?? 14)),
);
ep(
  registryAdm39Router,
  "post",
  "/failed-jobs/act",
  [],
  z.object({
    source: z.string(),
    jobRef: z.string(),
    action: z.string(),
    note: z.string().optional(),
  }),
  ({ actor, body }) => failedJobs.act(actor, body.source, body.jobRef, body.action, body.note),
);
ep(
  registryAdm39Router,
  "post",
  "/failed-jobs/retry-media",
  [],
  null,
  ({ actor }) => failedJobs.retryAllMedia(actor),
  200,
);
ep(registryAdm39Router, "get", "/failed-jobs/history", [], null, ({ actor }) =>
  failedJobs.history(actor),
);
/* ADM027 */
ep(registryAdm39Router, "get", "/scheduled-tasks", [], null, ({ actor, q }) =>
  tasks.list(actor, Number(q("maxAgeHours") ?? 36)),
);
ep(
  registryAdm39Router,
  "post",
  "/scheduled-tasks/state",
  [],
  z.object({ name: z.string(), enabled: z.boolean(), note: z.string().optional() }),
  ({ actor, body }) => tasks.setEnabled(actor, body.name, body.enabled, body.note),
  200,
);
ep(registryAdm39Router, "get", "/scheduled-tasks/runs", [], null, ({ actor, q }) =>
  tasks.runs(actor, q("name") ?? ""),
);
/* ADM028 */
ep(registryAdm39Router, "get", "/maintenance-dashboard", [], null, ({ actor, q }) =>
  maintenance.dashboard(actor, Number(q("days") ?? 90)),
);
ep(
  registryAdm39Router,
  "post",
  "/maintenance-dashboard/:id/cancel",
  [],
  null,
  ({ actor, id }) => maintenance.cancel(actor, id),
  200,
);
/* ADM029 */
ep(registryAdm39Router, "get", "/flag-admin", [], null, ({ actor }) => flagAdmin.overview(actor));
ep(
  registryAdm39Router,
  "post",
  "/flag-admin/explain",
  [],
  z.object({ key: z.string(), userIds: z.array(z.string()) }),
  ({ actor, body }) => flagAdmin.explainMany(actor, body.key, body.userIds),
  200,
);
ep(
  registryAdm39Router,
  "post",
  "/flag-admin/advance",
  [],
  z.object({ key: z.string() }),
  ({ actor, body }) => flagAdmin.advance(actor, body.key),
  200,
);
ep(
  registryAdm39Router,
  "post",
  "/flag-admin/pause",
  [],
  z.object({ key: z.string() }),
  ({ actor, body }) => flagAdmin.pause(actor, body.key),
  200,
);
/* ADM032 */
ep(registryAdm39Router, "get", "/course-archive", [], null, ({ actor, q }) =>
  archival.list(actor, q("all") === "true"),
);
ep(
  registryAdm39Router,
  "post",
  "/course-archive",
  [],
  z.object({ courseId: z.string(), reason: z.string() }),
  ({ actor, body }) => archival.archive(actor, body.courseId, body.reason),
);
ep(
  registryAdm39Router,
  "post",
  "/course-archive/restore",
  [],
  z.object({ courseId: z.string() }),
  ({ actor, body }) => archival.restore(actor, body.courseId),
  200,
);
/* ADM034 */
ep(registryAdm39Router, "get", "/accessibility-compliance", [], null, ({ actor, q }) =>
  a11y.summary(actor, q("courseId")),
);
ep(registryAdm39Router, "get", "/accessibility-compliance/open", [], null, ({ actor, q }) =>
  a11y.open(actor, { severity: q("severity"), courseId: q("courseId") }),
);
ep(
  registryAdm39Router,
  "post",
  "/accessibility-compliance",
  [],
  z.object({
    courseId: z.string().optional(),
    area: z.string(),
    issue: z.string(),
    severity: z.string(),
    ownerId: z.string().optional(),
    dueAt: date.optional(),
    standard: z.string().optional(),
  }),
  ({ actor, body }) => a11y.log(actor, body),
);
ep(
  registryAdm39Router,
  "post",
  "/accessibility-compliance/:id/resolve",
  [],
  z.object({ note: z.string() }),
  ({ actor, id, body }) => a11y.resolve(actor, id, body.note),
  200,
);
ep(
  registryAdm39Router,
  "post",
  "/accessibility-compliance/remind",
  [],
  null,
  ({ actor }) =>
    ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER"].includes(actor.role)
      ? a11y.sweepOverdue()
      : Promise.reject(Object.assign(new Error("Not allowed."), { status: 403 })),
  200,
);
/* ADM035 */
ep(registryAdm39Router, "get", "/config-changes", [], null, ({ actor, q }) =>
  changes.queue(actor, q("status") ?? "requested"),
);
ep(
  registryAdm39Router,
  "post",
  "/config-changes",
  [],
  z.object({ key: z.string(), value: z.any(), reason: z.string() }),
  ({ actor, body }) =>
    changes.propose(actor, { key: body.key, value: body.value, reason: body.reason }),
);
ep(
  registryAdm39Router,
  "post",
  "/config-changes/:id/decide",
  [],
  z.object({ approve: z.boolean(), note: z.string().optional() }),
  ({ actor, id, body }) => changes.decide(actor, id, body.approve, body.note),
  200,
);
ep(
  registryAdm39Router,
  "post",
  "/config-changes/:id/withdraw",
  [],
  null,
  ({ actor, id }) => changes.withdraw(actor, id),
  200,
);
/* ADM036 */
ep(registryAdm39Router, "get", "/delegations", [], null, ({ actor }) => delegation.list(actor));
ep(registryAdm39Router, "get", "/delegations/mine", [], null, ({ actor }) =>
  delegation.mine(actor),
);
ep(registryAdm39Router, "get", "/delegations/areas", [], null, () =>
  Promise.resolve(delegation.areas()),
);
ep(
  registryAdm39Router,
  "post",
  "/delegations",
  [],
  z.object({
    delegateId: z.string(),
    area: z.string(),
    expiresAt: date,
    reason: z.string().optional(),
  }),
  ({ actor, body }) => delegation.grant(actor, body),
);
ep(
  registryAdm39Router,
  "post",
  "/delegations/:id/revoke",
  [],
  null,
  ({ actor, id }) => delegation.revoke(actor, id),
  200,
);
/* ADM040 */
ep(
  registryAdm39Router,
  "post",
  "/config-export",
  [],
  z.object({ sections: z.array(z.string()) }),
  ({ actor, body }) => configExport.exportConfig(actor, body.sections),
  200,
);
