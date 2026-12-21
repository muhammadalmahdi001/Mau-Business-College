// A45 INTG — mounted at /api/registry-intg45 (signed-in) and /api/intg45-public (providers calling us, sign-in start/callback). INTG002 INTG006 INTG007 INTG009 INTG015 INTG016 INTG017 INTG018 INTG022 INTG023 INTG024 INTG026 INTG035 INTG043 INTG049.
import { Router } from "express";
import { z } from "zod/v3";
import { ep, sendError } from "./a33-route-kit.js";
import { ALL_ROLES } from "./../lib/a45-tst-rules.js";
import { timingSafeEqual } from "node:crypto";
import * as sso from "../lib/institutional-identity-sso-service.js";
import * as terms from "../lib/academic-term-synchronization-service.js";
import * as timetable from "../lib/master-timetable-integration-service.js";
import * as completion from "../lib/course-completion-synchronization-service.js";
import * as email from "../lib/email-service-integration-service.js";
import * as sms from "../lib/sms-gateway-integration-service.js";
import * as push from "../lib/push-notification-integration-service.js";
import * as payments from "../lib/payment-status-integration-service.js";
import * as calendar from "../lib/calendar-app-integration-service.js";
import * as storage from "../lib/document-storage-integration-service.js";
import * as video from "../lib/video-hosting-integration-service.js";
import * as helpdesk from "../lib/helpdesk-integration-service.js";
import * as sheets from "../lib/spreadsheet-import-export-service.js";
import * as alerts from "../lib/integration-failure-alerts-service.js";
import * as testEnv from "../lib/integration-test-environments-service.js";

export const registryIntg45Router = Router();
export const intg45PublicRouter = Router();
const R = registryIntg45Router;
const ADMIN = ["SUPER_ADMIN", "ICT_ADMIN"] as const,
  REG = ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "PRINCIPAL", "DEPUTY_PRINCIPAL"] as const,
  VIEW = [
    "SUPER_ADMIN",
    "ICT_ADMIN",
    "QA_OFFICER",
    "AUDITOR",
    "REGISTRAR",
    "PRINCIPAL",
    "DEPUTY_PRINCIPAL",
  ] as const;
const DEV = ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "AUDITOR"] as const,
  TEACH = [
    "TRAINER",
    "SUPER_ADMIN",
    "ICT_ADMIN",
    "PROGRAMME_COORDINATOR",
    "REGISTRAR",
    "PRINCIPAL",
  ] as const,
  ANY = ALL_ROLES;
const num = (v: string | undefined) => (v ? Number(v) : undefined);
const term = z.object({
  programmeId: z.string().max(40),
  semesterNumber: z.number().int(),
  academicYear: z.string().max(9),
  startDate: z.string().max(30),
  endDate: z.string().max(30),
  registrationOpen: z.string().max(30).optional(),
  registrationClose: z.string().max(30).optional(),
  assessmentStart: z.string().max(30).optional(),
  assessmentEnd: z.string().max(30).optional(),
  resultsDueDate: z.string().max(30).optional(),
  termWeeks: z.number().int().optional(),
});
const slot = z.object({
  externalId: z.string().max(80),
  courseCode: z.string().max(30).nullable().optional(),
  title: z.string().max(150),
  kind: z.string().max(20).optional(),
  venue: z.string().max(80).nullable().optional(),
  trainerUserId: z.string().max(40).nullable().optional(),
  startsAt: z.string().max(30),
  endsAt: z.string().max(30),
});

