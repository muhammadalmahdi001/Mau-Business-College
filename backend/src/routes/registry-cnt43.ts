// A43 CNT — mounted at /api/registry-cnt43. Content authoring and delivery: archive, rich text, tables, embeds, maths, prerequisites, time, annotations, comparison, co-editing, release, visibility, expiry, reuse, ownership, licence, attribution, citations, accessibility, review, export, print, translation, localisation, activities, self-checks, glossary, summary, further reading, objectives, change alerts.
import { Router } from "express";
import { z } from "zod/v3";
import { ep, STAFF_ALL, date } from "./a33-route-kit.js";
import { sendTable } from "../lib/a42-kit.js";
import * as archive from "../lib/lesson-archive-service.js";
import * as rich from "../lib/rich-text-content-editor-service.js";
import * as tables from "../lib/tables-and-formatted-text-service.js";
import * as docEmbed from "../lib/document-embedding-service.js";
import * as presEmbed from "../lib/presentation-embedding-service.js";
import * as interEmbed from "../lib/interactive-content-embedding-service.js";
import * as math from "../lib/mathematical-notation-service.js";
import * as prereq from "../lib/lesson-prerequisites-service.js";
import * as minutes from "../lib/lesson-time-estimate-service.js";
import * as notes from "../lib/trainer-annotations-service.js";
import * as compare from "../lib/content-version-comparison-service.js";
import * as collab from "../lib/collaborative-content-editing-service.js";
import * as release from "../lib/lesson-conditional-release-service.js";
import * as visibility from "../lib/content-visibility-rules-service.js";
import * as expiry from "../lib/content-access-expiry-service.js";
import * as reuse from "../lib/content-reuse-across-courses-service.js";
import * as owner from "../lib/content-ownership-metadata-service.js";
import * as licence from "../lib/content-licensing-metadata-service.js";
import * as attribution from "../lib/source-attribution-service.js";
import * as cite from "../lib/citation-management-service.js";
import * as a11y from "../lib/content-accessibility-checks-service.js";
import * as qa from "../lib/content-quality-review-checklist-service.js";
import * as exporter from "../lib/content-export-service.js";
import * as print from "../lib/print-friendly-lesson-service.js";
import * as translate from "../lib/lesson-translation-service.js";
import * as localise from "../lib/content-localization-service.js";
import * as activities from "../lib/interactive-diagrams-and-activities-service.js";
import * as checks from "../lib/embedded-self-check-questions-service.js";
import * as glossary from "../lib/glossary-and-key-terms-service.js";
import * as summary from "../lib/lesson-summaries-service.js";
import * as reading from "../lib/further-reading-sections-service.js";
import * as objectives from "../lib/learning-objective-display-service.js";
import * as changes from "../lib/content-change-notifications-service.js";
import { pickTable } from "./a43-route-support.js";

