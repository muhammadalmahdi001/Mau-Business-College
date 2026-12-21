// A41 SRCH — mounted at /api/registry-srch41. Global, course, assignment, discussion and glossary search; filters, sorting, autocomplete, typo tolerance, synonyms, index build and refresh, relevance tuning, analytics, zero-result reporting, history controls, privacy self-test, AI source attribution and health.
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import * as globalSearch from "../lib/global-lms-search-service.js";
import * as courses from "../lib/course-search-service.js";
import * as assignments from "../lib/assignment-search-service.js";
import * as discussions from "../lib/discussion-search-service.js";
import * as glossary from "../lib/glossary-search-service.js";
import * as filters from "../lib/search-filter-service.js";
import * as sorting from "../lib/search-sorting-service.js";
import * as autocomplete from "../lib/search-autocomplete-service.js";
import * as typo from "../lib/typo-tolerant-search-service.js";
import * as synonyms from "../lib/search-synonym-service.js";
import * as indexing from "../lib/search-indexing-service.js";
import * as indexUpdate from "../lib/search-index-update-service.js";
import * as relevance from "../lib/search-relevance-tuning-service.js";
import * as analytics from "../lib/search-analytics-service.js";
import * as zero from "../lib/zero-result-reporting-service.js";
import * as history from "../lib/search-history-service.js";
import * as privacy from "../lib/search-privacy-protection-service.js";
import * as attribution from "../lib/ai-search-attribution-service.js";
import * as health from "../lib/search-service-health-monitoring-service.js";
export const registrySrch41Router = Router();
const d = (v?: string) => (v ? new Date(v) : undefined),
  n = (v?: string) => (v ? Number(v) : undefined);
