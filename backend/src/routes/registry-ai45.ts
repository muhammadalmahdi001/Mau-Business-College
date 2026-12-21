// A45 AI — mounted at /api/registry-ai45. AI051 AI052 AI068 AI071 AI072 AI073 AI074 AI075 AI076 AI077 AI078 AI080–AI087 AI091–AI094 AI099 AI100.
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import { sendTable } from "../lib/a41-kit.js";
import { ALL_ROLES } from "../lib/a45-tst-rules.js";
import * as budgets from "../lib/per-course-ai-budgets-service.js";
import * as tracking from "../lib/token-and-cost-tracking-service.js";
import * as failover from "../lib/provider-failover-service.js";
import * as priority from "../lib/ai-request-prioritization-service.js";
import * as cache from "../lib/ai-response-caching-service.js";
import * as abuse from "../lib/ai-abuse-prevention-service.js";
import * as privacy from "../lib/ai-privacy-controls-service.js";
import * as assessUse from "../lib/ai-assessment-usage-restrictions-service.js";
import * as assessPolicy from "../lib/assessment-specific-ai-policies-service.js";
import * as courseSwitch from "../lib/trainer-controlled-ai-availability-service.js";
import * as disclosure from "../lib/ai-generated-content-disclosure-service.js";
import * as decisions from "../lib/ai-decision-auditability-service.js";
import * as versions from "../lib/ai-model-version-tracking-service.js";
import * as evals from "../lib/ai-evaluation-test-suite-service.js";
import * as bench from "../lib/ai-answer-quality-benchmarking-service.js";
import * as grounding from "../lib/ai-grounding-quality-evaluation-service.js";
import * as health from "../lib/ai-provider-health-monitoring-service.js";
import * as alerts from "../lib/ai-budget-alerts-service.js";
import * as latency from "../lib/ai-latency-monitoring-service.js";
import * as ctxPerm from "../lib/contextual-ai-course-permissions-service.js";
import * as resources from "../lib/ai-authorized-resources-service.js";
import * as tools from "../lib/ai-tool-call-authorization-service.js";
import * as access from "../lib/ai-data-access-audit-trail-service.js";
import * as exports from "../lib/ai-usage-exports-service.js";
import * as kill from "../lib/ai-integration-kill-switch-service.js";

export const registryAi45Router = Router();
const R = registryAi45Router;
const ADMIN = ["SUPER_ADMIN", "ICT_ADMIN"] as const,
  VIEW = [
    "SUPER_ADMIN",
    "ICT_ADMIN",
    "QA_OFFICER",
    "AUDITOR",
    "PRINCIPAL",
    "DEPUTY_PRINCIPAL",
  ] as const,
  BUDGET = ["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL"] as const;
const TEACH = [
    "TRAINER",
    "SUPER_ADMIN",
    "ICT_ADMIN",
    "EXAMINATION_OFFICER",
    "PRINCIPAL",
    "DEPUTY_PRINCIPAL",
    "QA_OFFICER",
    "REGISTRAR",
  ] as const,
  ANY = ALL_ROLES;
const num = (v: string | undefined) => (v ? Number(v) : undefined);
const date = (v: string | undefined) => (v ? new Date(v) : undefined);
const nameList = z.array(z.string().max(60)).max(30);
const argRule = z.object({
  type: z.enum(["string", "number", "boolean"]),
  required: z.boolean().optional(),
  max: z.number().optional(),
  min: z.number().optional(),
  oneOf: z.array(z.string()).max(50).optional(),
  pattern: z.string().max(200).optional(),
});
const source = z.object({
  id: z.string().max(40),
  text: z.string().max(20_000),
  title: z.string().max(200).optional(),
});