/* INTG002 SSO (admin side) */
ep(
  R,
  "put",
  "/sso",
  ADMIN,
  z.object({
    key: z.string().max(30),
    issuer: z.string().max(300),
    authUrl: z.string().max(500),
    tokenUrl: z.string().max(500),
    userinfoUrl: z.string().max(500).nullable().optional(),
    clientId: z.string().max(200),
    clientSecret: z.string().max(500).optional(),
    emailDomains: z.array(z.string().max(100)).max(10),
    roleMap: z.record(z.string()).optional(),
    enabled: z.boolean().optional(),
  }),
  ({ actor, body }) => sso.configure(actor, body),
  200,
);
ep(R, "get", "/sso", ADMIN, null, ({ actor }) => sso.adminList(actor));
ep(R, "delete", "/sso/links/:id", ADMIN, null, ({ actor, id }) => sso.unlink(actor, id));
/* INTG006 terms */
ep(
  R,
  "post",
  "/terms/sync",
  REG,
  z.object({
    terms: z.array(term).max(500),
    dryRun: z.boolean().optional(),
    source: z.string().max(30).optional(),
  }),
  ({ actor, body }) => terms.sync(actor, body.terms, { dryRun: body.dryRun, source: body.source }),
  200,
);
ep(R, "get", "/terms/sync-runs", VIEW, null, ({ actor, q }) => terms.runs(actor, num(q("limit"))));
/* INTG007 timetable */
ep(
  R,
  "post",
  "/timetable/import",
  REG,
  z.object({
    source: z.string().max(30),
    slots: z.array(slot).max(3000),
    dryRun: z.boolean().optional(),
    fullFeed: z.boolean().optional(),
  }),
  ({ actor, body }) =>
    timetable.importSlots(actor, body.slots, {
      source: body.source,
      dryRun: body.dryRun,
      fullFeed: body.fullFeed,
    }),
  200,
);
ep(R, "get", "/timetable/conflicts", VIEW, null, ({ actor }) => timetable.conflicts(actor));
ep(R, "get", "/timetable/upcoming", ANY, null, ({ actor, q }) =>
  timetable.upcoming(actor, num(q("days"))),
);
ep(R, "get", "/timetable/runs", VIEW, null, ({ actor, q }) =>
  timetable.runs(actor, num(q("limit"))),
);
/* INTG009 completions */
ep(R, "post", "/completions/enqueue/:id", REG, null, ({ actor, id }) =>
  completion.enqueue(actor, id),
);
ep(R, "post", "/completions/flush", REG, null, ({ actor }) => completion.flush(actor), 200);
ep(
  R,
  "post",
  "/completions/:id/retry",
  REG,
  null,
  ({ actor, id }) => completion.retry(actor, id),
  200,
);
ep(R, "get", "/completions", VIEW, null, ({ actor, q }) =>
  completion.queue(actor, q("status") || "pending", num(q("limit"))),
);
ep(R, "get", "/completions/summary", VIEW, null, ({ actor }) => completion.summary(actor));
/* INTG015 email */
ep(
  R,
  "post",
  "/email/send",
  REG,
  z.object({
    userId: z.string().max(40),
    templateKey: z.string().max(30).optional(),
    subject: z.string().max(200).optional(),
    body: z.string().max(5000).optional(),
    vars: z.record(z.string().max(200)).optional(),
    urgent: z.boolean().optional(),
  }),
  ({ actor, body }) => email.send(actor, body),
  200,
);
ep(
  R,
  "post",
  "/email/bounce",
  ADMIN,
  z.object({ email: z.string().max(254), smtpCode: z.number().int() }),
  ({ actor, body }) => email.bounce(actor, body.email, body.smtpCode),
  200,
);
ep(
  R,
  "post",
  "/email/unsuppress",
  ADMIN,
  z.object({ email: z.string().max(254) }),
  ({ actor, body }) => email.unsuppress(actor, body.email),
  200,
);
ep(R, "get", "/email/status", VIEW, null, async () => email.status());
ep(R, "get", "/email/log", VIEW, null, ({ actor, q }) => email.log(actor, num(q("limit"))));
ep(R, "get", "/email/suppressed", VIEW, null, ({ actor }) => email.suppressed(actor));
/* INTG016 SMS */
ep(
  R,
  "post",
  "/sms/send",
  REG,
  z.object({
    userId: z.string().max(40),
    text: z.string().max(1000),
    urgent: z.boolean().optional(),
  }),
  ({ actor, body }) => sms.send(actor, body),
  200,
);
ep(
  R,
  "post",
  "/sms/preview",
  ANY,
  z.object({ text: z.string().max(1000) }),
  async ({ body }) => sms.preview(body.text),
  200,
);
ep(
  R,
  "put",
  "/sms/opt-out",
  ANY,
  z.object({ optOut: z.boolean() }),
  ({ actor, body }) => sms.optOut(actor.id, body.optOut),
  200,
);
ep(R, "get", "/sms/mine", ANY, null, ({ actor }) => sms.myStatus(actor.id));
ep(R, "get", "/sms/log", VIEW, null, ({ actor, q }) => sms.log(actor, num(q("limit"))));
ep(R, "get", "/sms/stats", VIEW, null, ({ actor, q }) => sms.stats(actor, num(q("days"))));
/* INTG017 push */
ep(R, "get", "/push/key", ANY, null, async () => push.publicKey());
ep(
  R,
  "post",
  "/push/send",
  REG,
  z.object({
    userId: z.string().max(40),
    title: z.string().max(100),
    body: z.string().max(300),
    url: z.string().max(300).optional(),
  }),
  ({ actor, body }) =>
    push.send(actor, body.userId, { title: body.title, body: body.body, url: body.url }),
  200,
);
ep(R, "get", "/push/log", VIEW, null, ({ actor, q }) => push.log(actor, num(q("limit"))));
ep(R, "get", "/push/stats", VIEW, null, ({ actor, q }) => push.stats(actor, num(q("days"))));
/* INTG018 payments (staff side) */
ep(
  R,
  "get",
  "/payments/held",
  ["SUPER_ADMIN", "ICT_ADMIN", "FINANCE_OFFICER", "ACCOUNTANT", "AUDITOR"],
  null,
  ({ actor, q }) => payments.held(actor, num(q("limit"))),
);
ep(R, "get", "/payments/events", VIEW, null, ({ actor, q }) =>
  payments.events(actor, num(q("limit"))),
);
ep(R, "get", "/payments/stats", VIEW, null, ({ actor, q }) =>
  payments.stats(actor, num(q("days"))),
);
/* INTG022 calendar */
ep(
  R,
  "post",
  "/calendar/connect",
  ANY,
  z.object({ provider: z.string().max(10), scope: z.string().max(12).optional() }),
  ({ actor, body }) => calendar.connect(actor, body.provider, body.scope),
);
ep(R, "get", "/calendar/connections", ANY, null, ({ actor }) => calendar.mine(actor));
ep(R, "delete", "/calendar/connections/:id", ANY, null, ({ actor, id }) =>
  calendar.disconnect(actor, id),
);
ep(R, "get", "/calendar/usage", VIEW, null, ({ actor }) => calendar.usage(actor));
/* INTG023 document storage */
ep(
  R,
  "post",
  "/storage/uploads",
  ANY,
  z.object({
    ownerType: z.string().max(15),
    ownerRef: z.string().max(60),
    fileName: z.string().max(200),
    mimeType: z.string().max(120),
    bytes: z.number().int(),
  }),
  ({ actor, body }) => storage.requestUpload(actor, body),
);
ep(
  R,
  "post",
  "/storage/uploads/:id/confirm",
  ANY,
  z.object({ sha256: z.string().max(64).optional() }),
  ({ actor, id, body }) => storage.confirm(actor, id, body.sha256),
  200,
);
ep(R, "get", "/storage/documents/:id/download", ANY, null, ({ actor, id }) =>
  storage.downloadUrl(actor, id),
);
ep(R, "delete", "/storage/documents/:id", ANY, null, ({ actor, id }) => storage.remove(actor, id));
ep(R, "get", "/storage/documents", ANY, null, ({ actor, q }) =>
  storage.list(actor, q("ownerType") ?? "", q("ownerRef") ?? ""),
);
ep(R, "get", "/storage/usage", VIEW, null, ({ actor }) => storage.usage(actor));
/* INTG024 video */
ep(
  R,
  "post",
  "/video/preview",
  TEACH,
  z.object({ url: z.string().max(500) }),
  async ({ body }) => video.preview(body.url),
  200,
);
ep(
  R,
  "post",
  "/lessons/:id/videos",
  TEACH,
  z.object({ url: z.string().max(500), title: z.string().max(150) }),
  ({ actor, id, body }) => video.attach(actor, id, body),
);
ep(R, "get", "/lessons/:id/videos", ANY, null, ({ actor, id }) => video.forLesson(actor, id));
ep(R, "delete", "/videos/:id", TEACH, null, ({ actor, id }) => video.remove(actor, id));
ep(R, "post", "/videos/:id/check", TEACH, null, ({ actor, id }) => video.check(actor, id), 200);
ep(R, "get", "/videos/broken", VIEW, null, ({ actor, q }) => video.broken(actor, num(q("limit"))));
/* INTG026 helpdesk */
ep(
  R,
  "post",
  "/helpdesk/tickets",
  ANY,
  z.object({
    category: z.string().max(20),
    subject: z.string().max(200),
    body: z.string().max(6000),
  }),
  ({ actor, body }) => helpdesk.raise(actor, body),
);
ep(R, "get", "/helpdesk/tickets/mine", ANY, null, ({ actor }) => helpdesk.mine(actor));
ep(R, "get", "/helpdesk/tickets", VIEW, null, ({ actor, q }) =>
  helpdesk.queue(actor, q("status") || "queued", num(q("limit"))),
);
ep(R, "post", "/helpdesk/retry", ADMIN, null, ({ actor }) => helpdesk.retryQueued(actor), 200);
ep(R, "get", "/helpdesk/options", ANY, null, async () => helpdesk.categories());
/* INTG035 spreadsheets */
ep(
  R,
  "post",
  "/sheets/:id/import",
  REG,
  z.object({ csv: z.string().max(2_000_000), dryRun: z.boolean().optional() }),
  ({ actor, id, body }) => sheets.importCsv(actor, id, body.csv, body.dryRun ?? true),
  200,
);
ep(R, "get", "/sheets/:id/export", REG, null, ({ actor, id }) => sheets.exportCsv(actor, id));
ep(R, "get", "/sheets/:id/template", REG, null, async ({ id }) => sheets.template(id));
ep(R, "get", "/sheets-jobs", VIEW, null, ({ actor, q }) => sheets.jobs(actor, num(q("limit"))));
/* INTG043 failure alerts */
ep(R, "get", "/alerts/status", VIEW, null, ({ actor }) => alerts.status(actor));
ep(R, "get", "/alerts/rules", VIEW, null, ({ actor }) => alerts.rules(actor));
ep(
  R,
  "put",
  "/alerts/rules/:id",
  ADMIN,
  z.object({
    threshold: z.number().int(),
    cooldownMin: z.number().int(),
    notifyRoles: z.array(z.string().max(40)).max(10),
    enabled: z.boolean().optional(),
  }),
  ({ actor, id, body }) => alerts.setRule(actor, id, body),
  200,
);
ep(R, "get", "/alerts/history", VIEW, null, ({ actor, q }) =>
  alerts.history(actor, q("key"), num(q("limit"))),
);
ep(
  R,
  "post",
  "/alerts/:id/resolve",
  ADMIN,
  null,
  ({ actor, id }) => alerts.resolve(actor, id),
  200,
);
/* INTG049 test environments */
ep(
  R,
  "post",
  "/test-environments",
  DEV,
  z.object({
    name: z.string().max(80),
    days: z.number().int().optional(),
    mode: z.string().max(10).optional(),
    withSandbox: z.boolean().optional(),
    overrides: z.record(z.boolean()).optional(),
  }),
  ({ actor, body }) => testEnv.create(actor, body),
);
ep(R, "get", "/test-environments", DEV, null, ({ actor }) => testEnv.list(actor));
ep(
  R,
  "post",
  "/test-environments/:id/run",
  DEV,
  z.object({ provider: z.string().max(12), input: z.string().max(2000) }),
  ({ actor, id, body }) => testEnv.run(actor, id, body.provider, body.input),
  200,
);
ep(
  R,
  "post",
  "/test-environments/:id/run-all",
  DEV,
  null,
  ({ actor, id }) => testEnv.runAll(actor, id),
  200,
);
ep(R, "get", "/test-environments/:id/history", DEV, null, ({ actor, id, q }) =>
  testEnv.history(actor, id, num(q("limit"))),
);
ep(R, "delete", "/test-environments/:id", DEV, null, ({ actor, id }) => testEnv.revoke(actor, id));