/* SRCH001 + SRCH008 + SRCH009 */
ep(registrySrch41Router, "get", "/search", [], null, ({ actor, q }) => {
  const f = filters.parse({
    kinds: q("kinds"),
    courseId: q("courseId"),
    from: q("from"),
    to: q("to"),
  });
  return globalSearch.search(actor, {
    q: q("q") ?? "",
    ...f,
    sort: q("sort"),
    page: n(q("page")),
    pageSize: n(q("pageSize")),
  });
});
ep(registrySrch41Router, "get", "/filters", [], null, async () => filters.available());
ep(registrySrch41Router, "get", "/facets", [], null, ({ actor, q }) =>
  filters.facets(
    actor,
    q("q") ?? "",
    filters.parse({ kinds: q("kinds"), courseId: q("courseId"), from: q("from"), to: q("to") }),
  ),
);
ep(registrySrch41Router, "get", "/sort-options", [], null, async () => sorting.options());
ep(registrySrch41Router, "get", "/sorted", [], null, ({ actor, q }) =>
  sorting.sorted(actor, q("q") ?? "", q("sort") ?? "relevance", n(q("page")) ?? 1),
);
/* SRCH002 / SRCH005 / SRCH006 / SRCH007 */
ep(registrySrch41Router, "get", "/courses", [], null, ({ actor, q }) =>
  courses.search(actor, {
    q: q("q") ?? "",
    programmeId: q("programmeId"),
    trainerId: q("trainerId"),
    page: n(q("page")),
  }),
);
ep(registrySrch41Router, "get", "/assignments", [], null, ({ actor, q }) =>
  assignments.search(actor, {
    q: q("q") ?? "",
    courseId: q("courseId"),
    dueFrom: d(q("dueFrom")),
    dueTo: d(q("dueTo")),
    submitted: q("submitted") === undefined ? undefined : q("submitted") === "true",
    page: n(q("page")),
  }),
);
ep(registrySrch41Router, "get", "/discussions", [], null, ({ actor, q }) =>
  discussions.search(actor, {
    q: q("q") ?? "",
    courseId: q("courseId"),
    from: d(q("from")),
    to: d(q("to")),
    repliesOnly: q("repliesOnly") === "true",
    page: n(q("page")),
  }),
);
ep(registrySrch41Router, "get", "/glossary", [], null, ({ actor, q }) =>
  glossary.search(actor, { q: q("q") ?? "", courseId: q("courseId") }),
);
ep(
  registrySrch41Router,
  "post",
  "/glossary",
  [],
  z.object({
    courseId: z.string().nullable(),
    term: z.string(),
    definition: z.string(),
    aliases: z.array(z.string()).optional(),
  }),
  ({ actor, body }) => glossary.add(actor, body),
);
/* SRCH010 / SRCH011 / SRCH012 */
ep(registrySrch41Router, "get", "/autocomplete", [], null, ({ actor, q }) =>
  autocomplete.suggest(actor, q("q") ?? "", n(q("limit")) ?? 8),
);
ep(registrySrch41Router, "get", "/typo/correct", [], null, ({ actor, q }) =>
  typo.correct(actor, q("q") ?? ""),
);
ep(registrySrch41Router, "get", "/typo/search", [], null, ({ actor, q }) =>
  typo.search(actor, q("q") ?? ""),
);
ep(registrySrch41Router, "get", "/synonyms", [], null, async () => synonyms.list());
ep(registrySrch41Router, "get", "/synonyms/expand", [], null, ({ q }) =>
  synonyms.expand(q("q") ?? ""),
);
ep(
  registrySrch41Router,
  "post",
  "/synonyms",
  [],
  z.object({ terms: z.array(z.string()), note: z.string().optional() }),
  ({ actor, body }) => synonyms.add(actor, body.terms, body.note),
);
ep(
  registrySrch41Router,
  "post",
  "/synonyms/:id/retire",
  [],
  null,
  ({ actor, id }) => synonyms.retire(actor, id),
  200,
);
/* SRCH014 / SRCH015 */
ep(registrySrch41Router, "get", "/index/stats", [], null, () => indexing.stats());
ep(
  registrySrch41Router,
  "post",
  "/index/rebuild",
  [],
  z.object({
    kinds: z
      .array(z.enum(["course", "lesson", "assignment", "discussion", "glossary", "library"]))
      .optional(),
  }),
  ({ actor, body }) => indexing.rebuild(actor, body.kinds),
  200,
);
ep(
  registrySrch41Router,
  "post",
  "/index/reconcile",
  [],
  z.object({
    kinds: z
      .array(z.enum(["course", "lesson", "assignment", "discussion", "glossary", "library"]))
      .optional(),
  }),
  ({ actor, body }) => indexUpdate.reconcile(actor, body.kinds),
  200,
);
ep(
  registrySrch41Router,
  "post",
  "/index/touch",
  [],
  z.object({
    kind: z.enum(["course", "lesson", "assignment", "discussion", "glossary", "library"]),
    refId: z.string(),
  }),
  ({ body }) => indexUpdate.touch(body.kind, body.refId),
  200,
);
ep(registrySrch41Router, "get", "/index/drift", [], null, () => indexUpdate.staleCount());
/* SRCH016 */
ep(registrySrch41Router, "get", "/relevance", [], null, async () => relevance.current());
ep(
  registrySrch41Router,
  "post",
  "/relevance",
  [],
  z.object({
    kind: z.string(),
    weight: z.number(),
    titleBoost: z.number(),
    recencyDays: z.number(),
  }),
  ({ actor, body }) => relevance.set(actor, body),
  200,
);
ep(
  registrySrch41Router,
  "post",
  "/relevance/reset",
  [],
  z.object({ kind: z.string() }),
  ({ actor, body }) => relevance.reset(actor, body.kind),
  200,
);
ep(
  registrySrch41Router,
  "post",
  "/relevance/preview",
  [],
  z.object({
    q: z.string(),
    proposed: z.record(
      z.object({ weight: z.number(), titleBoost: z.number(), recencyDays: z.number() }),
    ),
  }),
  ({ actor, body }) => relevance.preview(actor, body.q, body.proposed),
  200,
);
/* SRCH017 / SRCH018 */
ep(registrySrch41Router, "get", "/analytics", [], null, ({ actor, q }) =>
  analytics.report(actor, n(q("days")) ?? 30),
);
ep(registrySrch41Router, "get", "/zero-results", [], null, async ({ actor, q, res }) => {
  const r = await zero.report(actor, n(q("days")) ?? 30);
  if (q("format") === "csv") {
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.status(200).send(zero.toCsv(r));
    return;
  }
  return r;
});
/* SRCH019 */
ep(registrySrch41Router, "get", "/history", [], null, ({ actor }) => history.mine(actor));
ep(
  registrySrch41Router,
  "post",
  "/history/pause",
  [],
  z.object({ paused: z.boolean() }),
  ({ actor, body }) => history.pause(actor, body.paused),
  200,
);
ep(
  registrySrch41Router,
  "post",
  "/history/clear",
  [],
  null,
  ({ actor }) => history.clear(actor),
  200,
);
ep(
  registrySrch41Router,
  "post",
  "/history/:id/remove",
  [],
  null,
  ({ actor, id }) => history.remove(actor, id),
  200,
);
/* SRCH020 */
ep(registrySrch41Router, "get", "/privacy/self-test", [], null, ({ actor }) =>
  privacy.selfTest(actor),
);
/* SRCH024 */
ep(
  registrySrch41Router,
  "post",
  "/ai/attribute",
  [],
  z.object({
    answer: z.string().min(1).max(6000),
    references: z
      .array(
        z.object({
          kind: z.string().optional(),
          refId: z.string().optional(),
          title: z.string().optional(),
        }),
      )
      .max(12),
  }),
  ({ actor, body }) => attribution.attribute(actor, body.answer, body.references),
  200,
);
/* SRCH025 */
ep(
  registrySrch41Router,
  "post",
  "/health/probe",
  [],
  null,
  ({ actor }) => health.probe(actor),
  200,
);
ep(registrySrch41Router, "get", "/health", [], null, ({ actor, q }) =>
  health.history(actor, n(q("n")) ?? 48),
);
