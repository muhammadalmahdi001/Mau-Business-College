// NETLAB microservice configuration. Every value can be overridden by an environment variable (NET_*); defaults are safe for
// local development and conservative enough for a shared server.
import path from "node:path";

const num = (v, d) => (v === undefined || v === "" || Number.isNaN(Number(v)) ? d : Number(v));

export function loadConfig(env = process.env, overrides = {}) {
  const production = env.NODE_ENV === "production";
  const cfg = {
    production,
    port: num(env.NET_PORT, 4400),
    host: env.NET_HOST || "127.0.0.1",
    dataDir: path.resolve(env.NET_DATA || path.join(process.cwd(), "netlab-data")),
    secret: env.VTL_SECRET || "dev-secret-change-me",
    serviceKey: env.NET_SERVICE_KEY || "",

    // Storage limits per learner.
    userQuotaMb: num(env.NET_USER_QUOTA_MB, 128),
    maxProjects: num(env.NET_MAX_PROJECTS, 40),
    maxSnapshotsPerProject: num(env.NET_MAX_SNAPSHOTS, 30),
    maxCapturesPerProject: num(env.NET_MAX_CAPTURES, 20),
    maxPcapUploadMb: num(env.NET_MAX_PCAP_MB, 8),

    // Simulation budgets: one operation may process at most this many events and keep this many trace lines.
    maxEventsPerOp: num(env.NET_MAX_EVENTS, 20000),
    traceLimit: num(env.NET_TRACE_LIMIT, 6000),
    traceReturned: num(env.NET_TRACE_RETURNED, 600),

    // Rate limits (token buckets per user).
    apiBurst: num(env.NET_API_BURST, 120),
    apiRatePerSec: num(env.NET_API_RATE, 40),
    heavyBurst: num(env.NET_HEAVY_BURST, 6),
    heavyRatePerSec: num(env.NET_HEAVY_RATE, 0.5),

    // Realtime hub.
    hubReplay: num(env.NET_HUB_REPLAY, 300),
    wsMaxBuffered: num(env.NET_WS_MAX_BUFFERED, 1 << 20),
    wsMaxSubsPerSocket: num(env.NET_WS_MAX_SUBS, 20),
    ...overrides,
  };
  if (production && (!env.VTL_SECRET || env.VTL_SECRET === "dev-secret-change-me"))
    throw new Error("Refusing to run NETLAB in production without a strong VTL_SECRET");
  return cfg;
}
