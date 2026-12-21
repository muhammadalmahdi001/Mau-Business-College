// A42 ACC — mounted at /api/registry-acc42. Source audits, media alternatives (captions, transcripts, audio description, languages), document guidance, text presentation, exam arrangements, alternative assessment formats, accommodation confidentiality, issue reporting and remediation, assistive-technology tests, WCAG runs and the audit report. Report endpoints return JSON, or a download with ?format=csv|pdf|xlsx.
import { Router } from "express";
import { z } from "zod/v3";
import { ep, STAFF_ALL } from "./a33-route-kit.js";
import { sendTable, sourceTable } from "../lib/a42-kit.js";
import * as kbd from "../lib/keyboard-accessible-navigation-service.js";
import * as sr from "../lib/screen-reader-compatibility-service.js";
import * as sem from "../lib/semantic-page-structure-service.js";
import * as alt from "../lib/image-alt-text-service.js";
import * as labels from "../lib/accessible-form-labels-service.js";
import * as focus from "../lib/visible-focus-indicators-service.js";
import * as contrast from "../lib/colour-contrast-service.js";
import * as caps from "../lib/video-captions-service.js";
import * as trans from "../lib/lesson-transcripts-service.js";
import * as ad from "../lib/audio-description-service.js";
import * as lang from "../lib/language-alternative-service.js";
import * as docs from "../lib/accessible-document-guidance-service.js";
import * as text from "../lib/adjustable-text-presentation-service.js";
import * as motion from "../lib/reduced-motion-support-service.js";
import * as authn from "../lib/accessible-authentication-service.js";
import * as exam from "../lib/accessible-examination-workflow-service.js";
import * as altfmt from "../lib/alternative-assessment-format-service.js";
import * as conf from "../lib/accommodation-confidentiality-service.js";
import * as issues from "../lib/accessibility-issue-reporting-service.js";
import * as rem from "../lib/accessibility-remediation-tracking-service.js";
import * as at from "../lib/assistive-technology-testing-service.js";
import * as wcag from "../lib/wcag-conformance-testing-service.js";
import * as mobile from "../lib/mobile-accessibility-service.js";
import * as media from "../lib/accessible-multimedia-playback-service.js";
import * as tables from "../lib/accessible-table-and-visualisation-service.js";
import * as notif from "../lib/accessible-notification-delivery-service.js";
import * as report from "../lib/accessibility-audit-reporting-service.js";
import * as gaps from "../lib/media-alternatives-gap-service.js";
export const registryAcc42Router = Router();
const o = (q: (k: string) => string | undefined) => ({
  page: q("page"),
  sub: q("sub"),
  limit: q("limit") ? Number(q("limit")) : undefined,
});
const dl = async (res: any, key: string, title: string, a: any, fmt?: string) => {
  if (fmt) {
    await sendTable(res, sourceTable(key, title, a), fmt);
    return true;
  }
  return false;
};
/* ACC001-007, 014, 024, 027, 028, 029 — source audits */
ep(
  registryAcc42Router,
  "get",
  "/audit/keyboard",
  [...STAFF_ALL],
  null,
  async ({ actor, q, res }) => {
    const a = kbd.audit(actor, o(q));
    return (await dl(res, "kbd", "Keyboard audit", a, q("format"))) ? undefined : a;
  },
);
ep(registryAcc42Router, "get", "/audit/screen-reader", [...STAFF_ALL], null, async ({ actor, q }) =>
  sr.audit(actor, o(q)),
);
ep(registryAcc42Router, "get", "/audit/structure", [...STAFF_ALL], null, async ({ actor, q }) =>
  sem.audit(actor, { page: q("page") }),
);
ep(
  registryAcc42Router,
  "get",
  "/audit/alt-text",
  [...STAFF_ALL],
  null,
  async ({ actor, q, res }) => {
    const a = alt.audit(actor, o(q));
    return (await dl(res, "alt", "Image alt-text audit", a as never, q("format"))) ? undefined : a;
  },
);
ep(
  registryAcc42Router,
  "get",
  "/audit/form-labels",
  [...STAFF_ALL],
  null,
  async ({ actor, q, res }) => {
    const a = labels.audit(actor, o(q));
    return (await dl(res, "labels", "Form label audit", a as never, q("format"))) ? undefined : a;
  },
);
ep(registryAcc42Router, "get", "/audit/focus", [...STAFF_ALL], null, async ({ actor, q }) =>
  focus.audit(actor, o(q)),
);
ep(registryAcc42Router, "get", "/audit/contrast", [...STAFF_ALL], null, async ({ actor }) =>
  contrast.audit(actor),
);
ep(registryAcc42Router, "get", "/contrast/check", [], null, async ({ q }) =>
  contrast.check(q("fg") ?? "", q("bg") ?? "", q("large") === "true"),
);
ep(registryAcc42Router, "get", "/audit/motion", [...STAFF_ALL], null, async ({ actor, q }) =>
  motion.audit(actor, o(q)),
);
ep(registryAcc42Router, "get", "/audit/authentication", [...STAFF_ALL], null, async ({ actor }) =>
  authn.audit(actor),
);
ep(registryAcc42Router, "get", "/audit/mobile", [...STAFF_ALL], null, async ({ actor, q }) =>
  mobile.audit(actor, o(q)),
);
ep(registryAcc42Router, "get", "/audit/media", [...STAFF_ALL], null, async ({ actor, q }) =>
  media.audit(actor, o(q)),
);
ep(registryAcc42Router, "get", "/audit/tables", [...STAFF_ALL], null, async ({ actor, q }) =>
  tables.audit(actor, o(q)),
);
ep(registryAcc42Router, "get", "/audit/notifications", [...STAFF_ALL], null, async ({ actor, q }) =>
  notif.audit(actor, o(q)),
);
ep(
  registryAcc42Router,
  "post",
  "/chart-description",
  [],
  z.object({
    series: z
      .array(
        z.object({
          name: z.string().min(1).max(60),
          points: z.array(z.object({ label: z.string().max(60), value: z.number() })).max(500),
        }),
      )
      .min(1)
      .max(6),
    unit: z.string().max(20).optional(),
  }),
  async ({ body }) => tables.describeSeries(body.series, body.unit),
  200,
);
/* ACC004 fixer */
ep(registryAcc42Router, "get", "/alt-text/missing", [...STAFF_ALL], null, async ({ actor, q }) =>
  alt.lessonsMissing(actor, q("courseId")),
);
ep(
  registryAcc42Router,
  "put",
  "/alt-text/:id/:blockId",
  ["TRAINER", "SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "PRINCIPAL", "REGISTRAR"],
  z.object({ alt: z.string().min(3).max(300) }),
  ({ actor, id, body, req }) => alt.setAlt(actor, id, String(req.params.blockId), body.alt),
);
/* ACC008-010, 022 — lesson media alternatives */
const altBody = z.object({
  language: z.string().max(12).optional(),
  body: z.string().max(200_000).optional(),
  url: z.string().url().max(500).optional(),
  mediaAssetId: z.string().max(40).optional(),
  publish: z.boolean().optional(),
});
ep(registryAcc42Router, "get", "/lessons/:id/alternatives", [], null, async ({ id, actor }) => {
  const rows = (await import("../lib/a42-acc-core.js")).listFor;
  const all = await rows(id);
  return {
    alternatives: actor.role === "STUDENT" ? all.filter((a) => a.status === "published") : all,
  };
});
ep(
  registryAcc42Router,
  "put",
  "/lessons/:id/captions",
  ["TRAINER", "SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "PRINCIPAL", "REGISTRAR"],
  altBody.extend({ body: z.string().min(5).max(200_000) }),
  ({ actor, id, body }) => caps.save(actor, id, body as never),
  200,
);
ep(
  registryAcc42Router,
  "post",
  "/lessons/:id/captions/check",
  ["TRAINER", "SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "PRINCIPAL", "REGISTRAR"],
  z.object({ body: z.string().min(5).max(200_000) }),
  ({ id, body }) => caps.check(id, body.body),
  200,
);
ep(
  registryAcc42Router,
  "put",
  "/lessons/:id/transcript",
  ["TRAINER", "SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "PRINCIPAL", "REGISTRAR"],
  altBody.extend({ body: z.string().min(5).max(200_000) }),
  ({ actor, id, body }) => trans.save(actor, id, body as never),
  200,
);
ep(
  registryAcc42Router,
  "put",
  "/lessons/:id/audio-description",
  ["TRAINER", "SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "PRINCIPAL", "REGISTRAR"],
  altBody,
  ({ actor, id, body }) => ad.save(actor, id, body),
  200,
);
ep(
  registryAcc42Router,
  "put",
  "/lessons/:id/language",
  ["TRAINER", "SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "PRINCIPAL", "REGISTRAR"],
  altBody.extend({ kind: z.string().max(30), language: z.string().min(2).max(12) }),
  ({ actor, id, body }) => lang.save(actor, id, body as never),
  200,
);
ep(
  registryAcc42Router,
  "get",
  "/lessons/:id/language-coverage",
  [...STAFF_ALL],
  null,
  async ({ id }) => lang.coverage(id),
);
ep(registryAcc42Router, "get", "/lessons/:id/playback", [], null, async ({ actor, id, q }) =>
  media.forLearner(actor, id, q("language")),
);
ep(
  registryAcc42Router,
  "post",
  "/alternatives/:id/publish",
  ["TRAINER", "SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "PRINCIPAL", "REGISTRAR"],
  null,
  async ({ actor, id }) =>
    (await import("../lib/a42-acc-core.js")).setStatus(actor, id, "published"),
  200,
);
ep(
  registryAcc42Router,
  "post",
  "/alternatives/:id/unpublish",
  ["TRAINER", "SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "PRINCIPAL", "REGISTRAR"],
  null,
  async ({ actor, id }) => (await import("../lib/a42-acc-core.js")).setStatus(actor, id, "draft"),
  200,
);
ep(
  registryAcc42Router,
  "delete",
  "/alternatives/:id",
  ["TRAINER", "SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "PRINCIPAL", "REGISTRAR"],
  null,
  async ({ actor, id }) => (await import("../lib/a42-acc-core.js")).removeAlternative(actor, id),
);
ep(registryAcc42Router, "get", "/media-gaps", [...STAFF_ALL], null, async ({ actor, q, res }) => {
  if (q("format")) {
    await sendTable(
      res,
      await gaps.asTable(actor, { courseId: q("courseId"), language: q("language") }),
      q("format"),
    );
    return;
  }
  return gaps.report(actor, { courseId: q("courseId"), language: q("language") });
});
/* ACC011 */
ep(registryAcc42Router, "get", "/documents/guide", [], null, async () => docs.guide());
ep(
  registryAcc42Router,
  "post",
  "/documents/check",
  [
    "TRAINER",
    "SUPER_ADMIN",
    "ICT_ADMIN",
    "QA_OFFICER",
    "PRINCIPAL",
    "REGISTRAR",
    "PROGRAMME_COORDINATOR",
    "DEPARTMENT_HEAD",
  ],
  z.object({
    title: z.string().min(3).max(200),
    lessonId: z.string().max(40).optional(),
    mediaAssetId: z.string().max(40).optional(),
    answers: z.record(z.union([z.boolean(), z.literal("na")])),
  }),
  ({ actor, body }) => docs.check(actor, body),
);
ep(registryAcc42Router, "get", "/documents/history", [...STAFF_ALL], null, async ({ q }) =>
  docs.history(q("lessonId")),
);
/* ACC012, ACC013 */
ep(registryAcc42Router, "get", "/text-presentation", [], null, async ({ actor }) =>
  text.get(actor),
);
ep(
  registryAcc42Router,
  "put",
  "/text-presentation",
  [],
  z.object({
    letterSpacing: z.number().optional(),
    wordSpacing: z.number().optional(),
    paragraphSpacing: z.number().optional(),
    lineHeight: z.number().optional(),
    maxLineChars: z.number().int().optional(),
    fontFamily: z.string().max(20).optional(),
    textAlign: z.string().max(10).optional(),
  }),
  ({ actor, body }) => text.set(actor, body),
  200,
);
ep(registryAcc42Router, "delete", "/text-presentation", [], null, async ({ actor }) =>
  text.reset(actor),
);
ep(registryAcc42Router, "get", "/text-presentation/preset/:id", [], null, async ({ id }) =>
  text.preset(id),
);
ep(registryAcc42Router, "get", "/motion", [], null, async ({ actor, q }) =>
  motion.forUser(actor, q("system") === "reduce"),
);
/* ACC015, ACC017, ACC030 */
const arr = z.object({
  restBreakMinutes: z.number().int().min(0).max(120).optional(),
  reader: z.boolean().optional(),
  scribe: z.boolean().optional(),
  separateRoom: z.boolean().optional(),
  assistiveTech: z.array(z.string().max(60)).max(10).optional(),
  paperFormat: z.string().max(30).optional(),
});
ep(
  registryAcc42Router,
  "post",
  "/exams/:id/arrangements/:studentUserId",
  [...STAFF_ALL],
  arr,
  ({ actor, id, body, req }) => exam.request(actor, id, String(req.params.studentUserId), body),
);
ep(
  registryAcc42Router,
  "post",
  "/arrangements/:id/decide",
  [...STAFF_ALL],
  z.object({ status: z.string().max(20) }),
  ({ actor, id, body }) => exam.decide(actor, id, body.status),
  200,
);
ep(registryAcc42Router, "get", "/exams/:id/my-arrangements", [], null, async ({ actor, id }) =>
  exam.mine(actor, id),
);
ep(
  registryAcc42Router,
  "get",
  "/exams/:id/arrangement-roster",
  [...STAFF_ALL],
  null,
  async ({ actor, id }) => exam.roster(actor, id),
);
ep(
  registryAcc42Router,
  "post",
  "/assessments/:id/alternative-format",
  [],
  z.object({
    format: z.string().max(30),
    barrier: z.string().max(30),
    reason: z.string().min(10).max(1000),
    studentUserId: z.string().max(40).optional(),
  }),
  ({ actor, id, body }) => altfmt.request(actor, id, body),
);
ep(
  registryAcc42Router,
  "post",
  "/alternative-format/:id/decide",
  [...STAFF_ALL],
  z.object({ status: z.enum(["approved", "declined"]), note: z.string().max(500).optional() }),
  ({ actor, id, body }) => altfmt.decide(actor, id, body.status, body.note),
  200,
);
ep(
  registryAcc42Router,
  "get",
  "/assessments/:id/alternative-format",
  [],
  null,
  async ({ actor, id }) => altfmt.forAssessment(actor, id),
);
ep(
  registryAcc42Router,
  "get",
  "/alternative-format/pending",
  [...STAFF_ALL],
  null,
  async ({ actor }) => altfmt.pending(actor),
);
ep(registryAcc42Router, "get", "/accommodations/who-saw-mine", [], null, async ({ actor }) =>
  conf.whoSawMine(actor),
);
ep(
  registryAcc42Router,
  "get",
  "/accommodations/access-log",
  [...STAFF_ALL],
  null,
  async ({ actor, q }) => conf.accessLog(actor, q("subject")),
);
ep(
  registryAcc42Router,
  "get",
  "/accommodations/access-summary",
  [...STAFF_ALL],
  null,
  async ({ actor, q }) => conf.summary(actor, q("days") ? Number(q("days")) : 30),
);
/* ACC019, ACC021 */
ep(registryAcc42Router, "get", "/issues/categories", [], null, async () => issues.categories());
ep(
  registryAcc42Router,
  "post",
  "/issues",
  [],
  z.object({
    page: z.string().min(1).max(300),
    category: z.string().max(30),
    description: z.string().min(10).max(2000),
    assistiveTech: z.string().max(120).optional(),
    courseId: z.string().max(40).optional(),
    severity: z.string().max(10).optional(),
  }),
  ({ actor, body }) => issues.report(actor, body),
);
ep(registryAcc42Router, "get", "/issues/mine", [], null, async ({ actor }) => issues.mine(actor));
ep(registryAcc42Router, "get", "/issues", [...STAFF_ALL], null, async ({ actor, q }) =>
  issues.list(actor, {
    status: q("status"),
    severity: q("severity"),
    page: q("page") ? Number(q("page")) : undefined,
  }),
);
ep(
  registryAcc42Router,
  "post",
  "/issues/:id/move",
  [...STAFF_ALL],
  z.object({ status: z.string().max(20), note: z.string().max(500).optional() }),
  ({ actor, id, body }) => issues.move(actor, id, body.status, body.note),
  200,
);
ep(
  registryAcc42Router,
  "post",
  "/issues/:id/tasks",
  [...STAFF_ALL],
  z.object({
    action: z.string().min(5).max(500),
    ownerId: z.string().max(40),
    dueAt: z
      .string()
      .datetime()
      .transform((v) => new Date(v))
      .optional(),
  }),
  ({ actor, id, body }) => rem.add(actor, id, body),
);
ep(
  registryAcc42Router,
  "post",
  "/tasks/:id/advance",
  [...STAFF_ALL],
  z.object({ to: z.string().max(20), note: z.string().max(500).optional() }),
  ({ actor, id, body }) => rem.advance(actor, id, body.to, body.note),
  200,
);
ep(registryAcc42Router, "get", "/tasks", [...STAFF_ALL], null, async ({ actor, q }) =>
  rem.list(actor, { issueId: q("issueId"), status: q("status"), mine: q("mine") === "true" }),
);
ep(registryAcc42Router, "get", "/tasks/summary", [...STAFF_ALL], null, async ({ actor }) =>
  rem.summary(actor),
);
/* ACC025, ACC026 */
ep(registryAcc42Router, "get", "/at/matrix", [...STAFF_ALL], null, async () => at.matrix());
ep(
  registryAcc42Router,
  "post",
  "/at/results",
  [...STAFF_ALL],
  z.object({
    tool: z.string().max(30),
    toolVersion: z.string().max(40).optional(),
    platform: z.string().max(80),
    page: z.string().max(200),
    task: z.string().max(300),
    outcome: z.string().max(20),
    notes: z.string().max(1000).optional(),
    testedAt: z
      .string()
      .datetime()
      .transform((v) => new Date(v))
      .optional(),
  }),
  ({ actor, body }) => at.record(actor, body),
);
ep(registryAcc42Router, "get", "/at/results", [...STAFF_ALL], null, async ({ actor, q }) =>
  at.results(actor, { tool: q("tool"), outcome: q("outcome") }),
);
ep(registryAcc42Router, "get", "/at/coverage", [...STAFF_ALL], null, async ({ actor }) =>
  at.coverage(actor),
);
ep(
  registryAcc42Router,
  "post",
  "/at/raise-failures",
  [...STAFF_ALL],
  null,
  async ({ actor }) => at.raiseFailures(actor),
  200,
);
ep(
  registryAcc42Router,
  "post",
  "/wcag/run",
  [...STAFF_ALL],
  z.object({ manual: z.record(z.enum(["pass", "fail"])).optional() }),
  ({ actor, body }) => wcag.run(actor, body.manual ?? {}),
);
ep(registryAcc42Router, "get", "/wcag/latest", [...STAFF_ALL], null, async ({ actor }) =>
  wcag.latest(actor),
);
ep(registryAcc42Router, "get", "/wcag/history", [...STAFF_ALL], null, async ({ actor }) =>
  wcag.history(actor),
);
/* ACC020, ACC029 */
ep(registryAcc42Router, "get", "/report", [...STAFF_ALL], null, async ({ actor, q, res }) => {
  if (q("format")) {
    await sendTable(res, await report.asTable(actor), q("format"));
    return;
  }
  return report.report(actor);
});
ep(
  registryAcc42Router,
  "post",
  "/notification/shape",
  [],
  z.object({
    title: z.string().max(200),
    body: z.string().max(1000),
    severity: z.enum(["info", "success", "warning", "error"]).optional(),
  }),
  ({ actor, body }) => notif.forUser(actor, body),
  200,
);
