// A38 LMS — mounted at /api/registry-lms38. Thin wrappers over the LMS platform services (one service per feature). Two endpoints are public by design: /public-config (maintenance status,
// wording, formats) and /backups/report (the backup job, authenticated by BACKUP_HOOK_TOKEN inside the handler).
import { Router } from "express";
import { z } from "zod/v3";
import { ep, date, sendError } from "./a33-route-kit.js";
import * as campus from "../lib/campus-service.js";
import * as termCtx from "../lib/term-context-service.js";
import * as hier from "../lib/course-hierarchy-service.js";
import * as apiVer from "../lib/api-version-service.js";
import * as cache from "../lib/response-cache-service.js";
import * as apm from "../lib/apm-service.js";
import * as backup from "../lib/backup-integration-service.js";
import * as dr from "../lib/disaster-recovery-service.js";
import * as flags from "../lib/feature-flag-service.js";
import * as policies from "../lib/learning-policy-service.js";
import * as deps from "../lib/dependency-management-service.js";
import * as changes from "../lib/setting-change-service.js";
import * as lists from "../lib/list-query-service.js";
import * as a11y from "../lib/accessibility-preference-service.js";
import * as locales from "../lib/locale-service.js";
import * as time from "../lib/institution-time-service.js";
import * as formats from "../lib/format-config-service.js";
import * as terms from "../lib/terminology-service.js";
import * as maint from "../lib/maintenance-mode-service.js";
import * as deploys from "../lib/deployment-history-service.js";
export const registryLms38Router = Router();
const R = registryLms38Router,
  fmt = z.object({
    dateFormat: z.string(),
    timeFormat: z.string(),
    currency: z.string(),
    currencyDisplay: z.enum(["symbol", "code"]),
    decimalSeparator: z.string().max(1),
    thousandSeparator: z.string().max(1),
  });
