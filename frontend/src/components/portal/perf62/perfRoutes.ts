// A62 PERF — the routes of the five kinds of load test, written out in full so each call is a plain path.
// get() and send() only mark the HTTP method next to a path; they return it unchanged.
const get = (path: string) => path;
const send = (path: string, _method: "POST") => path;

export type LoadKind = "load" | "stress" | "endurance" | "exam" | "live";

export type KindRoutes = {
  plan: string;
  script: string;
  result: string;
  requirements?: string;
};

export const KINDS: Record<LoadKind, KindRoutes> = {
  load: {
    plan: get("/registry-perf40/load/plan"),
    script: get("/registry-perf40/load/script"),
    result: send("/registry-perf40/load/result", "POST"),
  },
  stress: {
    plan: get("/registry-perf40/stress/plan"),
    script: get("/registry-perf40/stress/script"),
    result: send("/registry-perf40/stress/result", "POST"),
  },
  endurance: {
    plan: get("/registry-perf40/endurance/plan"),
    script: get("/registry-perf40/endurance/script"),
    result: send("/registry-perf40/endurance/result", "POST"),
  },
  exam: {
    plan: get("/registry-perf40/exam-peak/plan"),
    script: get("/registry-perf40/exam-peak/script"),
    result: send("/registry-perf40/exam-peak/result", "POST"),
    requirements: get("/registry-perf40/exam-peak/requirements"),
  },
  live: {
    plan: get("/registry-perf40/live-class/plan"),
    script: get("/registry-perf40/live-class/script"),
    result: send("/registry-perf40/live-class/result", "POST"),
    requirements: get("/registry-perf40/live-class/requirements"),
  },
};

export const PERF = {
  k6Summary: send("/registry-perf40/load/k6-summary", "POST"),
  stressAnalyse: send("/registry-perf40/stress/analyse", "POST"),
  enduranceMemory: send("/registry-perf40/endurance/memory", "POST"),
  gate: send("/registry-perf40/gate", "POST"),
  releaseReady: get("/registry-perf40/gate/release-ready"),
  gateHistory: get("/registry-perf40/gate/history"),
  drValidate: send("/registry-perf40/dr-validation", "POST"),
  drTrend: get("/registry-perf40/dr-validation"),
  queue: get("/registry-perf40/queue-priority"),
  queueSet: send("/registry-perf40/queue-priority", "POST"),
  scalingCheck: send("/registry-perf40/scaling/check", "POST"),
  scalingRuns: get("/registry-perf40/scaling/runs"),
  balancerGenerate: send("/registry-perf40/balancer/generate", "POST"),
  balancerVerify: send("/registry-perf40/balancer/verify", "POST"),
  balancerRuns: get("/registry-perf40/balancer/runs"),
  cdnPlan: get("/registry-perf40/cdn/plan"),
  cdnCheck: send("/registry-perf40/cdn/check", "POST"),
  cdnResponse: send("/registry-perf40/cdn/check-response", "POST"),
  scalingValidate: send("/registry-perf40/scaling-validation", "POST"),
  sessionAudit: send("/registry-perf40/session-audit", "POST"),
  sessionRuns: get("/registry-perf40/session-audit"),
  autoscaling: send("/registry-perf40/autoscaling", "POST"),
  replication: send("/registry-perf40/replication/check", "POST"),
} as const;