/* Public: providers calling us, and sign-in. The payment webhook is parsed raw in index.ts so the signature covers the exact bytes. */
const same = (a: string, b: string) =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
intg45PublicRouter.post("/payments/webhook", async (req, res) => {
  try {
    const raw = Buffer.isBuffer(req.body)
      ? req.body.toString("utf8")
      : JSON.stringify(req.body ?? {});
    res.json(await payments.receive(raw, String(req.headers["x-signature"] ?? "") || undefined));
  } catch (e) {
    sendError(res, e);
  }
});
intg45PublicRouter.post("/helpdesk/status", async (req, res) => {
  try {
    const want = process.env.HELPDESK_WEBHOOK_SECRET ?? "";
    const got = String(req.headers["x-helpdesk-secret"] ?? "");
    const b = z.object({ ref: z.string().max(60), status: z.string().max(10) }).parse(req.body);
    res.json(await helpdesk.updateStatus(want.length >= 16 && same(got, want), b.ref, b.status));
  } catch (e) {
    sendError(res, e);
  }
});
intg45PublicRouter.get("/sso/providers", async (_req, res) => {
  try {
    res.json(await sso.providers());
  } catch (e) {
    sendError(res, e);
  }
});
intg45PublicRouter.post("/sso/:id/start", async (req, res) => {
  try {
    const b = z.object({ redirectUri: z.string().max(500) }).parse(req.body);
    res.json(await sso.start(req.params.id, b.redirectUri));
  } catch (e) {
    sendError(res, e);
  }
});
intg45PublicRouter.post("/sso/:id/callback", async (req, res) => {
  try {
    const b = z
      .object({
        code: z.string().max(2000),
        state: z.string().max(100),
        redirectUri: z.string().max(500),
      })
      .parse(req.body);
    res.json(await sso.callback({ key: req.params.id, ...b }));
  } catch (e) {
    sendError(res, e);
  }
});
