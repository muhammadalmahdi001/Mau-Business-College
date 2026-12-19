// A63 PERF — every route of /registry-perf39 written out in full so each call is a plain path the register can see.
// get() and send() only mark the HTTP method next to a path; they return it unchanged.
const get = (path: string) => path;
const send = (path: string, _method: "POST") => path;

export type MonitorKey = "latency" | "errors" | "backlog" | "resources";

export type MonitorPaths = {
  current: string;
  rules: string;
  saveRule: string;
  alerts: string;
  removeRule: (id: string) => string;
};

export const MONITORS: Record<MonitorKey, MonitorPaths> = {
  latency: {
    current: get("/registry-perf39/latency"),
    rules: get("/registry-perf39/latency/rules"),
    saveRule: send("/registry-perf39/latency/rules", "POST"),
    alerts: get("/registry-perf39/latency/alerts"),
    removeRule: (id) => send(`/registry-perf39/latency/rules/${id}/remove`, "POST"),
  },
  errors: {
    current: get("/registry-perf39/error-rate"),
    rules: get("/registry-perf39/error-rate/rules"),
    saveRule: send("/registry-perf39/error-rate/rules", "POST"),
    alerts: get("/registry-perf39/error-rate/alerts"),
    removeRule: (id) => send(`/registry-perf39/error-rate/rules/${id}/remove`, "POST"),
  },
  backlog: {
    current: get("/registry-perf39/backlog"),
    rules: get("/registry-perf39/backlog/rules"),
    saveRule: send("/registry-perf39/backlog/rules", "POST"),
    alerts: get("/registry-perf39/backlog/alerts"),
    removeRule: (id) => send(`/registry-perf39/backlog/rules/${id}/remove`, "POST"),
  },
  resources: {
    current: get("/registry-perf39/resources"),
    rules: get("/registry-perf39/resources/rules"),
    saveRule: send("/registry-perf39/resources/rules", "POST"),
    alerts: get("/registry-perf39/resources/alerts"),
    removeRule: (id) => send(`/registry-perf39/resources/rules/${id}/remove`, "POST"),
  },
};

export const P = {
  queryAdvice: get("/registry-perf39/query-advice"),
  pool: get("/registry-perf39/connection-pool"),
  cache: get("/registry-perf39/cache-strategy"),
  setCache: send("/registry-perf39/cache-strategy", "POST"),
  removeCache: send("/registry-perf39/cache-strategy/remove", "POST"),
  assetProbe: send("/registry-perf39/static-assets/probe", "POST"),
  uploadStart: send("/registry-perf39/uploads", "POST"),
  roleLimits: get("/registry-perf39/role-limits"),
  setRoleLimit: send("/registry-perf39/role-limits", "POST"),
  removeRoleLimit: send("/registry-perf39/role-limits/remove", "POST"),
  dbCapacity: get("/registry-perf39/database-capacity"),
  dbSnapshot: send("/registry-perf39/database-capacity/snapshot", "POST"),
  storageCapacity: get("/registry-perf39/storage-capacity"),
  storageSnapshot: send("/registry-perf39/storage-capacity/snapshot", "POST"),
  availability: get("/registry-perf39/availability"),
  setTargets: send("/registry-perf39/availability/targets", "POST"),
  probe: send("/registry-perf39/availability/probe", "POST"),
  slowQueries: get("/registry-perf39/slow-queries"),
  slowThreshold: send("/registry-perf39/slow-queries/threshold", "POST"),
  degradation: get("/registry-perf39/degradation"),
  setDegradation: send("/registry-perf39/degradation", "POST"),
  circuits: get("/registry-perf39/circuits"),
  circuitHistory: get("/registry-perf39/circuits/history"),
  configureCircuit: send("/registry-perf39/circuits/configure", "POST"),
  resetCircuit: send("/registry-perf39/circuits/reset", "POST"),
  invalidations: get("/registry-perf39/cache-invalidation"),
  invalidate: send("/registry-perf39/cache-invalidation", "POST"),
  tagReport: get("/registry-perf39/cache-invalidation/tag"),
  verifyEntry: send("/registry-perf39/cache-invalidation/verify", "POST"),
  makeReport: send("/registry-perf39/capacity-reports", "POST"),
  reports: get("/registry-perf39/capacity-reports"),
  slo: get("/registry-perf39/slo"),
  saveSlo: send("/registry-perf39/slo", "POST"),
  testRuns: get("/registry-perf39/test-runs"),
  recordRun: send("/registry-perf39/test-runs", "POST"),
  runReport: send("/registry-perf39/test-runs/report", "POST"),
  chunk: (id: string) => send(`/registry-perf39/uploads/${id}/chunk`, "POST"),
  upload: (id: string) => get(`/registry-perf39/uploads/${id}`),
  complete: (id: string) => send(`/registry-perf39/uploads/${id}/complete`, "POST"),
  cancel: (id: string) => send(`/registry-perf39/uploads/${id}/cancel`, "POST"),
  report: (id: string) => get(`/registry-perf39/capacity-reports/${id}`),
  removeSlo: (id: string) => send(`/registry-perf39/slo/${id}/remove`, "POST"),
};
