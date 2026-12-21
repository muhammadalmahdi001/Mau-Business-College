// A40 PERF — mounted at /api/registry-perf40. Test plans, regression gate, DR validation, queue priority and the infrastructure readiness services. Role checks live in the services.
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import * as load from "../lib/load-testing-service.js";
import * as stress from "../lib/stress-testing-service.js";
import * as endurance from "../lib/endurance-testing-service.js";
import * as examPeak from "../lib/exam-peak-load-testing-service.js";
import * as liveLoad from "../lib/live-class-load-testing-service.js";
import * as gate from "../lib/performance-regression-gate-service.js";
import * as drPerf from "../lib/dr-performance-validation-service.js";
import * as queuePriority from "../lib/queue-prioritization-service.js";
import * as scaling from "../lib/horizontal-application-scaling-service.js";
import * as balancing from "../lib/load-balancing-service.js";
import * as cdn from "../lib/cdn-integration-service.js";
import * as scaleValidation from "../lib/horizontal-scaling-validation-service.js";
import * as sessions from "../lib/multi-instance-session-service.js";
import * as autoscale from "../lib/autoscaling-integration-service.js";
import * as replication from "../lib/database-replication-service.js";
export const registryPerf40Router = Router();
const run = z.object({
  requests: z.number().int(),
  errors: z.number().int(),
  p50: z.number().int(),
  p95: z.number().int(),
  p99: z.number().int(),
  durationSec: z.number().int().optional(),
  concurrency: z.number().int().optional(),
});
const k6 = z.object({
  metrics: z.record(z.object({ values: z.record(z.number()).optional() })).optional(),
});
/* PERF014 */
ep(registryPerf40Router, "get", "/load/plan", [], null, ({ actor }) => load.plan(actor));
ep(registryPerf40Router, "get", "/load/script", [], null, ({ actor, q }) =>
  load.script(actor, q("baseUrl")),
);
ep(registryPerf40Router, "post", "/load/result", [], run, ({ actor, body }) =>
  load.recordResult(actor, body),
);
ep(registryPerf40Router, "post", "/load/k6-summary", [], k6, ({ actor, body }) =>
  load.recordSummary(actor, body),
);
/* PERF015 */
ep(registryPerf40Router, "get", "/stress/plan", [], null, ({ actor }) => stress.plan(actor));
ep(registryPerf40Router, "get", "/stress/script", [], null, ({ actor, q }) =>
  stress.script(actor, q("baseUrl")),
);
ep(
  registryPerf40Router,
  "post",
  "/stress/analyse",
  [],
  z.object({
    steps: z.array(z.object({ users: z.number().int(), p95: z.number(), errorPct: z.number() })),
  }),
  ({ actor, body }) => stress.analyse(actor, body.steps),
  200,
);
ep(registryPerf40Router, "post", "/stress/result", [], run, ({ actor, body }) =>
  stress.recordResult(actor, body),
);
/* PERF016 */
ep(registryPerf40Router, "get", "/endurance/plan", [], null, ({ actor }) => endurance.plan(actor));
ep(registryPerf40Router, "get", "/endurance/script", [], null, ({ actor, q }) =>
  endurance.script(actor, q("baseUrl")),
);
ep(
  registryPerf40Router,
  "post",
  "/endurance/memory",
  [],
  z.object({ samples: z.array(z.object({ minute: z.number(), rssMb: z.number() })) }),
  ({ actor, body }) => endurance.analyseMemory(actor, body.samples),
  200,
);
ep(registryPerf40Router, "post", "/endurance/result", [], run, ({ actor, body }) =>
  endurance.recordResult(actor, body),
);
/* PERF017 */
ep(registryPerf40Router, "get", "/exam-peak/plan", [], null, ({ actor, q }) =>
  examPeak.plan(actor, Number(q("candidates") ?? 500)),
);
ep(registryPerf40Router, "get", "/exam-peak/requirements", [], null, ({ actor, q }) =>
  examPeak.requirements(actor, Number(q("candidates") ?? 500), Number(q("saveEverySec") ?? 30)),
);
ep(registryPerf40Router, "get", "/exam-peak/script", [], null, ({ actor, q }) =>
  examPeak.script(actor, Number(q("candidates") ?? 500), q("baseUrl")),
);
ep(
  registryPerf40Router,
  "post",
  "/exam-peak/result",
  [],
  run.extend({ candidates: z.number().int() }),
  ({ actor, body }) => examPeak.recordResult(actor, body.candidates, body),
);
/* PERF018 */
ep(registryPerf40Router, "get", "/live-class/plan", [], null, ({ actor, q }) =>
  liveLoad.plan(actor, Number(q("attendees") ?? 300)),
);
ep(registryPerf40Router, "get", "/live-class/requirements", [], null, ({ actor, q }) =>
  liveLoad.requirements(actor, Number(q("attendees") ?? 300), Number(q("pollSec") ?? 15)),
);
ep(registryPerf40Router, "get", "/live-class/script", [], null, ({ actor, q }) =>
  liveLoad.script(actor, Number(q("attendees") ?? 300), q("baseUrl")),
);
ep(
  registryPerf40Router,
  "post",
  "/live-class/result",
  [],
  run.extend({ attendees: z.number().int() }),
  ({ actor, body }) => liveLoad.recordResult(actor, body.attendees, body),
);
/* PERF036 */
ep(
  registryPerf40Router,
  "post",
  "/gate",
  [],
  z.object({ runId: z.string() }),
  ({ actor, body }) => gate.gate(actor, body.runId),
  200,
);
ep(registryPerf40Router, "get", "/gate/release-ready", [], null, ({ actor }) =>
  gate.releaseReady(actor),
);
ep(registryPerf40Router, "get", "/gate/history", [], null, ({ actor, q }) =>
  gate.history(actor, q("name")),
);
/* PERF039 */
ep(
  registryPerf40Router,
  "post",
  "/dr-validation",
  [],
  z.object({ exerciseId: z.string() }),
  ({ actor, body }) => drPerf.validate(actor, body.exerciseId),
);
ep(registryPerf40Router, "get", "/dr-validation", [], null, ({ actor, q }) =>
  drPerf.trend(actor, q("service")),
);
/* PERF010 */
ep(registryPerf40Router, "get", "/queue-priority", [], null, ({ actor }) =>
  queuePriority.overview(actor),
);
ep(
  registryPerf40Router,
  "post",
  "/queue-priority",
  [],
  z.object({ jobId: z.string(), priority: z.number().int() }),
  ({ actor, body }) => queuePriority.reprioritise(actor, body.jobId, body.priority),
  200,
);
/* PERF001 */
ep(
  registryPerf40Router,
  "post",
  "/scaling/check",
  [],
  null,
  ({ actor }) => scaling.check(actor),
  200,
);
ep(registryPerf40Router, "get", "/scaling/runs", [], null, ({ actor }) => scaling.runs(actor));
/* PERF002 */
ep(
  registryPerf40Router,
  "post",
  "/balancer/generate",
  [],
  z.object({
    servers: z.array(z.string()),
    method: z.enum(["round_robin", "least_conn", "ip_hash"]).optional(),
    keepalive: z.number().int().optional(),
    healthPath: z.string().optional(),
    maxFails: z.number().int().optional(),
    serverName: z.string().optional(),
  }),
  ({ actor, body }) => balancing.generate(actor, body),
  200,
);
ep(
  registryPerf40Router,
  "post",
  "/balancer/verify",
  [],
  z.object({ counts: z.record(z.number()) }),
  ({ actor, body }) => balancing.verifyDistribution(actor, body.counts),
  200,
);
ep(registryPerf40Router, "get", "/balancer/runs", [], null, ({ actor }) => balancing.runs(actor));
/* PERF007 */
ep(registryPerf40Router, "get", "/cdn/plan", [], null, () => Promise.resolve(cdn.plan()));
ep(registryPerf40Router, "post", "/cdn/check", [], null, ({ actor }) => cdn.check(actor), 200);
ep(
  registryPerf40Router,
  "post",
  "/cdn/check-response",
  [],
  z.object({ url: z.string(), headers: z.record(z.string()) }),
  ({ actor, body }) => cdn.checkResponse(actor, body.url, body.headers),
  200,
);
/* PERF031 */
ep(
  registryPerf40Router,
  "post",
  "/scaling-validation",
  [],
  z.object({
    points: z.array(z.object({ instances: z.number().int(), rps: z.number(), p95: z.number() })),
  }),
  ({ actor, body }) => scaleValidation.validate(actor, body.points),
  200,
);
/* PERF032 */
ep(
  registryPerf40Router,
  "post",
  "/session-audit",
  [],
  null,
  ({ actor }) => sessions.audit(actor),
  200,
);
ep(registryPerf40Router, "get", "/session-audit", [], null, ({ actor }) => sessions.runs(actor));
/* PERF034 */
ep(
  registryPerf40Router,
  "post",
  "/autoscaling",
  [],
  z.object({
    min: z.number().int(),
    max: z.number().int(),
    targetCpuPct: z.number(),
    scaleUpCooldownSec: z.number().int().optional(),
    scaleDownCooldownSec: z.number().int().optional(),
  }),
  ({ actor, body }) => autoscale.generate(actor, body),
  200,
);
/* PERF038 */
ep(
  registryPerf40Router,
  "post",
  "/replication/check",
  [],
  z.object({ lagSeconds: z.number().nullable().optional() }),
  ({ actor, body }) => replication.check(actor, body),
  200,
);