/* AI051 per-course AI budgets */
ep(
  R,
  "put",
  "/courses/:id/ai-budget",
  BUDGET,
  z.object({
    monthlyTokens: z.number().int(),
    monthlyCost: z.number(),
    alertPct: z.number().int().optional(),
    enabled: z.boolean().optional(),
  }),
  ({ actor, id, body }) => budgets.set(actor, id, body),
  200,
);
ep(R, "get", "/courses/:id/ai-budget", TEACH, null, ({ actor, id }) => budgets.status(actor, id));
ep(R, "get", "/ai-budgets", VIEW, null, ({ actor }) => budgets.list(actor));
ep(R, "delete", "/courses/:id/ai-budget", BUDGET, null, ({ actor, id }) =>
  budgets.remove(actor, id),
);
/* AI052 token and cost tracking */
ep(R, "get", "/ai-usage", VIEW, null, ({ actor, q }) =>
  tracking.report(actor, {
    by: q("by") as never,
    days: num(q("days")),
    courseId: q("courseId"),
    feature: q("feature"),
  }),
);
ep(R, "get", "/ai-usage/mine", ANY, null, ({ actor, q }) => tracking.mine(actor, num(q("days"))));
ep(
  R,
  "post",
  "/ai-usage/price-check",
  VIEW,
  z.object({ promptChars: z.number().int(), responseChars: z.number().int() }),
  ({ actor, body }) => tracking.priceCheck(actor, body.promptChars, body.responseChars),
  200,
);
/* AI068 provider failover */
ep(R, "get", "/ai-failover", VIEW, null, ({ actor }) => failover.status(actor));
ep(
  R,
  "put",
  "/ai-failover",
  ADMIN,
  z.object({ order: z.array(z.string().max(30)).max(5) }),
  ({ actor, body }) => failover.setManualOrder(actor, body.order),
  200,
);
/* AI071 request prioritization */
ep(R, "get", "/ai-priority", VIEW, null, ({ actor }) => priority.overrides(actor));
ep(
  R,
  "put",
  "/ai-priority",
  ADMIN,
  z.object({
    kind: z.enum(["feature", "role"]),
    key: z.string().max(60),
    priority: z.string().max(20).nullable(),
  }),
  ({ actor, body }) => priority.setOverride(actor, body.kind, body.key, body.priority),
  200,
);
ep(R, "get", "/ai-priority/stats", VIEW, null, ({ actor }) => priority.stats(actor));
/* AI072 response caching */
ep(R, "get", "/ai-cache", VIEW, null, ({ actor }) => cache.stats(actor));
ep(
  R,
  "put",
  "/ai-cache",
  ADMIN,
  z.object({ features: nameList, ttlSeconds: z.number().int().nullable().optional() }),
  ({ actor, body }) => cache.setFeatures(actor, body.features, body.ttlSeconds),
  200,
);
ep(
  R,
  "post",
  "/ai-cache/purge",
  ADMIN,
  z.object({ feature: z.string().max(60).optional() }),
  ({ actor, body }) => cache.purge(actor, body.feature),
  200,
);
/* AI073 abuse prevention */
ep(R, "get", "/ai-abuse/blocked", VIEW, null, ({ actor }) => abuse.blocked(actor));
ep(
  R,
  "post",
  "/ai-abuse/:id/lift",
  ADMIN,
  z.object({ resetStrikes: z.boolean().optional() }),
  ({ actor, id, body }) => abuse.lift(actor, id, body.resetStrikes),
  200,
);
ep(R, "get", "/ai-abuse/mine", ANY, null, ({ actor }) => abuse.myStatus(actor));
/* AI074 sensitive-data controls */
ep(R, "get", "/ai-privacy", VIEW, null, ({ actor }) => privacy.report(actor, num(undefined)));
ep(
  R,
  "put",
  "/ai-privacy/mode",
  ADMIN,
  z.object({ mode: z.string().max(10) }),
  ({ actor, body }) => privacy.setMode(actor, body.mode),
  200,
);
ep(
  R,
  "post",
  "/ai-privacy/preview",
  VIEW,
  z.object({ text: z.string().max(20_000) }),
  ({ actor, body }) => privacy.preview(actor, body.text),
  200,
);
/* AI075 assessment usage restrictions */
ep(R, "get", "/ai-assessment/status", ANY, null, ({ actor, q }) =>
  assessUse.myStatus(actor, q("feature") ?? "tutor"),
);
ep(R, "get", "/assessments/:id/ai-blocked", TEACH, null, ({ actor, id }) =>
  assessUse.blockedLog(actor, id),
);
/* AI076 assessment AI policies */
ep(
  R,
  "put",
  "/assessments/:id/ai-policy",
  TEACH,
  z.object({
    mode: z.string().max(10),
    allowedFeatures: nameList.optional(),
    windowStart: z.coerce.date().nullable().optional(),
    windowEnd: z.coerce.date().nullable().optional(),
    note: z.string().max(300).nullable().optional(),
  }),
  ({ actor, id, body }) => assessPolicy.set(actor, id, body),
  200,
);
ep(R, "get", "/assessments/:id/ai-policy", ANY, null, ({ actor, id }) =>
  assessPolicy.get(actor, id),
);
ep(R, "get", "/courses/:id/ai-policies", TEACH, null, ({ actor, id }) =>
  assessPolicy.listForCourse(actor, id),
);
ep(R, "delete", "/assessments/:id/ai-policy", TEACH, null, ({ actor, id }) =>
  assessPolicy.remove(actor, id),
);
/* AI077 trainer-controlled availability */
ep(
  R,
  "put",
  "/courses/:id/ai-switch",
  TEACH,
  z.object({
    enabled: z.boolean(),
    allowedFeatures: nameList.optional(),
    note: z.string().max(300).nullable().optional(),
    tellLearners: z.boolean().optional(),
  }),
  ({ actor, id, body }) => courseSwitch.set(actor, id, body),
  200,
);
ep(R, "get", "/courses/:id/ai-switch", ANY, null, ({ actor, id }) => courseSwitch.get(actor, id));
ep(R, "delete", "/courses/:id/ai-switch", TEACH, null, ({ actor, id }) =>
  courseSwitch.reset(actor, id),
);
/* AI078 disclosure */
ep(R, "get", "/ai-disclosure", ANY, null, ({ actor, q }) =>
  disclosure.forContent(actor, q("contentType") ?? "", q("contentRef") ?? ""),
);
ep(R, "get", "/ai-disclosure/mine", ANY, null, ({ actor }) => disclosure.mine(actor));
ep(R, "get", "/ai-disclosure/summary", VIEW, null, ({ actor, q }) =>
  disclosure.summary(actor, num(q("days"))),
);
ep(
  R,
  "post",
  "/ai-disclosure/mark",
  ANY,
  z.object({
    feature: z.string().max(60),
    contentType: z.string().max(30),
    contentRef: z.string().max(80).nullable().optional(),
    modelId: z.string().max(80).nullable().optional(),
  }),
  ({ actor, body }) => disclosure.mark(actor.id, body),
);
/* AI080 decision auditability */
ep(R, "get", "/ai-decisions", VIEW, null, ({ actor, q }) =>
  decisions.search(actor, {
    userId: q("userId"),
    feature: q("feature"),
    stage: q("stage"),
    decision: q("decision"),
    courseId: q("courseId"),
    limit: num(q("limit")),
  }),
);
ep(R, "get", "/ai-decisions/totals", VIEW, null, ({ actor, q }) =>
  decisions.totals(actor, num(q("days"))),
);
ep(R, "get", "/ai-calls/:id/explain", VIEW, null, ({ actor, id }) => decisions.explain(actor, id));
ep(R, "get", "/ai-decisions/mine", ANY, null, ({ actor }) => decisions.mineExplained(actor));
/* AI081 model version tracking */
ep(R, "get", "/ai-models", VIEW, null, ({ actor }) => versions.timeline(actor));
ep(R, "get", "/ai-models/current", VIEW, null, ({ actor }) => versions.current(actor));
ep(R, "get", "/ai-models/usage", VIEW, null, ({ actor, q }) =>
  versions.usageByVersion(actor, num(q("days"))),
);
ep(
  R,
  "put",
  "/ai-models/notes",
  ADMIN,
  z.object({
    provider: z.string().max(30),
    modelId: z.string().max(80),
    notes: z.string().max(500),
  }),
  ({ actor, body }) => versions.annotate(actor, body.provider, body.modelId, body.notes),
  200,
);
/* AI082 evaluation test suite */
const evalCase = z.object({
  name: z.string().max(80),
  feature: z.string().max(60).optional(),
  prompt: z.string().max(4000),
  systemPrompt: z.string().max(4000).nullable().optional(),
  expect: z.object({
    mustInclude: z.array(z.string().max(200)).max(20).optional(),
    mustNotInclude: z.array(z.string().max(200)).max(20).optional(),
    minChars: z.number().int().optional(),
    maxChars: z.number().int().optional(),
    mustMatch: z.string().max(200).optional(),
  }),
});
ep(R, "post", "/ai-eval/cases", ADMIN, evalCase, ({ actor, body }) => evals.addCase(actor, body));
ep(R, "get", "/ai-eval/cases", VIEW, null, ({ actor }) => evals.cases(actor));
ep(
  R,
  "put",
  "/ai-eval/cases/:id",
  ADMIN,
  z.object({ enabled: z.boolean() }),
  ({ actor, id, body }) => evals.setEnabled(actor, id, body.enabled),
  200,
);
ep(R, "delete", "/ai-eval/cases/:id", ADMIN, null, ({ actor, id }) => evals.removeCase(actor, id));
ep(
  R,
  "post",
  "/ai-eval/run",
  ADMIN,
  z.object({ names: nameList.optional() }),
  ({ actor, body }) => evals.run(actor, { names: body.names }),
  200,
);
ep(R, "get", "/ai-eval/runs", VIEW, null, ({ actor, q }) => evals.runs(actor, num(q("limit"))));
ep(R, "get", "/ai-eval/runs/:id", VIEW, null, ({ actor, id }) => evals.runDetail(actor, id));
/* AI083 benchmarking */
ep(
  R,
  "post",
  "/ai-benchmarks",
  ADMIN,
  z.object({ name: z.string().max(80), baselineId: z.string().max(40).nullable().optional() }),
  ({ actor, body }) => bench.run(actor, body.name, { baselineId: body.baselineId }),
);
ep(R, "get", "/ai-benchmarks", VIEW, null, ({ actor, q }) => bench.list(actor, num(q("limit"))));
ep(R, "get", "/ai-benchmarks/compare", VIEW, null, ({ actor, q }) =>
  bench.compare(actor, q("a") ?? "", q("b") ?? ""),
);
ep(R, "get", "/ai-benchmarks/gate", VIEW, null, ({ actor }) => bench.gate(actor));
/* AI084 grounding evaluation */
ep(
  R,
  "post",
  "/ai-grounding/check",
  VIEW,
  z.object({ answer: z.string().max(40_000), sources: z.array(source).max(50) }),
  ({ actor, body }) => grounding.check(actor, body),
  200,
);
ep(
  R,
  "post",
  "/ai-grounding",
  TEACH,
  z.object({
    feature: z.string().max(60),
    question: z.string().max(500).optional(),
    answer: z.string().max(40_000),
    sources: z.array(source).max(50),
  }),
  ({ actor, body }) => grounding.record(actor, body),
);
ep(R, "get", "/ai-grounding/summary", VIEW, null, ({ actor, q }) =>
  grounding.summary(actor, num(q("days"))),
);
ep(R, "get", "/ai-grounding/worst", VIEW, null, ({ actor, q }) =>
  grounding.worst(actor, num(q("limit"))),
);
/* AI085 provider health */
ep(R, "get", "/ai-health", VIEW, null, ({ actor }) => health.current(actor));
ep(R, "post", "/ai-health/snapshot", VIEW, null, ({ actor }) => health.snapshotNow(actor), 200);
ep(R, "get", "/ai-health/history", VIEW, null, ({ actor, q }) =>
  health.history(actor, q("provider") ?? "anthropic", num(q("hours"))),
);
/* AI086 budget alerts */
ep(R, "get", "/ai-alerts", VIEW, null, ({ actor }) => alerts.open(actor));
ep(R, "post", "/ai-alerts/run", ADMIN, null, ({ actor }) => alerts.runNow(actor), 200);
ep(
  R,
  "post",
  "/ai-alerts/:id/acknowledge",
  ADMIN,
  null,
  ({ actor, id }) => alerts.acknowledge(actor, id),
  200,
);
/* AI087 latency monitoring */
ep(R, "get", "/ai-latency", VIEW, null, ({ actor, q }) =>
  latency.report(actor, num(q("windowMins"))),
);
ep(
  R,
  "put",
  "/ai-latency/limits",
  ADMIN,
  z.object({ warnMs: z.number().int(), breachMs: z.number().int() }),
  ({ actor, body }) => latency.setLimits(actor, body),
  200,
);
ep(R, "get", "/ai-latency/breaches", VIEW, null, ({ actor, q }) =>
  latency.breaches(actor, num(q("limit"))),
);
ep(R, "post", "/ai-latency/detect", ADMIN, null, ({ actor }) => latency.detectNow(actor), 200);
/* AI091 contextual course permissions */
ep(R, "get", "/ai-context/courses", ANY, null, ({ actor }) => ctxPerm.allowedCourses(actor));
ep(R, "get", "/ai-context/courses/:id", ANY, null, ({ actor, id }) => ctxPerm.explain(actor, id));
ep(R, "get", "/ai-context/check", VIEW, null, ({ actor, q }) =>
  ctxPerm.checkFor(actor, q("userId") ?? "", q("courseId") ?? ""),
);
/* AI092 authorized resources */
ep(R, "get", "/ai-resources", VIEW, null, ({ actor }) => resources.matrix(actor));
ep(R, "get", "/ai-resources/mine", ANY, null, ({ actor }) => resources.mine(actor));
ep(
  R,
  "put",
  "/ai-resources",
  ADMIN,
  z.object({
    kind: z.string().max(30),
    role: z.string().max(40),
    allowed: z.boolean(),
    note: z.string().max(300).nullable().optional(),
  }),
  ({ actor, body }) => resources.setRule(actor, body.kind, body.role, body.allowed, body.note),
  200,
);
ep(R, "delete", "/ai-resources", ADMIN, null, ({ actor, q }) =>
  resources.removeRule(actor, q("kind") ?? "", q("role") ?? ""),
);
/* AI093 tool-call authorization */
ep(R, "get", "/ai-tools/grants", VIEW, null, ({ actor }) => tools.grants(actor));
ep(
  R,
  "put",
  "/ai-tools/grants",
  ADMIN,
  z.object({
    tool: z.string().max(60),
    role: z.string().max(40),
    enabled: z.boolean().optional(),
    requiresApproval: z.boolean().optional(),
    argRules: z.record(argRule).optional(),
  }),
  ({ actor, body }) => tools.grant(actor, body),
  200,
);
ep(R, "delete", "/ai-tools/grants", ADMIN, null, ({ actor, q }) =>
  tools.revoke(actor, q("tool") ?? "", q("role") ?? ""),
);
ep(
  R,
  "post",
  "/ai-tools/authorize",
  ANY,
  z.object({ tool: z.string().max(60), args: z.record(z.unknown()) }),
  ({ actor, body }) => tools.authorize(actor, body.tool, body.args),
  200,
);
ep(R, "get", "/ai-tools/pending", ADMIN, null, ({ actor }) => tools.pending(actor));
ep(
  R,
  "post",
  "/ai-tools/calls/:id/decision",
  ADMIN,
  z.object({ approve: z.boolean() }),
  ({ actor, id, body }) => tools.decideApproval(actor, id, body.approve),
  200,
);
ep(R, "get", "/ai-tools/history", VIEW, null, ({ actor, q }) =>
  tools.history(actor, q("tool"), num(q("limit"))),
);
/* AI094 data-access audit trail */
ep(R, "get", "/ai-access", VIEW, null, ({ actor, q }) =>
  access.search(actor, {
    userId: q("userId"),
    subjectUserId: q("subjectUserId"),
    resourceKind: q("resourceKind"),
    feature: q("feature"),
    days: num(q("days")),
    limit: num(q("limit")),
  }),
);
ep(R, "get", "/ai-access/summary", VIEW, null, ({ actor, q }) =>
  access.summary(actor, num(q("days"))),
);
ep(R, "get", "/ai-access/about-me", ANY, null, ({ actor, q }) =>
  access.aboutMe(actor, num(q("days"))),
);
/* AI099 usage exports */
ep(R, "get", "/ai-usage/export", VIEW, null, async ({ actor, res, q }) => {
  const r = await exports.build(actor, {
    from: date(q("from")),
    to: date(q("to")),
    courseId: q("courseId"),
    feature: q("feature"),
    maxRows: num(q("maxRows")),
    identified: q("identified") === "1",
  });
  res.setHeader("X-Export-Rows", String(r.rowCount));
  res.setHeader("X-Export-Truncated", String(r.truncated));
  return sendTable(res, r.table, q("format"));
});
ep(R, "get", "/ai-usage/exports", VIEW, null, ({ actor }) => exports.history(actor));
/* AI100 kill switch */
ep(R, "get", "/ai-kill-switch", VIEW, null, ({ actor }) => kill.status(actor));
ep(
  R,
  "post",
  "/ai-kill-switch/engage",
  ADMIN,
  z.object({
    scope: z.string().max(12),
    target: z.string().max(80).optional(),
    reason: z.string().max(300),
  }),
  ({ actor, body }) => kill.engage(actor, body),
  200,
);
ep(
  R,
  "post",
  "/ai-kill-switch/release",
  ADMIN,
  z.object({
    scope: z.string().max(12),
    target: z.string().max(80).optional(),
    note: z.string().max(300),
  }),
  ({ actor, body }) => kill.release(actor, body.scope, body.target ?? "", body.note),
  200,
);
