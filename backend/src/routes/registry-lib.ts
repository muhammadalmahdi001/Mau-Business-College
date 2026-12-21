// A36 LIB — mounted at /api/registry-lib. Thin wrappers: each endpoint calls one LIB service (services own permission checks).
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import { setEditionAndDate } from "../lib/resource-edition-date-service.js";
import {
  setIdentifiers,
  findByIdentifier,
  identifiersOf,
} from "../lib/resource-identifier-service.js";
import {
  setCitationStyle,
  citeResource,
  listCitationConfig,
} from "../lib/citation-style-config-service.js";
import {
  createCourseList,
  addCourseItem,
  removeCourseItem,
  publishCourseList,
  courseListsForTrainer,
  listWithItems,
  myCourseLists,
} from "../lib/course-reading-list-service.js";
import {
  recommendToCourse,
  myRecommendations,
} from "../lib/trainer-recommended-reading-service.js";
import {
  myListCompletion,
  classCompletion,
  nudgeBehind,
} from "../lib/reading-list-completion-service.js";
import { recordProgress, myShelf, stopReading } from "../lib/reading-progress-service.js";
import {
  checkResource,
  checkAll,
  availabilityReport,
} from "../lib/resource-availability-service.js";
import {
  grantUntil,
  myAccessEnds,
  expiringSoon,
  expirySweep,
} from "../lib/resource-access-expiry-service.js";
import { reportBroken, brokenQueue, resolveBroken } from "../lib/broken-resource-report-service.js";
import {
  submitForApproval,
  decideApproval,
  approvalQueue,
  setApprovalRequired,
} from "../lib/resource-approval-service.js";
import { usefulnessOf, lowRatedResources } from "../lib/resource-usefulness-service.js";
import {
  addAlternative,
  removeAlternative,
  alternativesOf,
  resourcesMissingAlternatives,
} from "../lib/accessible-alternative-service.js";
import {
  setDownloadPolicy,
  checkDownload,
  policySummary,
} from "../lib/download-permission-service.js";
import {
  setLicenceNotice,
  noticeFor,
  licencesExpiring,
  warnExpiringLicences,
} from "../lib/licence-notice-service.js";
import { recommendFor } from "../lib/resource-recommendation-service.js";
import { resourceVersions, restoreResourceVersion } from "../lib/resource-version-service.js";
import {
  previewImport,
  commitImport,
  exportCatalogue,
  importTemplate,
} from "../lib/resource-import-export-service.js";
import {
  subscribe,
  mySubscriptions,
  unsubscribe,
} from "../lib/library-availability-notification-service.js";
import {
  mapResource,
  unmapResource,
  unitCoverage,
  resourcesForOutcome,
  outcomesForResource,
} from "../lib/resource-outcome-mapping-service.js";
import { saveProvider, listProviders } from "../lib/library-provider-core.js";
import { lookupIsbn, catalogueFromIsbn } from "../lib/digital-book-provider-service.js";
import { browseFeed, importFromFeed } from "../lib/ebook-feed-service.js";
import { lookupVideo, catalogueVideo } from "../lib/video-resource-provider-service.js";
import { launchUrlFor, databaseUsage } from "../lib/licensed-database-service.js";
import { issueTicket, verifyTicket } from "../lib/library-authentication-service.js";
import { isStaff } from "../lib/library-policy-core.js";
import { fail } from "../lib/a35-kit.js";

export const registryLibRouter = Router();
const any: readonly string[] = [];
const none = z.object({}).passthrough();
const dateStr = z
  .string()
  .datetime()
  .transform((v) => new Date(v));
