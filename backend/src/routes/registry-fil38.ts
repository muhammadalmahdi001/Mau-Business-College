// A38 FIL / LIB / QBN — mounted at /api/registry-fil38. Secure delivery, previews, shared course files, media jobs, library guides, referencing tools, public-domain collections and question translation.
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import * as delivery from "../lib/content-delivery-service.js";
import * as preview from "../lib/file-preview-service.js";
import * as shared from "../lib/course-shared-file-service.js";
import * as jobs from "../lib/media-job-queue-service.js";
import * as img from "../lib/image-optimization-service.js";
import * as vid from "../lib/video-transcoding-service.js";
import * as doc from "../lib/document-conversion-service.js";
import * as skills from "../lib/research-skills-service.js";
import * as refs from "../lib/referencing-guide-service.js";
import * as pd from "../lib/public-domain-collection-service.js";
import * as tr from "../lib/question-translation-service.js";
import * as loc from "../lib/question-localization-service.js";
export const registryFil38Router = Router();
const R = registryFil38Router,
  strs = z.array(z.string().max(300)).max(20),
  src = z.object({
    kind: z.enum(["book", "journal", "web"]),
    authors: z.array(z.string().max(120)).max(30),
    year: z.number().int(),
    title: z.string().max(300),
    publisher: z.string().max(150).optional(),
    journal: z.string().max(150).optional(),
    volume: z.string().max(30).optional(),
    pages: z.string().max(30).optional(),
    url: z.string().max(400).optional(),
    accessed: z.string().max(30).optional(),
    city: z.string().max(80).optional(),
    edition: z.string().max(20).optional(),
  });
