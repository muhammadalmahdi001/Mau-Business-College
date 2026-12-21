// A39 PERF — mounted at /api/registry-perf39. Thin wrappers over the performance, capacity and resilience services (one service per feature). Role checks live in the services.
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import * as queryOpt from "../lib/database-query-optimization-service.js";
import * as pool from "../lib/connection-pool-service.js";
import * as cacheStrategy from "../lib/cache-strategy-service.js";
import * as staticAssets from "../lib/static-asset-service.js";
import * as uploads from "../lib/chunked-upload-service.js";
import * as roleLimits from "../lib/role-rate-limit-service.js";
import * as dbCap from "../lib/database-capacity-service.js";
import * as storageCap from "../lib/storage-capacity-service.js";
import * as latency from "../lib/api-latency-alert-service.js";
import * as errorRate from "../lib/error-rate-alert-service.js";
import * as availability from "../lib/availability-monitor-service.js";
import * as slowQuery from "../lib/slow-query-service.js";
import * as backlog from "../lib/queue-backlog-service.js";
import * as resources from "../lib/resource-exhaustion-service.js";
import * as degrade from "../lib/graceful-degradation-service.js";
import * as breakers from "../lib/circuit-breaker-service.js";
import * as cacheInval from "../lib/cache-invalidation-service.js";
import * as capacityReport from "../lib/capacity-planning-report-service.js";
import * as slo from "../lib/slo-monitor-service.js";
import * as perfTests from "../lib/performance-test-report-service.js";
export const registryPerf39Router = Router();
const rule = z.object({
  name: z.string(),
  route: z.string().optional(),
  threshold: z.number(),
  windowMinutes: z.number().int().optional(),
  severity: z.string().optional(),
  cooldownMinutes: z.number().int().optional(),
  notifyRole: z.string().optional(),
  enabled: z.boolean().optional(),
});
/* PERF003 */
ep(registryPerf39Router, "get", "/query-advice", [], null, ({ actor, q }) =>
  queryOpt.advice(actor, Number(q("days") ?? 14)),
);
/* PERF004 */
ep(registryPerf39Router, "get", "/connection-pool", [], null, ({ actor }) => pool.check(actor));
/* PERF005 */
ep(registryPerf39Router, "get", "/cache-strategy", [], null, ({ actor }) =>
  cacheStrategy.report(actor),
);
ep(
  registryPerf39Router,
  "post",
  "/cache-strategy",
  [],
  z.object({ tag: z.string(), ttlSeconds: z.number().int(), note: z.string().optional() }),
  ({ actor, body }) => cacheStrategy.setPolicy(actor, body),
  200,
);
ep(
  registryPerf39Router,
  "post",
  "/cache-strategy/remove",
  [],
  z.object({ tag: z.string() }),
  ({ actor, body }) => cacheStrategy.removePolicy(actor, body.tag),
  200,
);
/* PERF006 */
ep(
  registryPerf39Router,
  "post",
  "/static-assets/probe",
  [],
  z.object({ url: z.string().url().optional() }),
  ({ actor, body }) => staticAssets.probe(actor, body.url),
  200,
);
/* PERF008 */
ep(
  registryPerf39Router,
  "post",
  "/uploads",
  [],
  z.object({
    fileName: z.string(),
    mimeType: z.string(),
    totalBytes: z.number().int(),
    chunkBytes: z.number().int(),
    purpose: z.string().optional(),
  }),
  ({ actor, body }) => uploads.start(actor, body),
);
ep(
  registryPerf39Router,
  "post",
  "/uploads/:id/chunk",
  [],
  z.object({ index: z.number().int().min(0), data: z.string().max(6_000_000) }),
  ({ actor, id, body }) => uploads.putChunk(actor, id, body.index, body.data),
  200,
);
ep(registryPerf39Router, "get", "/uploads/:id", [], null, ({ actor, id }) =>
  uploads.status(actor, id),
);
ep(
  registryPerf39Router,
  "post",
  "/uploads/:id/complete",
  [],
  z.object({ sha256: z.string().optional() }),
  ({ actor, id, body }) => uploads.complete(actor, id, body.sha256),
  200,
);
ep(
  registryPerf39Router,
  "post",
  "/uploads/:id/cancel",
  [],
  null,
  ({ actor, id }) => uploads.cancel(actor, id),
  200,
);
/* PERF013 */
ep(registryPerf39Router, "get", "/role-limits", [], null, ({ actor }) => roleLimits.list(actor));
ep(
  registryPerf39Router,
  "post",
  "/role-limits",
  [],
  z.object({ role: z.string(), multiplierPct: z.number().int() }),
  ({ actor, body }) => roleLimits.setRole(actor, body),
  200,
);
ep(
  registryPerf39Router,
  "post",
  "/role-limits/remove",
  [],
  z.object({ role: z.string() }),
  ({ actor, body }) => roleLimits.removeRole(actor, body.role),
  200,
);
/* PERF019 */
ep(registryPerf39Router, "get", "/database-capacity", [], null, ({ actor }) => dbCap.report(actor));
ep(registryPerf39Router, "post", "/database-capacity/snapshot", [], null, ({ actor }) =>
  dbCap.snapshot(actor),
);
/* PERF020 */
ep(registryPerf39Router, "get", "/storage-capacity", [], null, ({ actor }) =>
  storageCap.report(actor),
);
ep(registryPerf39Router, "post", "/storage-capacity/snapshot", [], null, ({ actor }) =>
  storageCap.snapshot(actor),
);
/* PERF021 */
ep(registryPerf39Router, "get", "/latency", [], null, ({ actor, q }) =>
  latency.current(actor, Number(q("minutes") ?? 15)),
);
ep(registryPerf39Router, "get", "/latency/rules", [], null, ({ actor }) =>
  latency.latencyRules(actor),
);
ep(registryPerf39Router, "post", "/latency/rules", [], rule, ({ actor, body }) =>
  latency.saveLatencyRule(actor, body),
);
ep(
  registryPerf39Router,
  "post",
  "/latency/rules/:id/remove",
  [],
  null,
  ({ actor, id }) => latency.removeLatencyRule(actor, id),
  200,
);
ep(registryPerf39Router, "get", "/latency/alerts", [], null, ({ actor }) =>
  latency.latencyAlerts(actor),
);
/* PERF022 */
ep(registryPerf39Router, "get", "/error-rate", [], null, ({ actor, q }) =>
  errorRate.rates(actor, Number(q("minutes") ?? 15)),
);
ep(registryPerf39Router, "get", "/error-rate/rules", [], null, ({ actor }) =>
  errorRate.errorRules(actor),
);
ep(registryPerf39Router, "post", "/error-rate/rules", [], rule, ({ actor, body }) =>
  errorRate.saveErrorRule(actor, body),
);
ep(
  registryPerf39Router,
  "post",
  "/error-rate/rules/:id/remove",
  [],
  null,
  ({ actor, id }) => errorRate.removeErrorRule(actor, id),
  200,
);
ep(registryPerf39Router, "get", "/error-rate/alerts", [], null, ({ actor }) =>
  errorRate.errorAlerts(actor),
);
/* PERF023 */
ep(registryPerf39Router, "get", "/availability", [], null, ({ actor, q }) =>
  availability.uptime(actor, Number(q("hours") ?? 24)),
);
ep(
  registryPerf39Router,
  "post",
  "/availability/targets",
  [],
  z.object({ urls: z.array(z.string()) }),
  ({ actor, body }) => availability.setTargets(actor, body.urls),
  200,
);
ep(
  registryPerf39Router,
  "post",
  "/availability/probe",
  [],
  null,
  ({ actor }) =>
    ["SUPER_ADMIN", "ICT_ADMIN"].includes(actor.role)
      ? availability.probeAll()
      : Promise.reject(Object.assign(new Error("Not allowed."), { status: 403 })),
  200,
);
/* PERF024 */
ep(registryPerf39Router, "get", "/slow-queries", [], null, ({ actor, q }) =>
  slowQuery.report(actor, Number(q("days") ?? 7)),
);
ep(
  registryPerf39Router,
  "post",
  "/slow-queries/threshold",
  [],
  z.object({ ms: z.number().int() }),
  ({ actor, body }) => slowQuery.setThreshold(actor, body.ms),
  200,
);
/* PERF025 */
ep(registryPerf39Router, "get", "/backlog", [], null, ({ actor }) => backlog.current(actor));
ep(registryPerf39Router, "get", "/backlog/rules", [], null, ({ actor }) =>
  backlog.backlogRules(actor),
);
ep(registryPerf39Router, "post", "/backlog/rules", [], rule, ({ actor, body }) =>
  backlog.saveBacklogRule(actor, body),
);
ep(
  registryPerf39Router,
  "post",
  "/backlog/rules/:id/remove",
  [],
  null,
  ({ actor, id }) => backlog.removeBacklogRule(actor, id),
  200,
);
ep(registryPerf39Router, "get", "/backlog/alerts", [], null, ({ actor }) =>
  backlog.backlogAlerts(actor),
);
/* PERF026 */
ep(registryPerf39Router, "get", "/resources", [], null, ({ actor }) => resources.current(actor));
ep(registryPerf39Router, "get", "/resources/rules", [], null, ({ actor }) =>
  resources.resourceRules(actor),
);
ep(
  registryPerf39Router,
  "post",
  "/resources/rules",
  [],
  rule.extend({ kind: z.enum(["memory", "disk", "event_loop_lag"]) }),
  ({ actor, body }) => resources.saveResourceRule(actor, body.kind, body),
);
ep(
  registryPerf39Router,
  "post",
  "/resources/rules/:id/remove",
  [],
  null,
  ({ actor, id }) => resources.removeResourceRule(actor, id),
  200,
);
ep(registryPerf39Router, "get", "/resources/alerts", [], null, ({ actor }) =>
  resources.resourceAlerts(actor),
);
/* PERF027 */
ep(registryPerf39Router, "get", "/degradation", [], null, ({ actor }) =>
  Promise.resolve(degrade.status(actor)),
);
ep(
  registryPerf39Router,
  "post",
  "/degradation",
  [],
  z.object({ level: z.string(), reason: z.string().default("") }),
  ({ actor, body }) => degrade.setManual(actor, body.level, body.reason),
  200,
);
/* PERF029 */
ep(registryPerf39Router, "get", "/circuits", [], null, ({ actor }) =>
  Promise.resolve(breakers.status(actor)),
);
ep(registryPerf39Router, "get", "/circuits/history", [], null, ({ actor, q }) =>
  breakers.history(actor, q("name")),
);
ep(
  registryPerf39Router,
  "post",
  "/circuits/configure",
  [],
  z.object({ name: z.string(), threshold: z.number().int(), cooldownSeconds: z.number().int() }),
  ({ actor, body }) => breakers.configure(actor, body.name, body.threshold, body.cooldownSeconds),
  200,
);
ep(
  registryPerf39Router,
  "post",
  "/circuits/reset",
  [],
  z.object({ name: z.string() }),
  ({ actor, body }) => breakers.reset(actor, body.name),
  200,
);
/* PERF033 */
ep(registryPerf39Router, "get", "/cache-invalidation", [], null, ({ actor }) =>
  cacheInval.recent(actor),
);
ep(
  registryPerf39Router,
  "post",
  "/cache-invalidation",
  [],
  z.object({ tag: z.string(), reason: z.string() }),
  ({ actor, body }) => cacheInval.invalidate(actor, body.tag, body.reason),
  200,
);
ep(registryPerf39Router, "get", "/cache-invalidation/tag", [], null, ({ actor, q }) =>
  cacheInval.tagReport(actor, q("tag") ?? ""),
);
ep(
  registryPerf39Router,
  "post",
  "/cache-invalidation/verify",
  [],
  z.object({ tag: z.string(), key: z.string(), freshValue: z.any() }),
  ({ actor, body }) => cacheInval.verifyEntry(actor, body.tag, body.key, body.freshValue),
  200,
);
/* PERF035 */
ep(registryPerf39Router, "post", "/capacity-reports", [], null, ({ actor }) =>
  capacityReport.generate(actor),
);
ep(registryPerf39Router, "get", "/capacity-reports", [], null, ({ actor }) =>
  capacityReport.list(actor),
);
ep(registryPerf39Router, "get", "/capacity-reports/:id", [], null, ({ actor, id }) =>
  capacityReport.get(actor, id),
);
/* PERF037 */
ep(registryPerf39Router, "get", "/slo", [], null, ({ actor }) => slo.status(actor));
ep(
  registryPerf39Router,
  "post",
  "/slo",
  [],
  z.object({
    name: z.string(),
    kind: z.string(),
    route: z.string().optional(),
    target: z.number(),
    windowDays: z.number().int().optional(),
  }),
  ({ actor, body }) => slo.save(actor, body),
);
ep(
  registryPerf39Router,
  "post",
  "/slo/:id/remove",
  [],
  null,
  ({ actor, id }) => slo.remove(actor, id),
  200,
);
/* PERF040 */
ep(registryPerf39Router, "get", "/test-runs", [], null, ({ actor, q }) =>
  perfTests.history(actor, q("name")),
);
ep(
  registryPerf39Router,
  "post",
  "/test-runs",
  [],
  z.object({
    name: z.string(),
    scenario: z.string(),
    durationSec: z.number().int(),
    concurrency: z.number().int(),
    requests: z.number().int(),
    errors: z.number().int(),
    p50: z.number().int(),
    p95: z.number().int(),
    p99: z.number().int(),
    maxErrorPct: z.number().optional(),
    maxP95Ms: z.number().optional(),
  }),
  ({ actor, body }) => {
    const { maxErrorPct, maxP95Ms, ...run } = body;
    return perfTests.recordRun(actor, run, {
      maxErrorPct: maxErrorPct ?? 1,
      maxP95Ms: maxP95Ms ?? 1000,
    });
  },
);
ep(
  registryPerf39Router,
  "post",
  "/test-runs/report",
  [],
  z.object({ name: z.string() }),
  ({ actor, body }) => perfTests.report(actor, body.name),
);