// LIB012/013 identifiers, LIB015 citation style
ep(
  registryLibRouter,
  "post",
  "/resources/:id/edition",
  any,
  z.object({ edition: z.string().nullish(), publicationDate: z.string().nullish() }),
  ({ id, body, actor }) => setEditionAndDate(actor, id, body),
  200,
);
ep(
  registryLibRouter,
  "post",
  "/resources/:id/identifiers",
  any,
  z.object({ isbn: z.string().nullish(), doi: z.string().nullish(), handle: z.string().nullish() }),
  ({ id, body, actor }) => setIdentifiers(actor, id, body),
  200,
);
ep(registryLibRouter, "get", "/resources/:id/identifiers", any, null, ({ id }) =>
  identifiersOf(id),
);
ep(registryLibRouter, "get", "/identifier-lookup", any, null, ({ q }) =>
  findByIdentifier(q("kind") ?? "", q("value") ?? ""),
);
ep(
  registryLibRouter,
  "post",
  "/citation-style",
  any,
  z.object({ style: z.string(), courseId: z.string().nullish() }),
  ({ body, actor }) => setCitationStyle(actor, body.style, body.courseId ?? null),
  200,
);
ep(registryLibRouter, "get", "/citation-style", any, null, () => listCitationConfig());
ep(registryLibRouter, "get", "/resources/:id/cite", any, null, ({ id, q }) =>
  citeResource(id, q("courseId"), q("style")),
);
// LIB021/022/044/023 reading lists and progress
ep(
  registryLibRouter,
  "post",
  "/course-lists",
  any,
  z.object({ courseId: z.string(), title: z.string() }),
  ({ body, actor }) => createCourseList(actor, body.courseId, body.title),
);
ep(registryLibRouter, "get", "/course-lists", any, null, ({ actor, q }) =>
  courseListsForTrainer(actor, q("courseId") ?? ""),
);
ep(registryLibRouter, "get", "/course-lists/mine", any, null, ({ actor }) =>
  myCourseLists(actor.id),
);
ep(registryLibRouter, "get", "/course-lists/:id", any, null, ({ id }) => listWithItems(id));
ep(
  registryLibRouter,
  "post",
  "/course-lists/:id/items",
  any,
  z.object({
    resourceId: z.string(),
    priority: z.string().optional(),
    weekNo: z.number().int().nullish(),
    note: z.string().nullish(),
  }),
  ({ id, body, actor }) => addCourseItem(actor, id, body.resourceId, body),
);
ep(
  registryLibRouter,
  "post",
  "/course-lists/:id/items/remove",
  any,
  z.object({ resourceId: z.string() }),
  ({ id, body, actor }) => removeCourseItem(actor, id, body.resourceId),
  200,
);
ep(
  registryLibRouter,
  "post",
  "/course-lists/:id/publish",
  any,
  z.object({ publish: z.boolean().default(true) }),
  ({ id, body, actor }) => publishCourseList(actor, id, body.publish),
  200,
);
ep(
  registryLibRouter,
  "post",
  "/recommend-to-course",
  any,
  z.object({
    courseId: z.string(),
    resourceId: z.string(),
    reason: z.string(),
    priority: z.string().optional(),
    weekNo: z.number().int().nullish(),
  }),
  ({ body, actor }) =>
    recommendToCourse(
      actor,
      body.courseId,
      body.resourceId,
      body.reason,
      body.priority,
      body.weekNo,
    ),
);
ep(registryLibRouter, "get", "/my-recommendations-given", any, null, ({ actor, q }) =>
  myRecommendations(actor, q("courseId")),
);
ep(registryLibRouter, "get", "/course-lists/:id/completion/mine", any, null, ({ id, actor }) =>
  myListCompletion(actor.id, id),
);
ep(registryLibRouter, "get", "/course-lists/:id/completion", any, null, ({ id, actor, q }) =>
  classCompletion(actor, id, Number(q("week")) || 0),
);
ep(
  registryLibRouter,
  "post",
  "/course-lists/:id/nudge",
  any,
  z.object({ week: z.number().int().min(1).max(52) }),
  ({ id, body, actor }) => nudgeBehind(actor, id, body.week),
  200,
);
ep(
  registryLibRouter,
  "post",
  "/progress/:id",
  any,
  z.object({
    percent: z.number().optional(),
    page: z.number().int().optional(),
    totalPages: z.number().int().optional(),
    done: z.boolean().optional(),
  }),
  ({ id, body, actor }) => recordProgress(actor.id, id, body),
  200,
);
ep(registryLibRouter, "get", "/progress", any, null, ({ actor }) => myShelf(actor.id));
ep(
  registryLibRouter,
  "post",
  "/progress/:id/clear",
  any,
  none,
  ({ id, actor }) => stopReading(actor.id, id),
  200,
);
// LIB024/026/028/029/030 health, expiry, reports, approval, usefulness
ep(
  registryLibRouter,
  "post",
  "/availability/:id/check",
  any,
  none,
  async ({ id, actor }) =>
    isStaff(actor.role)
      ? checkResource(id, actor.id)
      : fail(403, "Only library staff can run a check."),
  200,
);
ep(
  registryLibRouter,
  "post",
  "/availability/check-all",
  any,
  z.object({ limit: z.number().int().min(1).max(200).default(50) }),
  ({ body, actor }) => checkAll(actor, body.limit),
  200,
);
ep(registryLibRouter, "get", "/availability/report", any, null, ({ actor }) =>
  availabilityReport(actor),
);
ep(
  registryLibRouter,
  "post",
  "/access-expiry",
  any,
  z.object({
    resourceId: z.string(),
    userId: z.string(),
    expiresAt: dateStr,
    reason: z.string().optional(),
  }),
  ({ body, actor }) => grantUntil(actor, body.resourceId, body.userId, body.expiresAt, body.reason),
);
ep(registryLibRouter, "get", "/access-expiry/mine", any, null, ({ actor }) =>
  myAccessEnds(actor.id),
);
ep(registryLibRouter, "get", "/access-expiry/soon", any, null, ({ actor, q }) =>
  expiringSoon(actor, Number(q("days")) || 30),
);
ep(
  registryLibRouter,
  "post",
  "/access-expiry/sweep",
  any,
  none,
  async ({ actor }) => (isStaff(actor.role) ? expirySweep() : fail(403, "Only library staff.")),
  200,
);
ep(
  registryLibRouter,
  "post",
  "/resources/:id/report-broken",
  any,
  z.object({ detail: z.string().optional() }),
  ({ id, body, actor }) => reportBroken(actor.id, id, body.detail),
);
ep(registryLibRouter, "get", "/broken", any, null, ({ actor }) => brokenQueue(actor));
ep(
  registryLibRouter,
  "post",
  "/resources/:id/resolve-broken",
  any,
  z.object({ note: z.string().optional() }),
  ({ id, body, actor }) => resolveBroken(actor, id, body.note),
  200,
);
ep(
  registryLibRouter,
  "post",
  "/approval/setting",
  any,
  z.object({ on: z.boolean() }),
  ({ body, actor }) => setApprovalRequired(actor, body.on),
  200,
);
ep(
  registryLibRouter,
  "post",
  "/resources/:id/submit",
  any,
  none,
  ({ id, actor }) => submitForApproval(actor, id),
  200,
);
ep(
  registryLibRouter,
  "post",
  "/resources/:id/decide",
  any,
  z.object({ approve: z.boolean(), note: z.string().optional() }),
  ({ id, body, actor }) => decideApproval(actor, id, body.approve, body.note),
  200,
);
ep(registryLibRouter, "get", "/approval/queue", any, null, ({ actor, q }) =>
  approvalQueue(actor, q("status") ?? "in_review"),
);
ep(registryLibRouter, "get", "/resources/:id/usefulness", any, null, ({ id }) => usefulnessOf(id));
ep(registryLibRouter, "get", "/low-rated", any, null, ({ actor }) => lowRatedResources(actor));
// LIB031/034/035 accessibility, downloads, licences
ep(
  registryLibRouter,
  "post",
  "/resources/:id/alternatives",
  any,
  z.object({
    kind: z.string(),
    url: z.string().nullish(),
    mediaAssetId: z.string().nullish(),
    language: z.string().nullish(),
    note: z.string().nullish(),
  }),
  ({ id, body, actor }) => addAlternative(actor, id, body),
);
ep(
  registryLibRouter,
  "post",
  "/alternatives/:id/remove",
  any,
  none,
  ({ id, actor }) => removeAlternative(actor, id),
  200,
);
ep(registryLibRouter, "get", "/resources/:id/alternatives", any, null, ({ id, actor }) =>
  alternativesOf(actor.id, id),
);
ep(registryLibRouter, "get", "/missing-alternatives", any, null, ({ actor, q }) =>
  resourcesMissingAlternatives(actor, q("type") ?? "video"),
);
ep(
  registryLibRouter,
  "post",
  "/resources/:id/download-policy",
  any,
  z.object({ policy: z.string() }),
  ({ id, body, actor }) => setDownloadPolicy(actor, id, body.policy),
  200,
);
ep(registryLibRouter, "get", "/resources/:id/download-check", any, null, ({ id, actor }) =>
  checkDownload(actor, id),
);
ep(registryLibRouter, "get", "/download-policies", any, null, ({ actor }) => policySummary(actor));
ep(
  registryLibRouter,
  "post",
  "/resources/:id/licence",
  any,
  z.object({
    holder: z.string().nullish(),
    notice: z.string().nullish(),
    expiresAt: dateStr.nullish(),
  }),
  ({ id, body, actor }) => setLicenceNotice(actor, id, body),
  200,
);
ep(registryLibRouter, "get", "/resources/:id/licence", any, null, ({ id }) => noticeFor(id));
ep(registryLibRouter, "get", "/licences/expiring", any, null, ({ actor, q }) =>
  licencesExpiring(actor, Number(q("days")) || 30),
);
ep(
  registryLibRouter,
  "post",
  "/licences/warn",
  any,
  none,
  async ({ actor }) =>
    isStaff(actor.role) ? warnExpiringLicences() : fail(403, "Only library staff."),
  200,
);
// LIB037/038/039/040/045
ep(registryLibRouter, "get", "/recommendations", any, null, ({ actor, q }) =>
  recommendFor(actor, Number(q("limit")) || 10),
);
ep(registryLibRouter, "get", "/resources/:id/versions", any, null, ({ id, actor }) =>
  resourceVersions(actor, id),
);
ep(
  registryLibRouter,
  "post",
  "/resources/:id/versions/restore",
  any,
  z.object({ versionNo: z.number().int().min(1) }),
  ({ id, body, actor }) => restoreResourceVersion(actor, id, body.versionNo),
  200,
);
ep(registryLibRouter, "get", "/import/template", any, null, () =>
  Promise.resolve(importTemplate()),
);
ep(
  registryLibRouter,
  "post",
  "/import/preview",
  any,
  z.object({ csv: z.string().min(10).max(2_000_000) }),
  ({ body, actor }) => previewImport(actor, body.csv),
  200,
);
ep(
  registryLibRouter,
  "post",
  "/import/commit",
  any,
  z.object({ csv: z.string().min(10).max(2_000_000) }),
  ({ body, actor }) => commitImport(actor, body.csv),
);
ep(registryLibRouter, "get", "/export", any, null, ({ actor, q }) =>
  exportCatalogue(actor, q("type")),
);
ep(
  registryLibRouter,
  "post",
  "/subscriptions",
  any,
  z.object({ kind: z.string(), resourceId: z.string().nullish(), subject: z.string().nullish() }),
  ({ body, actor }) => subscribe(actor.id, body),
);
ep(registryLibRouter, "get", "/subscriptions", any, null, ({ actor }) => mySubscriptions(actor.id));
ep(
  registryLibRouter,
  "post",
  "/subscriptions/:id/remove",
  any,
  none,
  ({ id, actor }) => unsubscribe(actor.id, id),
  200,
);
ep(
  registryLibRouter,
  "post",
  "/outcome-map",
  any,
  z.object({ resourceId: z.string(), outcomeId: z.string(), strength: z.string().optional() }),
  ({ body, actor }) => mapResource(actor, body.resourceId, body.outcomeId, body.strength),
  200,
);
ep(
  registryLibRouter,
  "post",
  "/outcome-map/remove",
  any,
  z.object({ resourceId: z.string(), outcomeId: z.string() }),
  ({ body, actor }) => unmapResource(actor, body.resourceId, body.outcomeId),
  200,
);
ep(registryLibRouter, "get", "/outcome-map/unit/:id", any, null, ({ id, actor }) =>
  unitCoverage(actor, id),
);
ep(registryLibRouter, "get", "/outcome-map/outcome/:id", any, null, ({ id }) =>
  resourcesForOutcome(id),
);
ep(registryLibRouter, "get", "/resources/:id/outcomes", any, null, ({ id }) =>
  outcomesForResource(id),
);
// LIB002/003/005/008/027 providers
ep(
  registryLibRouter,
  "post",
  "/providers",
  any,
  z.object({
    kind: z.string(),
    name: z.string(),
    baseUrl: z.string(),
    secretEnv: z.string().nullish(),
    enabled: z.boolean().optional(),
  }),
  ({ body, actor }) => saveProvider(actor, body),
  200,
);
ep(registryLibRouter, "get", "/providers", any, null, ({ actor, q }) =>
  listProviders(actor, q("kind")),
);
ep(registryLibRouter, "get", "/providers/isbn", any, null, ({ actor, q }) =>
  lookupIsbn(actor, q("isbn") ?? ""),
);
ep(
  registryLibRouter,
  "post",
  "/providers/isbn/catalogue",
  any,
  z.object({ isbn: z.string(), subject: z.string().optional() }),
  ({ body, actor }) => catalogueFromIsbn(actor, body.isbn, body.subject),
);
ep(registryLibRouter, "get", "/providers/feed", any, null, ({ actor }) => browseFeed(actor));
ep(
  registryLibRouter,
  "post",
  "/providers/feed/import",
  any,
  z.object({ indexes: z.array(z.number().int()).min(1).max(100) }),
  ({ body, actor }) => importFromFeed(actor, body.indexes),
);
ep(registryLibRouter, "get", "/providers/video", any, null, ({ actor, q }) =>
  lookupVideo(actor, q("url") ?? ""),
);
ep(
  registryLibRouter,
  "post",
  "/providers/video/catalogue",
  any,
  z.object({ url: z.string(), subject: z.string().optional() }),
  ({ body, actor }) => catalogueVideo(actor, body.url, body.subject),
);
ep(registryLibRouter, "get", "/resources/:id/launch", any, null, ({ id, actor }) =>
  launchUrlFor(actor, id),
);
ep(registryLibRouter, "get", "/database-usage", any, null, ({ actor, q }) =>
  databaseUsage(actor, Number(q("days")) || 90),
);
ep(registryLibRouter, "post", "/sso/ticket", any, none, ({ actor }) => issueTicket(actor), 200);
ep(
  registryLibRouter,
  "post",
  "/sso/verify",
  any,
  z.object({ ticket: z.string() }),
  ({ body }) => verifyTicket(body.ticket),
  200,
);
