// A39 ONB — mounted at /api/registry-onb39. Thin wrappers over the onboarding and help services (one service per feature). Role checks live in the services.
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import * as studentOnb from "../lib/student-onboarding-service.js";
import * as trainerOnb from "../lib/trainer-onboarding-service.js";
import * as adminOnb from "../lib/administrator-onboarding-service.js";
import * as firstLogin from "../lib/first-login-guidance-service.js";
import * as navTut from "../lib/course-navigation-tutorial-service.js";
import * as submitTut from "../lib/assignment-submission-tutorial-service.js";
import * as quizTut from "../lib/quiz-taking-tutorial-service.js";
import * as liveTut from "../lib/live-class-tutorial-service.js";
import * as libTut from "../lib/library-usage-tutorial-service.js";
import * as aiGuide from "../lib/ai-assistant-usage-guide-service.js";
import * as integrity from "../lib/academic-integrity-guidance-service.js";
import * as access from "../lib/accessibility-guidance-service.js";
import * as troubleshoot from "../lib/troubleshooting-help-service.js";
import * as faqHelp from "../lib/faq-help-service.js";
import * as helpSearch from "../lib/help-search-service.js";
import * as roleHelp from "../lib/role-help-content-service.js";
import * as videos from "../lib/video-tutorial-service.js";
import * as downloads from "../lib/downloadable-guide-service.js";
import * as revisions from "../lib/help-revision-service.js";
import * as reviews from "../lib/help-review-schedule-service.js";
import * as tracking from "../lib/onboarding-completion-tracking-service.js";
import * as escalation from "../lib/support-escalation-link-service.js";
import * as courseGuide from "../lib/trainer-course-design-guide-service.js";
import * as assessGuide from "../lib/assessment-design-guide-service.js";
import * as opsGuide from "../lib/administrator-operations-guide-service.js";
import { seedStarter } from "../lib/help-seed.js";
import * as kit from "../lib/help-article-kit.js";
export const registryOnb39Router = Router();
const item = z.object({
  key: z.string(),
  title: z.string(),
  detail: z.string(),
  required: z.boolean(),
  helpSlug: z.string().optional(),
});
const stepBody = z.object({ index: z.number().int().min(0), done: z.boolean().default(true) });
/* ONB001 */
ep(
  registryOnb39Router,
  "post",
  "/student-onboarding/start",
  [],
  null,
  ({ actor }) => studentOnb.begin(actor),
  200,
);
ep(registryOnb39Router, "get", "/student-onboarding", [], null, ({ actor }) =>
  studentOnb.mine(actor),
);
ep(
  registryOnb39Router,
  "post",
  "/student-onboarding/tick",
  [],
  z.object({ key: z.string(), done: z.boolean().default(true) }),
  ({ actor, body }) => studentOnb.tick(actor, body.key, body.done),
  200,
);
ep(
  registryOnb39Router,
  "post",
  "/student-onboarding/template",
  [],
  z.object({ items: z.array(item) }),
  ({ actor, body }) => studentOnb.editTemplate(actor, body.items),
);
/* ONB002 */
ep(
  registryOnb39Router,
  "post",
  "/trainer-onboarding/start",
  [],
  null,
  ({ actor }) => trainerOnb.begin(actor),
  200,
);
ep(registryOnb39Router, "get", "/trainer-onboarding", [], null, ({ actor }) =>
  trainerOnb.mine(actor),
);
ep(
  registryOnb39Router,
  "post",
  "/trainer-onboarding/tick",
  [],
  z.object({ key: z.string(), done: z.boolean().default(true) }),
  ({ actor, body }) => trainerOnb.tick(actor, body.key, body.done),
  200,
);
ep(
  registryOnb39Router,
  "post",
  "/trainer-onboarding/template",
  [],
  z.object({ items: z.array(item) }),
  ({ actor, body }) => trainerOnb.editTemplate(actor, body.items),
);
/* ONB003 */
ep(
  registryOnb39Router,
  "post",
  "/administrator-onboarding/start",
  [],
  null,
  ({ actor }) => adminOnb.begin(actor),
  200,
);
ep(registryOnb39Router, "get", "/administrator-onboarding", [], null, ({ actor }) =>
  adminOnb.mine(actor),
);
ep(
  registryOnb39Router,
  "post",
  "/administrator-onboarding/tick",
  [],
  z.object({ key: z.string(), done: z.boolean().default(true) }),
  ({ actor, body }) => adminOnb.tick(actor, body.key, body.done),
  200,
);
ep(
  registryOnb39Router,
  "post",
  "/administrator-onboarding/template",
  [],
  z.object({ items: z.array(item) }),
  ({ actor, body }) => adminOnb.editTemplate(actor, body.items),
);
/* ONB004 */
ep(registryOnb39Router, "get", "/first-login", [], null, ({ actor }) => firstLogin.guidance(actor));
ep(
  registryOnb39Router,
  "post",
  "/first-login/dismiss",
  [],
  null,
  ({ actor }) => firstLogin.dismiss(actor),
  200,
);
/* ONB005-010 */
ep(registryOnb39Router, "get", "/tutorials/course-navigation", [], null, ({ actor }) =>
  navTut.open(actor),
);
ep(
  registryOnb39Router,
  "post",
  "/tutorials/course-navigation/step",
  [],
  stepBody,
  ({ actor, body }) => navTut.step(actor, body.index, body.done),
  200,
);
ep(registryOnb39Router, "get", "/tutorials/course-navigation/stats", [], null, ({ actor }) =>
  navTut.stats(actor),
);
ep(registryOnb39Router, "get", "/tutorials/assignment-submission", [], null, ({ actor }) =>
  submitTut.open(actor),
);
ep(
  registryOnb39Router,
  "post",
  "/tutorials/assignment-submission/step",
  [],
  stepBody,
  ({ actor, body }) => submitTut.step(actor, body.index, body.done),
  200,
);
ep(registryOnb39Router, "get", "/tutorials/assignment-submission/stats", [], null, ({ actor }) =>
  submitTut.stats(actor),
);
ep(registryOnb39Router, "get", "/tutorials/quiz-taking", [], null, ({ actor }) =>
  quizTut.open(actor),
);
ep(
  registryOnb39Router,
  "post",
  "/tutorials/quiz-taking/step",
  [],
  stepBody,
  ({ actor, body }) => quizTut.step(actor, body.index, body.done),
  200,
);
ep(registryOnb39Router, "get", "/tutorials/quiz-taking/stats", [], null, ({ actor }) =>
  quizTut.stats(actor),
);
ep(registryOnb39Router, "get", "/tutorials/live-class", [], null, ({ actor }) =>
  liveTut.open(actor),
);
ep(
  registryOnb39Router,
  "post",
  "/tutorials/live-class/step",
  [],
  stepBody,
  ({ actor, body }) => liveTut.step(actor, body.index, body.done),
  200,
);
ep(registryOnb39Router, "get", "/tutorials/live-class/stats", [], null, ({ actor }) =>
  liveTut.stats(actor),
);
ep(registryOnb39Router, "get", "/tutorials/library-usage", [], null, ({ actor }) =>
  libTut.open(actor),
);
ep(
  registryOnb39Router,
  "post",
  "/tutorials/library-usage/step",
  [],
  stepBody,
  ({ actor, body }) => libTut.step(actor, body.index, body.done),
  200,
);
ep(registryOnb39Router, "get", "/tutorials/library-usage/stats", [], null, ({ actor }) =>
  libTut.stats(actor),
);
ep(registryOnb39Router, "get", "/tutorials/ai-assistant", [], null, ({ actor }) =>
  aiGuide.open(actor),
);
ep(
  registryOnb39Router,
  "post",
  "/tutorials/ai-assistant/step",
  [],
  stepBody,
  ({ actor, body }) => aiGuide.step(actor, body.index, body.done),
  200,
);
ep(registryOnb39Router, "get", "/tutorials/ai-assistant/stats", [], null, ({ actor }) =>
  aiGuide.stats(actor),
);
/* ONB011 + ONB012 */
ep(registryOnb39Router, "get", "/guidance/academic-integrity", [], null, ({ actor }) =>
  integrity.page(actor),
);
ep(
  registryOnb39Router,
  "post",
  "/guidance/academic-integrity/acknowledge",
  [],
  null,
  ({ actor }) => integrity.acknowledgeRead(actor),
  200,
);
ep(registryOnb39Router, "get", "/guidance/academic-integrity/status", [], null, ({ actor }) =>
  integrity.status(actor),
);
ep(registryOnb39Router, "get", "/guidance/academic-integrity/coverage", [], null, ({ actor }) =>
  integrity.coverage(actor),
);
ep(registryOnb39Router, "get", "/guidance/accessibility", [], null, ({ actor }) =>
  access.page(actor),
);
ep(
  registryOnb39Router,
  "post",
  "/guidance/accessibility/acknowledge",
  [],
  null,
  ({ actor }) => access.acknowledgeRead(actor),
  200,
);
ep(registryOnb39Router, "get", "/guidance/accessibility/status", [], null, ({ actor }) =>
  access.status(actor),
);
ep(registryOnb39Router, "get", "/guidance/accessibility/coverage", [], null, ({ actor }) =>
  access.coverage(actor),
);
/* ONB013 */
ep(registryOnb39Router, "get", "/troubleshooting", [], null, ({ actor, q }) =>
  troubleshoot.guides(actor, q("category")),
);
ep(
  registryOnb39Router,
  "post",
  "/troubleshooting/feedback",
  [],
  z.object({ slug: z.string(), helpful: z.boolean(), comment: z.string().optional() }),
  ({ actor, body }) => troubleshoot.feedback(actor, body.slug, body.helpful, body.comment),
  200,
);
ep(registryOnb39Router, "get", "/troubleshooting/weak-spots", [], null, ({ actor }) =>
  troubleshoot.weakSpots(actor),
);
/* ONB014 */
ep(registryOnb39Router, "get", "/faq", [], null, ({ actor }) => faqHelp.forRole(actor));
ep(
  registryOnb39Router,
  "post",
  "/faq/ask",
  [],
  z.object({ question: z.string(), category: z.string().optional() }),
  ({ actor, body }) => faqHelp.ask(actor, body.question, body.category),
  200,
);
ep(registryOnb39Router, "get", "/faq/unanswered", [], null, ({ actor }) =>
  faqHelp.unanswered(actor),
);
/* ONB015 */
ep(registryOnb39Router, "get", "/search", [], null, ({ actor, q }) =>
  helpSearch.search(actor, q("q") ?? "", Number(q("limit") ?? 20)),
);
ep(registryOnb39Router, "get", "/search/gaps", [], null, ({ actor }) =>
  Promise.resolve(helpSearch.gaps(actor)),
);
/* ONB016 */
ep(registryOnb39Router, "get", "/home", [], null, ({ actor }) => roleHelp.home(actor));
ep(
  registryOnb39Router,
  "post",
  "/articles/audience",
  [],
  z.object({ slug: z.string(), audience: z.array(z.string()) }),
  ({ actor, body }) => roleHelp.setAudience(actor, body.slug, body.audience),
  200,
);
/* article authoring (shared by ONB005-025) */
ep(
  registryOnb39Router,
  "post",
  "/articles/seed",
  [],
  null,
  ({ actor }) =>
    kit.HELP_AUTHORS.includes(actor.role)
      ? seedStarter(true)
      : Promise.reject(Object.assign(new Error("Not allowed."), { status: 403 })),
  200,
);
ep(registryOnb39Router, "get", "/articles/open", [], null, ({ actor, q }) =>
  kit.open(actor, q("slug") ?? ""),
);
ep(
  registryOnb39Router,
  "post",
  "/articles/publish",
  [],
  z.object({ slug: z.string(), publish: z.boolean() }),
  ({ actor, body }) => kit.setStatus(actor, body.slug, body.publish ? "published" : "draft"),
  200,
);
ep(
  registryOnb39Router,
  "post",
  "/articles",
  [],
  z.object({
    slug: z.string(),
    kind: z.string(),
    title: z.string(),
    summary: z.string(),
    body: z.string(),
    steps: z.array(z.string()).optional(),
    audience: z.array(z.string()).optional(),
    note: z.string().default(""),
    escalationCategory: z.string().optional(),
    reviewEveryDays: z.number().int().optional(),
  }),
  ({ actor, body }) => {
    const { note, ...a } = body;
    return kit.save(actor, a, note);
  },
);
/* ONB017 */
ep(registryOnb39Router, "get", "/videos", [], null, ({ actor }) => videos.list(actor));
ep(registryOnb39Router, "get", "/videos/watch", [], null, ({ actor, q }) =>
  videos.watch(actor, q("slug") ?? ""),
);
ep(
  registryOnb39Router,
  "post",
  "/videos",
  [],
  z.object({
    slug: z.string(),
    title: z.string(),
    summary: z.string(),
    transcript: z.string(),
    durationSec: z.number().int(),
    mediaUrl: z.string().optional(),
    mediaAssetId: z.string().optional(),
    audience: z.array(z.string()).optional(),
    note: z.string().optional(),
  }),
  ({ actor, body }) => videos.addVideo(actor, body),
);
ep(
  registryOnb39Router,
  "post",
  "/videos/publish",
  [],
  z.object({ slug: z.string(), publish: z.boolean() }),
  ({ actor, body }) =>
    body.publish ? videos.publish(actor, body.slug) : videos.unpublish(actor, body.slug),
  200,
);
ep(
  registryOnb39Router,
  "post",
  "/videos/watched",
  [],
  z.object({ slug: z.string() }),
  ({ actor, body }) => videos.markWatched(actor, body.slug),
  200,
);
ep(registryOnb39Router, "get", "/videos/missing-transcripts", [], null, ({ actor }) =>
  videos.missingTranscripts(actor),
);
/* ONB018 */
ep(registryOnb39Router, "get", "/downloads", [], null, ({ actor }) => downloads.list(actor));
ep(registryOnb39Router, "get", "/downloads/get", [], null, ({ actor, q }) =>
  downloads.download(actor, q("slug") ?? ""),
);
ep(
  registryOnb39Router,
  "post",
  "/downloads",
  [],
  z.object({
    slug: z.string(),
    title: z.string(),
    summary: z.string(),
    format: z.string(),
    mediaUrl: z.string().optional(),
    mediaAssetId: z.string().optional(),
    audience: z.array(z.string()).optional(),
    note: z.string().optional(),
  }),
  ({ actor, body }) => downloads.addGuide(actor, body),
);
ep(
  registryOnb39Router,
  "post",
  "/downloads/publish",
  [],
  z.object({ slug: z.string() }),
  ({ actor, body }) => downloads.publish(actor, body.slug),
  200,
);
ep(registryOnb39Router, "get", "/downloads/usage", [], null, ({ actor }) => downloads.usage(actor));
/* ONB019 */
ep(registryOnb39Router, "get", "/revisions", [], null, ({ actor, q }) =>
  revisions.history(actor, q("slug") ?? ""),
);
ep(registryOnb39Router, "get", "/revisions/compare", [], null, ({ actor, q }) =>
  revisions.compare(actor, q("slug") ?? "", Number(q("from")), Number(q("to"))),
);
ep(
  registryOnb39Router,
  "post",
  "/revisions/restore",
  [],
  z.object({ slug: z.string(), version: z.number().int(), note: z.string() }),
  ({ actor, body }) => revisions.restore(actor, body.slug, body.version, body.note),
  200,
);
/* ONB020 */
ep(registryOnb39Router, "get", "/reviews", [], null, ({ actor }) => reviews.board(actor));
ep(
  registryOnb39Router,
  "post",
  "/reviews/schedule",
  [],
  z.object({
    slug: z.string(),
    ownerId: z.string().optional(),
    everyDays: z.number().int().optional(),
  }),
  ({ actor, body }) => reviews.schedule(actor, body.slug, body),
  200,
);
ep(
  registryOnb39Router,
  "post",
  "/reviews/done",
  [],
  z.object({ slug: z.string() }),
  ({ actor, body }) => reviews.markReviewed(actor, body.slug),
  200,
);
ep(
  registryOnb39Router,
  "post",
  "/reviews/remind",
  [],
  null,
  ({ actor }) =>
    kit.HELP_AUTHORS.includes(actor.role)
      ? reviews.remindOwners()
      : Promise.reject(Object.assign(new Error("Not allowed."), { status: 403 })),
  200,
);
/* ONB021 */
ep(registryOnb39Router, "get", "/onboarding-tracking", [], null, ({ actor }) =>
  tracking.summary(actor),
);
ep(registryOnb39Router, "get", "/onboarding-tracking/stalled", [], null, ({ actor, q }) =>
  tracking.stalled(actor, q("audience") ?? "student"),
);
ep(
  registryOnb39Router,
  "post",
  "/onboarding-tracking/nudge",
  [],
  null,
  ({ actor }) => tracking.nudgeStalled(actor),
  200,
);
/* ONB022 */
ep(registryOnb39Router, "get", "/escalation", [], null, ({ actor, q }) =>
  escalation.routes(actor, q("slug")),
);
ep(
  registryOnb39Router,
  "post",
  "/escalation/ticket",
  [],
  z.object({
    slug: z.string().optional(),
    subject: z.string().optional(),
    body: z.string().optional(),
  }),
  ({ actor, body }) => escalation.ticket(actor, body.slug, body),
);
ep(
  registryOnb39Router,
  "post",
  "/escalation/record",
  [],
  z.object({ route: z.string(), slug: z.string().optional() }),
  ({ actor, body }) => escalation.record(actor, body.route, body.slug),
  200,
);
ep(registryOnb39Router, "get", "/escalation/report", [], null, ({ actor }) =>
  escalation.report(actor),
);
/* ONB023 */
ep(registryOnb39Router, "get", "/guides/course-design", [], null, ({ actor }) =>
  courseGuide.open(actor),
);
ep(
  registryOnb39Router,
  "post",
  "/guides/course-design/step",
  [],
  stepBody,
  ({ actor, body }) => courseGuide.step(actor, body.index, body.done),
  200,
);
ep(registryOnb39Router, "get", "/guides/course-design/stats", [], null, ({ actor }) =>
  courseGuide.stats(actor),
);
/* ONB024 */
ep(registryOnb39Router, "get", "/guides/assessment-design", [], null, ({ actor }) =>
  assessGuide.open(actor),
);
ep(
  registryOnb39Router,
  "post",
  "/guides/assessment-design/step",
  [],
  stepBody,
  ({ actor, body }) => assessGuide.step(actor, body.index, body.done),
  200,
);
ep(registryOnb39Router, "get", "/guides/assessment-design/stats", [], null, ({ actor }) =>
  assessGuide.stats(actor),
);
/* ONB025 */
ep(registryOnb39Router, "get", "/guides/administrator-operations", [], null, ({ actor }) =>
  opsGuide.open(actor),
);
ep(
  registryOnb39Router,
  "post",
  "/guides/administrator-operations/step",
  [],
  stepBody,
  ({ actor, body }) => opsGuide.step(actor, body.index, body.done),
  200,
);
ep(registryOnb39Router, "get", "/guides/administrator-operations/stats", [], null, ({ actor }) =>
  opsGuide.stats(actor),
);
