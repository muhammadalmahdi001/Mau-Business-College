// A41 PORT — mounted at /api/registry-port41. Portfolio sections, tags, outcome mapping, versions, trainer and assessor feedback, visibility, export, sharing, completion, templates, archival and the access log.
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import * as sections from "../lib/course-based-portfolio-section-service.js";
import * as tags from "../lib/evidence-tagging-service.js";
import * as outcomes from "../lib/evidence-to-outcome-mapping-service.js";
import * as versions from "../lib/evidence-version-history-service.js";
import * as trainerFb from "../lib/trainer-portfolio-feedback-service.js";
import * as assessorFb from "../lib/assessor-portfolio-feedback-service.js";
import * as visibility from "../lib/portfolio-visibility-setting-service.js";
import * as exporter from "../lib/portfolio-export-service.js";
import * as sharing from "../lib/portfolio-reviewer-sharing-service.js";
import * as completion from "../lib/portfolio-completion-tracking-service.js";
import * as templates from "../lib/portfolio-presentation-template-service.js";
import * as archive from "../lib/portfolio-archival-service.js";
import * as access from "../lib/portfolio-access-audit-log-service.js";
export const registryPort41Router = Router();
const d = (v?: string) => (v ? new Date(v) : undefined);
/* PORT002 */
ep(registryPort41Router, "get", "/sections", [], null, ({ actor, q }) =>
  sections.mine(actor, q("courseId")),
);
ep(
  registryPort41Router,
  "post",
  "/sections",
  [],
  z.object({ courseId: z.string(), title: z.string() }),
  ({ actor, body }) => sections.create(actor, body.courseId, body.title),
);
ep(
  registryPort41Router,
  "post",
  "/sections/:id/items",
  [],
  z.object({ itemId: z.string() }),
  ({ actor, id, body }) => sections.place(actor, id, body.itemId),
  200,
);
ep(
  registryPort41Router,
  "post",
  "/sections/:id/items/remove",
  [],
  z.object({ itemId: z.string() }),
  ({ actor, id, body }) => sections.unplace(actor, id, body.itemId),
  200,
);
ep(
  registryPort41Router,
  "post",
  "/sections/:id/delete",
  [],
  null,
  ({ actor, id }) => sections.remove(actor, id),
  200,
);
/* PORT006 */
ep(registryPort41Router, "get", "/items/:id/tags", [], null, ({ actor, id }) =>
  tags.forItem(actor, id),
);
ep(
  registryPort41Router,
  "post",
  "/items/:id/tags",
  [],
  z.object({ tags: z.array(z.string()).min(1).max(8) }),
  ({ actor, id, body }) => tags.add(actor, id, body.tags),
);
ep(
  registryPort41Router,
  "post",
  "/items/:id/tags/remove",
  [],
  z.object({ tag: z.string() }),
  ({ actor, id, body }) => tags.remove(actor, id, body.tag),
  200,
);
ep(registryPort41Router, "get", "/tags/find", [], null, ({ actor, q }) =>
  tags.findByTag(actor, q("tag") ?? ""),
);
ep(registryPort41Router, "get", "/tags/cloud", [], null, ({ actor }) => tags.cloud(actor));
/* PORT007 */
ep(registryPort41Router, "get", "/outcomes/coverage", [], null, ({ actor, q }) =>
  outcomes.coverage(actor, q("unitId")),
);
ep(registryPort41Router, "get", "/items/:id/outcomes", [], null, ({ actor, id }) =>
  outcomes.forItem(actor, id),
);
ep(
  registryPort41Router,
  "post",
  "/items/:id/outcomes",
  [],
  z.object({ outcomeId: z.string(), note: z.string().optional() }),
  ({ actor, id, body }) => outcomes.map(actor, id, body.outcomeId, body.note),
);
ep(
  registryPort41Router,
  "post",
  "/items/:id/outcomes/remove",
  [],
  z.object({ outcomeId: z.string() }),
  ({ actor, id, body }) => outcomes.unmap(actor, id, body.outcomeId),
  200,
);
/* PORT008 */
ep(registryPort41Router, "get", "/items/:id/versions", [], null, ({ actor, id }) =>
  versions.list(actor, id),
);
ep(registryPort41Router, "get", "/items/:id/versions/compare", [], null, ({ actor, id, q }) =>
  versions.compare(actor, id, Number(q("a")), Number(q("b"))),
);
ep(
  registryPort41Router,
  "post",
  "/items/:id/versions/restore",
  [],
  z.object({ version: z.number().int().min(1) }),
  ({ actor, id, body }) => versions.restore(actor, id, body.version),
  200,
);
/* PORT010 / PORT011 */
ep(registryPort41Router, "get", "/feedback/trainer/verdicts", [], null, async () =>
  trainerFb.verdicts(),
);
ep(registryPort41Router, "get", "/items/:id/feedback/trainer", [], null, ({ actor, id }) =>
  trainerFb.forItem(actor, id),
);
ep(
  registryPort41Router,
  "post",
  "/items/:id/feedback/trainer",
  [],
  z.object({ body: z.string(), verdict: z.string().optional() }),
  ({ actor, id, body }) => trainerFb.post(actor, id, body.body, body.verdict),
);
ep(registryPort41Router, "get", "/feedback/assessor/verdicts", [], null, async () =>
  assessorFb.verdicts(),
);
ep(registryPort41Router, "get", "/items/:id/feedback/assessor", [], null, ({ actor, id }) =>
  assessorFb.forItem(actor, id),
);
ep(
  registryPort41Router,
  "post",
  "/items/:id/feedback/assessor",
  [],
  z.object({ body: z.string(), verdict: z.string().optional() }),
  ({ actor, id, body }) => assessorFb.post(actor, id, body.body, body.verdict),
);
/* PORT013 */
ep(registryPort41Router, "get", "/visibility/levels", [], null, async () => visibility.levels());
ep(registryPort41Router, "get", "/visibility", [], null, ({ actor }) => visibility.mine(actor));
ep(
  registryPort41Router,
  "post",
  "/visibility/all",
  [],
  z.object({ level: z.string() }),
  ({ actor, body }) => visibility.setAll(actor, body.level),
  200,
);
ep(
  registryPort41Router,
  "post",
  "/items/:id/visibility",
  [],
  z.object({ level: z.string() }),
  ({ actor, id, body }) => visibility.set(actor, id, body.level),
  200,
);
ep(registryPort41Router, "get", "/learners/:id/items", [], null, ({ actor, id }) =>
  visibility.visibleTo(actor, id),
);
/* PORT014 */
ep(registryPort41Router, "get", "/export", [], null, async ({ actor, q, res }) => {
  const f = q("format") === "xlsx" ? "xlsx" : q("format") === "json" ? "json" : "pdf";
  const out = await exporter.file(actor, f, q("studentId"));
  res.setHeader("Content-Type", out.type);
  res.setHeader("Content-Disposition", `attachment; filename="${out.name}"`);
  res.status(200).send(out.data);
});
/* PORT015 */
ep(
  registryPort41Router,
  "post",
  "/shares",
  [],
  z.object({
    reviewerUserId: z.string(),
    itemIds: z.array(z.string()).optional(),
    expiresInDays: z.number().int(),
  }),
  ({ actor, body }) => sharing.create(actor, body),
);
ep(registryPort41Router, "get", "/shares", [], null, ({ actor }) => sharing.mine(actor));
ep(registryPort41Router, "get", "/shares/with-me", [], null, ({ actor }) =>
  sharing.sharedWithMe(actor),
);
ep(
  registryPort41Router,
  "post",
  "/shares/open",
  [],
  z.object({ token: z.string().min(10) }),
  ({ actor, body }) => sharing.open(actor, body.token),
  200,
);
ep(
  registryPort41Router,
  "post",
  "/shares/:id/revoke",
  [],
  null,
  ({ actor, id }) => sharing.revoke(actor, id),
  200,
);
/* PORT017 */
ep(registryPort41Router, "get", "/completion/:courseId", [], null, ({ actor, req }) =>
  completion.mine(actor, String(req.params.courseId)),
);
ep(registryPort41Router, "get", "/completion/:courseId/class", [], null, ({ actor, req }) =>
  completion.classSummary(actor, String(req.params.courseId)),
);
/* PORT018 */
ep(registryPort41Router, "get", "/templates", [], null, ({ actor }) => templates.list(actor));
ep(registryPort41Router, "get", "/templates/course/:courseId", [], null, ({ req }) =>
  templates.forCourse(String(req.params.courseId)),
);
ep(
  registryPort41Router,
  "post",
  "/templates",
  [],
  z.object({
    name: z.string(),
    courseId: z.string().optional(),
    description: z.string().optional(),
    sections: z.array(
      z.object({
        title: z.string(),
        minItems: z.number().int(),
        description: z.string().optional(),
      }),
    ),
  }),
  ({ actor, body }) => templates.create(actor, body),
);
ep(
  registryPort41Router,
  "post",
  "/templates/apply",
  [],
  z.object({ courseId: z.string() }),
  ({ actor, body }) => templates.apply(actor, body.courseId),
  200,
);
/* PORT019 */
ep(registryPort41Router, "get", "/archives", [], null, ({ actor }) => archive.list(actor));
ep(registryPort41Router, "get", "/archives/:id", [], null, ({ actor, id }) =>
  archive.read(actor, id),
);
ep(
  registryPort41Router,
  "post",
  "/archives",
  [],
  z.object({ courseId: z.string(), reason: z.string() }),
  ({ actor, body }) => archive.archive(actor, body.courseId, body.reason),
);
ep(
  registryPort41Router,
  "post",
  "/archives/:id/restore",
  [],
  null,
  ({ actor, id }) => archive.restore(actor, id),
  200,
);
ep(
  registryPort41Router,
  "post",
  "/archives/auto",
  [],
  z.object({ months: z.number().int().min(1).max(60).optional() }),
  ({ actor, body }) => archive.archiveCompleted(actor, body.months ?? 6),
  200,
);
/* PORT020 */
ep(registryPort41Router, "get", "/access/mine", [], null, ({ actor }) => access.mine(actor));
ep(registryPort41Router, "get", "/access", [], null, ({ actor, q }) =>
  access.search(actor, {
    studentId: q("studentId"),
    viewerUserId: q("viewerUserId"),
    via: q("via"),
    from: d(q("from")),
    to: d(q("to")),
    page: q("page") ? Number(q("page")) : 1,
  }),
);
ep(registryPort41Router, "get", "/access/summary", [], null, ({ actor, q }) =>
  access.summary(actor, q("days") ? Number(q("days")) : 30),
);