export const registryCnt43Router = Router();
const T = ["TRAINER", ...STAFF_ALL];
const R = registryCnt43Router;
const url = z.object({ url: z.string().url().max(600), title: z.string().min(1).max(150) });
void sendTable;
void pickTable;
/* CNT008 archive */
ep(
  R,
  "post",
  "/lessons/:id/archive",
  T,
  z.object({ reason: z.string().min(3).max(300) }),
  ({ actor, id, body }) => archive.archive(actor, id, body.reason),
  200,
);
ep(R, "post", "/lessons/:id/restore", T, null, ({ actor, id }) => archive.restore(actor, id), 200);
ep(R, "get", "/courses/:id/archived-lessons", T, null, ({ actor, id }) =>
  archive.listArchived(actor, id),
);
ep(R, "get", "/lessons/:id/archive-status", [], null, ({ actor, id }) => archive.status(actor, id));
/* CNT009 rich text, CNT011 tables, CNT019 maths */
ep(
  R,
  "post",
  "/rich-text/preview",
  T,
  z.object({ format: z.enum(["html", "markdown"]), content: z.string().max(400_000) }),
  async ({ body }) => rich.preview(body),
  200,
);
ep(
  R,
  "put",
  "/lessons/:id/rich-text",
  T,
  z.object({
    format: z.enum(["html", "markdown"]),
    content: z.string().max(400_000),
    note: z.string().max(200).optional(),
  }),
  ({ actor, id, body }) => rich.save(actor, id, body),
  200,
);
ep(
  R,
  "post",
  "/tables/build",
  T,
  z.object({
    source: z.enum(["markdown", "csv"]),
    content: z.string().max(200_000),
    caption: z.string().max(200).optional(),
    align: z
      .array(z.enum(["left", "right", "center"]))
      .max(20)
      .optional(),
  }),
  async ({ body }) => tables.build(body),
  200,
);
ep(
  R,
  "post",
  "/text/format",
  T,
  z.object({ markdown: z.string().max(200_000) }),
  async ({ body }) => tables.formatText(body.markdown),
  200,
);
ep(
  R,
  "post",
  "/math/check",
  T,
  z.object({ latex: z.string().max(2000), display: z.boolean().optional() }),
  async ({ body }) => math.check(body.latex, body.display),
  200,
);
ep(R, "get", "/lessons/:id/math", [], null, ({ actor, id }) => math.renderLesson(actor, id));
ep(R, "get", "/lessons/:id/math-audit", T, null, ({ actor, id }) => math.auditLesson(actor, id));
/* CNT015/016/018 embeds */
for (const [seg, svc] of [
  ["documents", docEmbed],
  ["presentations", presEmbed],
  ["interactives", interEmbed],
] as const) {
  ep(
    R,
    "post",
    `/embeds/${seg}/check`,
    T,
    z.object({ url: z.string().max(600) }),
    async ({ body }) => svc.check(body.url),
    200,
  );
  ep(R, "post", `/lessons/:id/${seg}`, T, url, ({ actor, id, body }) => svc.add(actor, id, body));
  ep(R, "get", `/lessons/:id/${seg}`, [], null, ({ actor, id }) => svc.list(actor, id));
  ep(R, "delete", `/${seg}/:id`, T, null, ({ actor, id }) => svc.remove(actor, id), 200);
}
/* CNT023, CNT025, CNT030, CNT032 */
ep(
  R,
  "put",
  "/lessons/:id/prerequisites",
  T,
  z.object({ lessonIds: z.array(z.string().max(40)).max(20) }),
  ({ actor, id, body }) => prereq.setPrerequisites(actor, id, body.lessonIds),
  200,
);
ep(R, "get", "/lessons/:id/prerequisites", [], null, ({ actor, id }) => prereq.mine(actor, id));
ep(R, "get", "/lessons/:id/prerequisite-map", T, null, ({ actor, id }) =>
  prereq.forCourse(actor, id),
);
ep(R, "get", "/lessons/:id/time", [], null, ({ actor, id }) => minutes.mine(actor, id));
ep(
  R,
  "put",
  "/lessons/:id/time",
  T,
  z.object({ minutes: z.number().int().min(1).max(600).nullable() }),
  ({ actor, id, body }) => minutes.set(actor, id, body.minutes),
  200,
);
ep(R, "get", "/courses/:id/time-total", [], null, ({ actor, id }) =>
  minutes.courseTotal(actor, id),
);
ep(
  R,
  "post",
  "/lessons/:id/annotations",
  T,
  z.object({
    body: z.string().min(1).max(2000),
    blockRef: z.string().max(80).optional(),
    audience: z.enum(["staff", "learners"]),
  }),
  ({ actor, id, body }) => notes.add(actor, id, body),
);
ep(R, "get", "/lessons/:id/annotations", [], null, ({ actor, id }) => notes.list(actor, id));
ep(
  R,
  "put",
  "/annotations/:id",
  T,
  z.object({ resolved: z.boolean() }),
  ({ actor, id, body }) => notes.resolve(actor, id, body.resolved),
  200,
);
ep(R, "delete", "/annotations/:id", T, null, ({ actor, id }) => notes.remove(actor, id), 200);
ep(R, "get", "/lessons/:id/versions", T, null, ({ actor, id }) => compare.versions(actor, id));
ep(R, "get", "/lessons/:id/compare", T, null, ({ actor, id, q }) =>
  compare.compare(actor, id, q("from") ?? "current", q("to") ?? "current", q("raw") !== "1"),
);
/* CNT034 co-editing */
ep(R, "post", "/lessons/:id/edit-session", T, null, ({ actor, id }) => collab.open(actor, id), 200);
ep(
  R,
  "post",
  "/lessons/:id/edit-session/heartbeat",
  T,
  null,
  ({ actor, id }) => collab.heartbeat(actor, id),
  200,
);
ep(
  R,
  "put",
  "/lessons/:id/edit-session",
  T,
  z.object({ body: z.string().max(400_000) }),
  ({ actor, id, body }) => collab.save(actor, id, body.body),
  200,
);
ep(
  R,
  "delete",
  "/lessons/:id/edit-session",
  T,
  null,
  ({ actor, id }) => collab.close(actor, id),
  200,
);
/* CNT037/038/039 release, visibility, expiry */
ep(
  R,
  "put",
  "/lessons/:id/release",
  T,
  z.object({
    releaseAt: date.nullable().optional(),
    releaseAfterLessonId: z.string().max(40).nullable().optional(),
    releaseAfterDays: z.number().int().min(0).max(365).nullable().optional(),
  }),
  ({ actor, id, body }) => release.set(actor, id, body),
  200,
);
ep(R, "get", "/lessons/:id/release", [], null, ({ actor, id }) => release.state(actor, id));
ep(
  R,
  "put",
  "/lessons/:id/visibility",
  T,
  z.object({
    visibility: z.enum(["all", "groups", "staff"]),
    groups: z.array(z.string().max(60)).max(20).optional(),
  }),
  ({ actor, id, body }) => visibility.set(actor, id, body),
  200,
);
ep(R, "get", "/lessons/:id/visibility", [], null, ({ actor, id }) => visibility.canSee(actor, id));
ep(R, "get", "/courses/:id/restricted-lessons", T, null, ({ actor, id }) =>
  visibility.restrictedInCourse(actor, id),
);
ep(
  R,
  "put",
  "/lessons/:id/expiry",
  T,
  z.object({ expiresAt: date.nullable(), action: z.enum(["hide", "readonly"]) }),
  ({ actor, id, body }) => expiry.set(actor, id, body),
  200,
);
ep(R, "get", "/lessons/:id/expiry", [], null, ({ actor, id }) => expiry.status(actor, id));
ep(R, "post", "/expiry/sweep", ["SUPER_ADMIN", "ICT_ADMIN"], null, () => expiry.sweep(), 200);
/* CNT040 reuse, CNT042 ownership, CNT043 licence, CNT044 attribution, CNT045 citations */
ep(
  R,
  "post",
  "/lessons/:id/reuse",
  T,
  z.object({ targetModuleId: z.string().max(40), mode: z.enum(["copy", "link"]) }),
  ({ actor, id, body }) => reuse.reuse(actor, id, body),
);
ep(R, "get", "/lessons/:id/reuse-stale", T, null, ({ actor, id }) => reuse.stale(actor, id));
ep(
  R,
  "post",
  "/lessons/:id/reuse-refresh",
  T,
  null,
  ({ actor, id }) => reuse.refresh(actor, id),
  200,
);
ep(R, "get", "/lessons/:id/reuse-usage", T, null, ({ actor, id }) => reuse.usage(actor, id));
ep(
  R,
  "post",
  "/lessons/:id/ownership/transfer",
  T,
  z.object({ toUserId: z.string().max(40), note: z.string().max(300).optional() }),
  ({ actor, id, body }) => owner.transfer(actor, id, body.toUserId, body.note),
  200,
);
ep(
  R,
  "post",
  "/lessons/:id/ownership/claim",
  T,
  null,
  ({ actor, id }) => owner.claim(actor, id),
  200,
);
ep(R, "get", "/lessons/:id/ownership", [], null, ({ actor, id }) => owner.show(actor, id));
ep(R, "get", "/courses/:id/orphaned-lessons", T, null, ({ actor, id }) =>
  owner.orphaned(actor, id),
);
ep(R, "get", "/licences", [], null, async () => licence.catalogue());
ep(
  R,
  "put",
  "/lessons/:id/licence",
  T,
  z.object({
    licence: z.string().max(40),
    licenceUrl: z.string().url().max(400).nullable().optional(),
  }),
  ({ actor, id, body }) => licence.set(actor, id, body),
  200,
);
ep(
  R,
  "post",
  "/lessons/:id/licence/check-use",
  T,
  z.object({
    reuseInOtherCourse: z.boolean().optional(),
    modify: z.boolean().optional(),
    commercial: z.boolean().optional(),
  }),
  ({ actor, id, body }) => licence.checkUse(actor, id, body),
  200,
);
ep(R, "get", "/lessons/:id/licence", [], null, ({ actor, id }) => licence.show(actor, id));
ep(R, "get", "/courses/:id/unlicensed-lessons", T, null, ({ actor, id }) =>
  licence.unlicensed(actor, id),
);
ep(
  R,
  "put",
  "/lessons/:id/attribution",
  T,
  z.object({
    author: z.string().max(200).optional(),
    sourceUrl: z.string().url().max(500).nullable().optional(),
    changed: z.boolean().optional(),
    text: z.string().max(800).optional(),
  }),
  ({ actor, id, body }) => attribution.set(actor, id, body),
  200,
);
ep(R, "get", "/lessons/:id/attribution", [], null, ({ actor, id }) => attribution.show(actor, id));
ep(R, "get", "/lessons/:id/attribution-check", T, null, ({ actor, id }) =>
  attribution.missing(actor, id),
);
ep(
  R,
  "post",
  "/lessons/:id/citations",
  T,
  z.object({
    citeKey: z.string().regex(/^[\w-]{1,40}$/),
    kind: z.enum(["book", "article", "web", "report", "standard", "video"]),
    authors: z.array(z.string().max(120)).max(20),
    title: z.string().min(1).max(300),
    year: z.number().int().nullable().optional(),
    publisher: z.string().max(200).nullable().optional(),
    url: z.string().max(500).nullable().optional(),
  }),
  ({ actor, id, body }) => cite.add(actor, id, body),
);
ep(R, "get", "/lessons/:id/bibliography", [], null, ({ actor, id, q }) =>
  cite.bibliography(actor, id, (q("style") as "apa" | "harvard" | "ieee") ?? "apa"),
);
ep(
  R,
  "post",
  "/lessons/:id/citations/resolve",
  [],
  z.object({ text: z.string().max(100_000) }),
  ({ actor, id, body }) => cite.resolveInline(actor, id, body.text),
  200,
);
ep(R, "delete", "/citations/:id", T, null, ({ actor, id }) => cite.remove(actor, id), 200);
/* CNT046 accessibility, CNT048 review */
ep(R, "get", "/lessons/:id/accessibility-check", T, null, ({ actor, id }) =>
  a11y.checkLesson(actor, id),
);
ep(R, "get", "/courses/:id/accessibility-check", T, null, ({ actor, id }) =>
  a11y.checkCourse(actor, id),
);
ep(R, "get", "/quality-checklist", [], null, async () => qa.items());
ep(
  R,
  "post",
  "/lessons/:id/quality-review",
  ["SUPER_ADMIN", "PRINCIPAL", "QA_OFFICER", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD"],
  z.object({ items: z.record(z.boolean()), comment: z.string().max(1500).optional() }),
  ({ actor, id, body }) => qa.review(actor, id, body),
);
ep(R, "get", "/lessons/:id/quality-reviews", T, null, ({ actor, id }) => qa.history(actor, id));
ep(
  R,
  "get",
  "/courses/:id/quality-status",
  ["SUPER_ADMIN", "PRINCIPAL", "QA_OFFICER", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD", "AUDITOR"],
  null,
  ({ actor, id }) => qa.courseStatus(actor, id),
);
/* CNT050 export, CNT051 print */
ep(R, "get", "/lessons/:id/export", [], null, async ({ actor, id, q, res }) => {
  const f = await exporter.lesson(
    actor,
    id,
    (q("format") as "html" | "markdown" | "json" | "text") ?? "html",
  );
  res.setHeader("Content-Disposition", `attachment; filename="${f.fileName}"`);
  res.type(f.type).send(f.body);
});
ep(R, "get", "/courses/:id/export", T, null, async ({ actor, id, res }) => {
  const f = await exporter.course(actor, id);
  res.setHeader("Content-Disposition", `attachment; filename="${f.fileName}"`);
  res.type(f.type).send(f.body);
});
ep(R, "get", "/lessons/:id/print", [], null, async ({ actor, id, res }) => {
  const p = await print.page(actor, id);
  res.type("html").send(p.html);
});
/* CNT052 translation, CNT053 localisation */
ep(R, "get", "/locales", [], null, async () => translate.locales());
ep(
  R,
  "put",
  "/lessons/:id/translations/:locale",
  T,
  z.object({
    title: z.string().min(1).max(200),
    body: z.string().min(1).max(400_000),
    publish: z.boolean().optional(),
  }),
  ({ actor, id, body, req }) =>
    translate.save(actor, id, { locale: String(req.params.locale), ...body }),
  200,
);
ep(R, "get", "/lessons/:id/translations", [], null, ({ actor, id }) =>
  translate.available(actor, id),
);
ep(R, "get", "/lessons/:id/translations/:locale", [], null, ({ actor, id, req }) =>
  translate.get(actor, id, String(req.params.locale)),
);
ep(R, "get", "/courses/:id/translations-outdated", T, null, ({ actor, id }) =>
  translate.outdated(actor, id),
);
ep(
  R,
  "post",
  "/localise/preview",
  T,
  z.object({ text: z.string().max(20_000), locale: z.string().max(10) }),
  async ({ body }) => localise.preview(body.text, body.locale),
  200,
);
ep(R, "get", "/lessons/:id/localised/:locale", [], null, ({ actor, id, req }) =>
  localise.render(actor, id, String(req.params.locale)),
);
ep(R, "get", "/lessons/:id/localisation-placeholders", T, null, ({ actor, id }) =>
  localise.placeholders(actor, id),
);
/* CNT054 activities, CNT055 self-checks */
const spec = z.object({
  kind: z.enum(["match", "order", "hotspot", "flow"]),
  pairs: z
    .array(z.object({ left: z.string().max(200), right: z.string().max(200) }))
    .max(30)
    .optional(),
  items: z.array(z.string().max(200)).max(30).optional(),
  spots: z
    .array(
      z.object({
        id: z.string().max(30),
        x: z.number(),
        y: z.number(),
        r: z.number(),
        label: z.string().max(100),
      }),
    )
    .max(30)
    .optional(),
  nodes: z
    .array(
      z.object({
        id: z.string().max(30),
        label: z.string().max(100),
        next: z.array(z.string().max(30)).optional(),
      }),
    )
    .max(40)
    .optional(),
});
ep(
  R,
  "post",
  "/lessons/:id/activities",
  T,
  z.object({ title: z.string().min(1).max(150), spec }),
  ({ actor, id, body }) => activities.create(actor, id, body),
);
ep(R, "get", "/lessons/:id/activities", [], null, ({ actor, id }) =>
  activities.forLearner(actor, id),
);
ep(
  R,
  "post",
  "/activities/:id/attempt",
  [],
  z.object({ response: z.record(z.unknown()) }),
  ({ actor, id, body }) => activities.attempt(actor, id, body.response),
  200,
);
ep(R, "get", "/activities/:id/results", T, null, ({ actor, id }) => activities.results(actor, id));
ep(
  R,
  "post",
  "/lessons/:id/self-checks",
  T,
  z.object({
    kind: z.enum(["single", "multi", "truefalse", "short"]),
    prompt: z.string().min(1).max(1000),
    options: z.array(z.string().max(300)).max(10).optional(),
    answer: z.unknown(),
    explanation: z.string().max(1000).optional(),
    hint: z.string().max(300).optional(),
    blockRef: z.string().max(80).optional(),
  }),
  ({ actor, id, body }) => checks.create(actor, id, body as never),
);
ep(R, "get", "/lessons/:id/self-checks", [], null, ({ actor, id }) => checks.forLearner(actor, id));
ep(
  R,
  "post",
  "/self-checks/:id/answer",
  [],
  z.object({ response: z.unknown() }),
  ({ actor, id, body }) => checks.answer(actor, id, body.response),
  200,
);
ep(R, "get", "/lessons/:id/self-check-stats", T, null, ({ actor, id }) => checks.stats(actor, id));
/* CNT056-060 */
ep(
  R,
  "put",
  "/courses/:id/glossary",
  T,
  z.object({
    term: z.string().min(2).max(100),
    definition: z.string().min(5).max(800),
    aliases: z.array(z.string().max(100)).max(10).optional(),
    lessonIds: z.array(z.string().max(40)).max(50).optional(),
  }),
  ({ actor, id, body }) => glossary.upsertTerm(actor, id, body),
  200,
);
ep(R, "get", "/courses/:id/glossary", [], null, ({ actor, id, q }) =>
  glossary.list(actor, id, q("q")),
);
ep(R, "get", "/lessons/:id/glossary-rendered", [], null, ({ actor, id }) =>
  glossary.renderLesson(actor, id),
);
ep(R, "delete", "/glossary/:id", T, null, ({ actor, id }) => glossary.remove(actor, id), 200);
ep(
  R,
  "post",
  "/lessons/:id/summary/draft",
  T,
  z.object({ sentences: z.number().int().min(1).max(6).optional() }),
  ({ actor, id, body }) => summary.draft(actor, id, body.sentences),
  200,
);
ep(
  R,
  "put",
  "/lessons/:id/summary",
  T,
  z.object({ summary: z.string().min(20).max(1200), auto: z.boolean().optional() }),
  ({ actor, id, body }) => summary.save(actor, id, body),
  200,
);
ep(R, "get", "/lessons/:id/summary", [], null, ({ actor, id }) => summary.show(actor, id));
ep(
  R,
  "put",
  "/lessons/:id/further-reading",
  T,
  z.object({
    items: z
      .array(
        z.object({
          title: z.string().min(1).max(250),
          url: z.string().max(500).nullable().optional(),
          kind: z.string().max(20).optional(),
          note: z.string().max(300).optional(),
        }),
      )
      .max(30),
  }),
  ({ actor, id, body }) => reading.set(actor, id, body.items),
  200,
);
ep(R, "get", "/lessons/:id/further-reading", [], null, ({ actor, id }) => reading.show(actor, id));
ep(
  R,
  "post",
  "/lessons/:id/further-reading/check-links",
  T,
  null,
  ({ actor, id }) => reading.checkLinks(actor, id),
  200,
);
ep(
  R,
  "put",
  "/lessons/:id/objectives",
  T,
  z.object({
    objectives: z.array(z.string().min(3).max(300)).max(10),
    covers: z.array(z.string().max(300)).max(30).optional(),
  }),
  ({ actor, id, body }) => objectives.set(actor, id, body.objectives, body.covers),
  200,
);
ep(R, "get", "/lessons/:id/objectives", [], null, ({ actor, id }) => objectives.show(actor, id));
ep(R, "get", "/lessons/:id/objective-coverage", T, null, ({ actor, id }) =>
  objectives.coverage(actor, id),
);
ep(R, "get", "/courses/:id/objective-gaps", T, null, ({ actor, id }) =>
  objectives.courseGaps(actor, id),
);
ep(
  R,
  "put",
  "/lessons/:id/follow",
  [],
  z.object({ on: z.boolean() }),
  ({ actor, id, body }) => changes.follow(actor, id, body.on),
  200,
);
ep(R, "get", "/lessons/:id/follow", [], null, ({ actor, id }) => changes.following(actor, id));
ep(
  R,
  "post",
  "/lessons/:id/announce-change",
  T,
  z.object({
    previousBody: z.string().max(400_000),
    force: z.boolean().optional(),
    note: z.string().max(300).optional(),
  }),
  ({ actor, id, body }) => changes.announce(actor, id, body.previousBody, body),
  200,
);