ep(
  registryFil38Router,
  "post",
  "/files/:id/link",
  [],
  z.object({
    purpose: z.enum(["view", "download", "preview"]).default("view"),
    ttlSeconds: z.number().int().default(300),
  }),
  ({ actor, id, body, req }) => delivery.issue(actor, id, body.purpose, body.ttlSeconds, req.ip),
  200,
);
ep(registryFil38Router, "get", "/files/:id/preview", [], null, ({ actor, id, req }) =>
  preview.preview(actor, id, req.ip),
);
ep(registryFil38Router, "get", "/deliveries", [], null, ({ actor, q }) =>
  delivery.recent(actor, { assetId: q("assetId"), userId: q("userId") }),
);
ep(registryFil38Router, "get", "/deliveries/stats", [], null, ({ actor, q }) =>
  delivery.stats(actor, Number(q("days") ?? 7)),
);
ep(
  registryFil38Router,
  "post",
  "/courses/:id/shared-files",
  [],
  z.object({ assetId: z.string(), folder: z.string(), title: z.string(), visibility: z.string() }),
  ({ actor, id, body }) => shared.share(actor, id, body),
);
ep(registryFil38Router, "get", "/courses/:id/shared-files", [], null, ({ actor, id, q }) =>
  shared.browse(actor, id, q("folder")),
);
ep(registryFil38Router, "delete", "/shared-files/:id", [], null, ({ actor, id }) =>
  shared.unshare(actor, id),
);
ep(
  registryFil38Router,
  "post",
  "/files/:id/optimise-image",
  [],
  z.object({ maxSide: z.number().int().optional() }),
  ({ actor, id, body }) => img.queue(actor, id, body.maxSide),
);
ep(
  registryFil38Router,
  "post",
  "/files/:id/transcode-video",
  [],
  z.object({ height: z.number().int().optional() }),
  ({ actor, id, body }) => vid.queue(actor, id, body.height),
);
ep(registryFil38Router, "post", "/files/:id/convert-to-pdf", [], null, ({ actor, id }) =>
  doc.queue(actor, id),
);
ep(registryFil38Router, "get", "/media-jobs", [], null, ({ actor, q }) =>
  jobs.list(actor, { assetId: q("assetId"), status: q("status") }),
);
ep(registryFil38Router, "get", "/media-jobs/summary", [], null, ({ actor }) => jobs.summary(actor));
ep(
  registryFil38Router,
  "post",
  "/media-jobs/:id/retry",
  [],
  null,
  ({ actor, id }) => jobs.retry(actor, id),
  200,
);
ep(registryFil38Router, "get", "/guides", [], null, ({ q }) => skills.list(q("kind")));
ep(registryFil38Router, "get", "/guides/completion", [], null, ({ actor }) =>
  skills.completion(actor),
);
ep(registryFil38Router, "get", "/guides/:id", [], null, ({ actor, id }) =>
  skills.open(actor.id, id),
);
ep(
  registryFil38Router,
  "post",
  "/guides",
  [],
  z.object({
    kind: z.string(),
    slug: z.string(),
    title: z.string(),
    body: z.string(),
    steps: strs.optional(),
    url: z.string().optional(),
    published: z.boolean().optional(),
  }),
  ({ actor, body }) => skills.save(actor, body),
  200,
);
ep(
  registryFil38Router,
  "post",
  "/guides/:id/steps",
  [],
  z.object({ index: z.number().int(), done: z.boolean().default(true) }),
  ({ actor, id, body }) => skills.markStep(actor.id, id, body.index, body.done),
  200,
);
ep(
  registryFil38Router,
  "post",
  "/cite",
  [],
  z.object({ style: z.string(), source: src, n: z.number().int().optional() }),
  async ({ body }) => refs.cite(body.style, body.source as never, body.n),
  200,
);
ep(
  registryFil38Router,
  "post",
  "/bibliography",
  [],
  z.object({ style: z.string(), sources: z.array(src).max(100) }),
  async ({ body }) => refs.bibliography(body.style, body.sources as never),
  200,
);
ep(registryFil38Router, "get", "/similarity", [], null, async ({ q }) =>
  refs.explainSimilarity(Number(q("percent"))),
);
ep(registryFil38Router, "get", "/awareness", [], null, async () => refs.awareness());
ep(registryFil38Router, "get", "/public-domain", [], null, ({ q }) =>
  pd.search({
    q: q("q"),
    subject: q("subject"),
    licence: q("licence"),
    page: Number(q("page") ?? 1),
  }),
);
ep(registryFil38Router, "get", "/public-domain/facets", [], null, () => pd.facets());
ep(
  registryFil38Router,
  "post",
  "/public-domain",
  [],
  z.object({
    title: z.string(),
    creator: z.string(),
    licence: z.string(),
    sourceUrl: z.string(),
    subject: z.string(),
    year: z.number().int().optional(),
  }),
  ({ actor, body }) => pd.add(actor, body),
);
ep(registryFil38Router, "delete", "/public-domain/:id", [], null, ({ actor, id }) =>
  pd.remove(actor, id),
);
ep(
  registryFil38Router,
  "post",
  "/questions/:id/translations",
  [],
  z.object({
    locale: z.string(),
    prompt: z.string().max(5000),
    options: z.array(z.string().max(1000)).max(12).default([]),
  }),
  ({ actor, id, body }) => tr.save(actor, id, body.locale, body.prompt, body.options),
  200,
);
ep(registryFil38Router, "get", "/questions/:id/translations", [], null, ({ id }) =>
  tr.forQuestion(id),
);
ep(
  registryFil38Router,
  "post",
  "/translations/:id/move",
  [],
  z.object({ to: z.string() }),
  ({ actor, id, body }) => tr.move(actor, id, body.to),
  200,
);
ep(registryFil38Router, "get", "/translations/queue", [], null, ({ actor, q }) =>
  tr.queue(actor, q("status") ?? "review"),
);
ep(registryFil38Router, "get", "/units/:id/translation-coverage", [], null, ({ actor, id, q }) =>
  tr.coverage(actor, id, q("locale") ?? ""),
);
ep(registryFil38Router, "get", "/questions/:id/languages", [], null, ({ id }) => loc.available(id));
ep(registryFil38Router, "get", "/questions/:id/preview", [], null, ({ id, q }) =>
  loc.preview(id, q("locale") ?? ""),
);
