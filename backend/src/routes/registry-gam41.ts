// A41 GAM — mounted at /api/registry-gam41. Optional gamification: points, streaks, challenges, milestones, celebrations, goals, leaderboards and their privacy, private comparisons, trainer rules, badge eligibility, accessibility controls, non-competitive alternatives, analytics, notifications, anti-abuse and configuration.
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import * as points from "../lib/learning-achievement-point-service.js";
import * as streak from "../lib/learning-streak-service.js";
import * as challenges from "../lib/optional-learning-challenge-service.js";
import * as revision from "../lib/revision-milestone-service.js";
import * as competency from "../lib/competency-milestone-service.js";
import * as celebrations from "../lib/progress-celebration-service.js";
import * as goals from "../lib/personalized-achievement-goal-service.js";
import * as leaderboard from "../lib/optional-leaderboard-service.js";
import * as comparison from "../lib/private-progress-comparison-service.js";
import * as rules from "../lib/trainer-achievement-rule-service.js";
import * as eligibility from "../lib/badge-eligibility-validation-service.js";
import * as access from "../lib/gamification-accessibility-control-service.js";
import * as lbPrivacy from "../lib/leaderboard-privacy-setting-service.js";
import * as coop from "../lib/noncompetitive-alternative-service.js";
import * as analytics from "../lib/gamification-analytics-service.js";
import * as abuse from "../lib/gamification-anti-abuse-service.js";
import * as config from "../lib/gamification-configuration-service.js";
import { sendTable } from "../lib/a41-kit.js";
export const registryGam41Router = Router();