/* public */
registryLms38Router.get("/public-config", async (req, res) => {
  try {
    const loc = await locales.resolve(null, req.headers["accept-language"] as string | undefined);
    res.json({
      maintenance: await maint.publicStatus(),
      version: deploys.current().version,
      locale: loc,
      formats: await formats.formatters(loc),
      terms: await terms.labels(loc),
      a11yShortcuts: a11y.SHORTCUTS,
    });
  } catch (e) {
    sendError(res, e);
  }
});
registryLms38Router.post("/backups/report", async (req, res) => {
  try {
    const b = z
      .object({
        provider: z.string().max(80),
        location: z.string().max(300),
        status: z.string(),
        sizeBytes: z.number().int().optional(),
        checksum: z.string().max(128).optional(),
        startedAt: z.string().datetime().optional(),
        finishedAt: z.string().datetime().optional(),
        kind: z.enum(["db", "files", "config"]).optional(),
        jobId: z.string().max(40).optional(),
        encrypted: z.boolean().optional(),
        keyVersion: z.number().int().min(0).optional(),
      })
      .safeParse(req.body);
    if (!b.success) return res.status(400).json({ message: "Complete the backup report." });
    const t = req.headers["x-backup-token"];
    res
      .status(201)
      .json(
        await backup.reportFromJob(typeof t === "string" ? t : undefined, {
          ...b.data,
          startedAt: b.data.startedAt ? new Date(b.data.startedAt) : undefined,
          finishedAt: b.data.finishedAt ? new Date(b.data.finishedAt) : undefined,
        }),
      );
  } catch (e) {
    sendError(res, e);
  }
});
/* LMS004 */
ep(registryLms38Router, "get", "/campuses", [], null, () => campus.list());
ep(
  registryLms38Router,
  "post",
  "/campuses",
  [],
  z.object({
    code: z.string(),
    name: z.string(),
    address: z.string().optional(),
    timeZone: z.string().optional(),
  }),
  ({ actor, body }) => campus.create(actor, body),
);
ep(
  registryLms38Router,
  "post",
  "/campuses/:id/active",
  [],
  z.object({ active: z.boolean() }),
  ({ actor, id, body }) => campus.setActive(actor, id, body.active),
  200,
);
ep(
  registryLms38Router,
  "post",
  "/campuses/:id/members",
  [],
  z.object({ userId: z.string(), kind: z.string() }),
  ({ actor, id, body }) => campus.assign(actor, id, body.userId, body.kind),
);
ep(
  registryLms38Router,
  "post",
  "/campus-members/:id/release",
  [],
  null,
  ({ actor, id }) => campus.release(actor, id),
  200,
);
ep(
  registryLms38Router,
  "post",
  "/campuses/:id/programmes",
  [],
  z.object({ programmeId: z.string() }),
  ({ actor, id, body }) => campus.offerProgramme(actor, id, body.programmeId),
);
ep(registryLms38Router, "get", "/campuses/:id/roster", [], null, ({ actor, id }) =>
  campus.roster(actor, id),
);
ep(registryLms38Router, "get", "/campuses/:id/programmes", [], null, ({ id }) =>
  campus.programmes(id),
);
ep(registryLms38Router, "get", "/campuses/mine", [], null, ({ actor }) => campus.mine(actor.id));
/* LMS005 */
ep(registryLms38Router, "get", "/term-context", [], null, () => termCtx.current());
ep(registryLms38Router, "get", "/term-context/upcoming", [], null, ({ q }) =>
  termCtx.upcoming(Number(q("count") ?? 4)),
);
ep(
  registryLms38Router,
  "post",
  "/term-context",
  [],
  z.object({ anchor: z.string().optional(), weeks: z.number().int().optional() }),
  ({ actor, body }) => termCtx.configure(actor, body),
  200,
);
/* LMS007 */
ep(registryLms38Router, "get", "/courses/:id/hierarchy", [], null, ({ actor, id }) =>
  hier.tree(actor, id),
);
ep(registryLms38Router, "get", "/courses/:id/hierarchy/check", [], null, ({ actor, id }) =>
  hier.check(actor, id),
);
ep(
  registryLms38Router,
  "post",
  "/modules/:id/move",
  [],
  z.object({ position: z.number().int().min(1) }),
  ({ actor, id, body }) => hier.moveModule(actor, id, body.position),
  200,
);
ep(
  registryLms38Router,
  "post",
  "/lessons/:id/move",
  [],
  z.object({ position: z.number().int().min(1) }),
  ({ actor, id, body }) => hier.moveLesson(actor, id, body.position),
  200,
);
/* LMS013 */
ep(registryLms38Router, "get", "/api-versions", [], null, () => apiVer.list());
ep(
  registryLms38Router,
  "post",
  "/api-versions",
  [],
  z.object({
    version: z.string(),
    status: z.string(),
    sunsetAt: date.optional(),
    note: z.string().max(300).optional(),
  }),
  ({ actor, body }) => apiVer.setPolicy(actor, body),
  200,
);
/* LMS016 / LMS022 */
ep(registryLms38Router, "get", "/cache", [], null, ({ actor }) =>
  Promise.resolve(cache.stats(actor)),
);
ep(
  registryLms38Router,
  "post",
  "/cache/clear",
  [],
  z.object({ tag: z.string().optional() }),
  ({ actor, body }) => Promise.resolve(cache.clear(actor, body.tag)),
  200,
);
ep(registryLms38Router, "get", "/performance", [], null, ({ actor, q }) =>
  apm.report(actor, Number(q("minutes") ?? 60)),
);
/* LMS024 / LMS025 */
ep(registryLms38Router, "get", "/backups", [], null, ({ actor }) => backup.health(actor));
ep(
  registryLms38Router,
  "post",
  "/backups",
  [],
  z.object({
    provider: z.string(),
    location: z.string(),
    status: z.string(),
    sizeBytes: z.number().int().optional(),
    checksum: z.string().optional(),
  }),
  ({ actor, body }) => backup.reportByStaff(actor, body),
);
ep(registryLms38Router, "get", "/dr", [], null, ({ actor }) => dr.status(actor));
ep(registryLms38Router, "get", "/dr/plans", [], null, ({ actor }) => dr.plans(actor));
ep(
  registryLms38Router,
  "post",
  "/dr/plans",
  [],
  z.object({
    rtoMinutes: z.number().int(),
    rpoMinutes: z.number().int(),
    steps: z.array(z.object({ key: z.string(), owner: z.string(), instruction: z.string() })),
  }),
  ({ actor, body }) => dr.draft(actor, body),
);
ep(
  registryLms38Router,
  "post",
  "/dr/plans/:id/approve",
  [],
  null,
  ({ actor, id }) => dr.approve(actor, id),
  200,
);
ep(
  registryLms38Router,
  "post",
  "/dr/restore-tests",
  [],
  z.object({
    performedBy: z.string(),
    passed: z.boolean(),
    minutesTaken: z.number(),
    findings: z.array(z.string()).default([]),
    reportRef: z.string(),
    area: z.string().optional(),
  }),
  ({ actor, body }) => dr.recordRestoreTest(actor, body),
);
/* LMS026 */
ep(registryLms38Router, "get", "/flags", [], null, ({ actor }) => flags.list(actor));
ep(registryLms38Router, "get", "/flags/mine", [], null, ({ req }) => flags.mine(req.user!));
ep(
  registryLms38Router,
  "post",
  "/flags",
  [],
  z.object({
    key: z.string(),
    description: z.string(),
    enabled: z.boolean(),
    percent: z.number().int(),
    roles: z.array(z.string()).optional(),
    userIds: z.array(z.string()).optional(),
  }),
  ({ actor, body }) => flags.save(actor, body),
  200,
);
ep(registryLms38Router, "delete", "/flags/:id", [], null, ({ actor, id }) =>
  flags.remove(actor, id),
);
ep(registryLms38Router, "get", "/flags/:id/explain", [], null, ({ actor, id, q }) =>
  flags.explain(actor, id, q("userId") ?? ""),
);
/* LMS027 */
ep(registryLms38Router, "get", "/policies", [], null, ({ actor }) => policies.list(actor));
ep(
  registryLms38Router,
  "post",
  "/policies",
  [],
  z.object({
    key: z.string(),
    value: z.union([z.number(), z.boolean()]),
    note: z.string().max(300).optional(),
  }),
  ({ actor, body }) => policies.set(actor, body.key, body.value, body.note),
  200,
);
ep(
  registryLms38Router,
  "post",
  "/policies/reset",
  [],
  z.object({ key: z.string() }),
  ({ actor, body }) => policies.reset(actor, body.key),
  200,
);
/* LMS029 */
ep(registryLms38Router, "get", "/dependencies", [], null, ({ actor }) => deps.report(actor));
ep(
  registryLms38Router,
  "post",
  "/dependencies/scan",
  [],
  null,
  ({ actor }) => deps.scan(actor),
  200,
);
ep(
  registryLms38Router,
  "post",
  "/dependencies/latest",
  [],
  z.object({ name: z.string(), latest: z.string(), note: z.string().optional() }),
  ({ actor, body }) => deps.setLatest(actor, body.name, body.latest, body.note),
  200,
);
ep(
  registryLms38Router,
  "post",
  "/dependencies/policy",
  [],
  z.object({ name: z.string(), policy: z.string(), note: z.string().optional() }),
  ({ actor, body }) => deps.setPolicy(actor, body.name, body.policy, body.note),
  200,
);
/* LMS030 */
ep(registryLms38Router, "get", "/setting-changes", [], null, ({ actor, q }) =>
  changes.history(actor, { key: q("key"), days: Number(q("days") ?? 90) }),
);
ep(registryLms38Router, "get", "/setting-changes/keys", [], null, ({ actor }) =>
  changes.keys(actor),
);
ep(
  registryLms38Router,
  "post",
  "/setting-changes/:id/revert",
  [],
  z.object({ reason: z.string() }),
  ({ actor, id, body }) => changes.revert(actor, id, body.reason),
  200,
);
/* LMS032 */
ep(registryLms38Router, "get", "/list-defaults", [], null, () => lists.defaults());
ep(registryLms38Router, "get", "/list-views", [], null, ({ actor, q }) =>
  lists.myViews(actor.id, q("scope")),
);
ep(
  registryLms38Router,
  "post",
  "/list-views",
  [],
  z.object({ scope: z.string(), name: z.string(), query: z.record(z.unknown()) }),
  ({ actor, body }) => lists.saveView(actor.id, body.scope, body.name, body.query),
);
ep(registryLms38Router, "delete", "/list-views/:id", [], null, ({ actor, id }) =>
  lists.removeView(actor.id, id),
);
/* LMS034 */
ep(registryLms38Router, "get", "/accessibility", [], null, ({ actor }) => a11y.mine(actor.id));
ep(
  registryLms38Router,
  "post",
  "/accessibility",
  [],
  z.object({
    fontScale: z.number().optional(),
    highContrast: z.boolean().optional(),
    reducedMotion: z.boolean().optional(),
    underlineLinks: z.boolean().optional(),
  }),
  ({ actor, body }) => a11y.save(actor.id, body),
  200,
);
ep(
  registryLms38Router,
  "post",
  "/accessibility/reset",
  [],
  null,
  ({ actor }) => a11y.reset(actor.id),
  200,
);
/* LMS035 / LMS037 / LMS038 */
ep(registryLms38Router, "get", "/locales", [], null, () => locales.active());
ep(
  registryLms38Router,
  "post",
  "/locales",
  [],
  z.object({
    code: z.string(),
    name: z.string(),
    rtl: z.boolean().optional(),
    active: z.boolean().optional(),
  }),
  ({ actor, body }) => locales.save(actor, body),
  200,
);
ep(
  registryLms38Router,
  "post",
  "/locales/default",
  [],
  z.object({ code: z.string() }),
  ({ actor, body }) => locales.setDefault(actor, body.code),
  200,
);
ep(
  registryLms38Router,
  "post",
  "/locales/mine",
  [],
  z.object({ locale: z.string().nullable() }),
  ({ actor, body }) => locales.choose(actor.id, body.locale),
  200,
);
ep(registryLms38Router, "get", "/formats", [], null, ({ q }) => formats.formatters(q("locale")));
ep(
  registryLms38Router,
  "post",
  "/formats/preview",
  [],
  fmt.extend({ code: z.string().optional() }),
  ({ body }) => formats.preview(body),
  200,
);
ep(
  registryLms38Router,
  "post",
  "/formats",
  [],
  fmt.extend({ code: z.string() }),
  ({ actor, body }) => formats.save(actor, body.code, body),
  200,
);
ep(registryLms38Router, "get", "/terminology", [], null, async ({ q }) => ({
  vocabulary: terms.vocabulary(),
  labels: await terms.labels(q("locale") ?? "en"),
}));
ep(
  registryLms38Router,
  "post",
  "/terminology",
  [],
  z.object({
    key: z.string(),
    locale: z.string().optional(),
    label: z.string(),
    plural: z.string().optional(),
  }),
  ({ actor, body }) => terms.set(actor, body),
  200,
);
ep(registryLms38Router, "delete", "/terminology/:id", [], null, ({ actor, id, q }) =>
  terms.remove(actor, id, q("locale") ?? "en"),
);
/* LMS036 */
ep(registryLms38Router, "get", "/time", [], null, ({ actor }) => time.describe(actor.id));
ep(
  registryLms38Router,
  "post",
  "/time/institution",
  [],
  z.object({ timeZone: z.string() }),
  ({ actor, body }) => time.setInstitutionZone(actor, body.timeZone),
  200,
);
ep(
  registryLms38Router,
  "post",
  "/time/mine",
  [],
  z.object({ timeZone: z.string().nullable() }),
  ({ actor, body }) => time.chooseMine(actor.id, body.timeZone),
  200,
);
ep(
  registryLms38Router,
  "post",
  "/time/schedule",
  [],
  z.object({
    year: z.number().int(),
    month: z.number().int(),
    day: z.number().int(),
    hour: z.number().int(),
    minute: z.number().int(),
    timeZone: z.string(),
  }),
  async ({ body }) => time.schedule(body, body.timeZone),
  200,
);
/* LMS039 */
ep(registryLms38Router, "get", "/maintenance", [], null, ({ actor }) => maint.upcoming(actor));
ep(
  registryLms38Router,
  "post",
  "/maintenance",
  [],
  z.object({
    startsAt: date,
    endsAt: date,
    message: z.string(),
    allowRoles: z.array(z.string()).optional(),
  }),
  ({ actor, body }) => maint.schedule(actor, body),
);
ep(
  registryLms38Router,
  "post",
  "/maintenance/start",
  [],
  z.object({ minutes: z.number().int(), message: z.string() }),
  ({ actor, body }) => maint.startNow(actor, body.minutes, body.message),
);
ep(
  registryLms38Router,
  "post",
  "/maintenance/end",
  [],
  null,
  ({ actor }) => maint.endNow(actor),
  200,
);
/* LMS040 */
ep(registryLms38Router, "get", "/deployments", [], null, ({ actor }) => deploys.history(actor));
ep(registryLms38Router, "get", "/deployments/current", [], null, async () => deploys.current());
ep(
  registryLms38Router,
  "post",
  "/deployments/:id/note",
  [],
  z.object({ note: z.string() }),
  ({ actor, id, body }) => deploys.annotate(actor, id, body.note),
  200,
);
ep(registryLms38Router, "get", "/deployments/compare", [], null, ({ actor, q }) =>
  deploys.compare(actor, q("from") ?? "", q("to") ?? ""),
);