const ms = z.object({
  courseId: z.string().optional(),
  title: z.string(),
  threshold: z.number().int(),
  rewardPoints: z.number().int(),
});
/* GAM001 */
ep(registryGam41Router, "post", "/points/sync", [], null, ({ actor }) => points.sync(actor), 200);
ep(registryGam41Router, "get", "/points/summary", [], null, ({ actor, q }) =>
  points.summary(actor, q("courseId")),
);
/* GAM003 */
ep(registryGam41Router, "get", "/streak", [], null, ({ actor }) => streak.mine(actor));
/* GAM004 */
ep(registryGam41Router, "get", "/challenges/metrics", [], null, async () => challenges.metrics());
ep(registryGam41Router, "get", "/challenges", [], null, ({ actor }) => challenges.available(actor));
ep(
  registryGam41Router,
  "post",
  "/challenges",
  [],
  z.object({
    courseId: z.string().optional(),
    title: z.string(),
    description: z.string(),
    metric: z.string(),
    target: z.number().int(),
    rewardPoints: z.number().int(),
    startsAt: z.string(),
    endsAt: z.string(),
  }),
  ({ actor, body }) => challenges.create(actor, body),
);
ep(
  registryGam41Router,
  "post",
  "/challenges/:id/join",
  [],
  null,
  ({ actor, id }) => challenges.join(actor, id),
  200,
);
ep(
  registryGam41Router,
  "post",
  "/challenges/:id/leave",
  [],
  null,
  ({ actor, id }) => challenges.leave(actor, id),
  200,
);
ep(registryGam41Router, "get", "/challenges/:id/results", [], null, ({ actor, id }) =>
  challenges.results(actor, id),
);
/* GAM005 / GAM006 */
ep(registryGam41Router, "get", "/milestones/revision", [], null, ({ actor }) =>
  revision.mine(actor),
);
ep(registryGam41Router, "post", "/milestones/revision", [], ms, ({ actor, body }) =>
  revision.define(actor, body),
);
ep(registryGam41Router, "get", "/milestones/competency", [], null, ({ actor }) =>
  competency.mine(actor),
);
ep(registryGam41Router, "post", "/milestones/competency", [], ms, ({ actor, body }) =>
  competency.define(actor, body),
);
/* GAM007 */
ep(registryGam41Router, "get", "/celebrations", [], null, ({ actor }) =>
  celebrations.unseen(actor),
);
ep(
  registryGam41Router,
  "post",
  "/celebrations/seen",
  [],
  z.object({ ids: z.array(z.string()).max(20) }),
  ({ actor, body }) => celebrations.markSeen(actor, body.ids),
  200,
);
ep(registryGam41Router, "get", "/celebrations/history", [], null, ({ actor }) =>
  celebrations.history(actor),
);
/* GAM008 */
ep(registryGam41Router, "get", "/goals/metrics", [], null, async () => goals.metrics());
ep(registryGam41Router, "get", "/goals", [], null, ({ actor }) => goals.mine(actor));
ep(
  registryGam41Router,
  "post",
  "/goals",
  [],
  z.object({
    title: z.string(),
    metric: z.string(),
    target: z.number().int(),
    deadline: z.string().optional(),
  }),
  ({ actor, body }) => goals.create(actor, body),
);
ep(
  registryGam41Router,
  "post",
  "/goals/:id/drop",
  [],
  null,
  ({ actor, id }) => goals.drop(actor, id),
  200,
);
/* GAM009 / GAM015 */
ep(registryGam41Router, "get", "/leaderboard/:courseId", [], null, ({ actor, q, req }) =>
  leaderboard.board(actor, String(req.params.courseId), q("period") ?? "week"),
);
ep(registryGam41Router, "get", "/leaderboard-privacy", [], null, ({ actor }) =>
  lbPrivacy.get(actor),
);
ep(
  registryGam41Router,
  "post",
  "/leaderboard-privacy",
  [],
  z.object({
    optedIn: z.boolean().optional(),
    alias: z.string().optional(),
    showPoints: z.boolean().optional(),
  }),
  ({ actor, body }) => lbPrivacy.set(actor, body),
  200,
);
ep(registryGam41Router, "get", "/leaderboard-privacy/count", [], null, ({ actor }) =>
  lbPrivacy.optInCount(actor),
);
/* GAM010 */
ep(registryGam41Router, "get", "/comparison/:courseId", [], null, ({ actor, req }) =>
  comparison.compare(actor, String(req.params.courseId)),
);
/* GAM011 */
ep(registryGam41Router, "get", "/rules/defaults", [], null, async () => rules.defaults());
ep(registryGam41Router, "get", "/rules/:courseId", [], null, ({ actor, req }) =>
  rules.forCourse(actor, String(req.params.courseId)),
);
ep(
  registryGam41Router,
  "post",
  "/rules/:courseId",
  [],
  z.object({
    trigger: z.string(),
    points: z.number().int(),
    dailyCap: z.number().int(),
    active: z.boolean().optional(),
  }),
  ({ actor, body, req }) => rules.set(actor, String(req.params.courseId), body),
  200,
);
ep(
  registryGam41Router,
  "post",
  "/rules/:courseId/reset",
  [],
  z.object({ trigger: z.string() }),
  ({ actor, body, req }) => rules.reset(actor, String(req.params.courseId), body.trigger),
  200,
);
/* GAM012 */
ep(registryGam41Router, "get", "/eligibility/mine", [], null, ({ actor }) =>
  eligibility.explain(actor),
);
ep(registryGam41Router, "get", "/eligibility/check", [], null, ({ actor, q }) =>
  eligibility.validateAward(actor, q("studentId") ?? "", q("badgeId") ?? ""),
);
ep(registryGam41Router, "get", "/eligibility/course/:courseId", [], null, ({ actor, req }) =>
  eligibility.eligibleNow(actor, String(req.params.courseId)),
);
/* GAM014 + GAM016 */
ep(registryGam41Router, "get", "/accessibility", [], null, ({ actor }) =>
  access.visibleParts(actor),
);
ep(
  registryGam41Router,
  "post",
  "/accessibility",
  [],
  z.object({
    hideAll: z.boolean().optional(),
    reduceMotion: z.boolean().optional(),
    muteCelebrations: z.boolean().optional(),
    hideLeaderboards: z.boolean().optional(),
    cooperativeOnly: z.boolean().optional(),
  }),
  ({ actor, body }) => access.set(actor, body),
  200,
);
ep(registryGam41Router, "get", "/personal/:courseId", [], null, ({ actor, req }) =>
  coop.view(actor, String(req.params.courseId)),
);
/* GAM017 */
ep(registryGam41Router, "get", "/analytics", [], null, async ({ actor, q, res }) => {
  const t = await analytics.table(actor, q("courseId"));
  await sendTable(res, t, q("format"));
});
/* GAM019 */
ep(registryGam41Router, "get", "/abuse/flags", [], null, ({ actor, q }) =>
  abuse.flags(actor, q("open") !== "false"),
);
ep(
  registryGam41Router,
  "post",
  "/abuse/flags/:id/review",
  [],
  z.object({ action: z.enum(["clear", "reverse"]) }),
  ({ actor, id, body }) => abuse.review(actor, id, body.action),
  200,
);
/* GAM020 */
ep(registryGam41Router, "get", "/config", [], null, ({ actor, q }) =>
  config.get(actor, q("scope") ?? "global"),
);
ep(
  registryGam41Router,
  "post",
  "/config",
  [],
  z.object({
    scope: z.string(),
    enabled: z.boolean().optional(),
    pointsEnabled: z.boolean().optional(),
    streaksEnabled: z.boolean().optional(),
    challengesEnabled: z.boolean().optional(),
    leaderboardsEnabled: z.boolean().optional(),
    celebrationsEnabled: z.boolean().optional(),
  }),
  ({ actor, body }) => {
    const { scope, ...flags } = body;
    return config.set(actor, scope, flags);
  },
  200,
);
ep(
  registryGam41Router,
  "post",
  "/config/reset",
  [],
  z.object({ scope: z.string() }),
  ({ actor, body }) => config.reset(actor, body.scope),
  200,
);
/* GAM018 */
ep(registryGam41Router, "get", "/notifications", [], null, async ({ actor }) =>
  (await import("../lib/gamification-achievement-notification-service.js")).mine(actor.id),
);
