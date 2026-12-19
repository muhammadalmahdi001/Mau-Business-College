// A39 PERF — pure rules for performance, capacity and resilience. `now` is passed in; nothing here touches the database or the network.
import { toCsv } from "./a39-bkp-rules.js";
export { toCsv };

/** PERF003: which `where` fields have no index. `models` come from the schema (dmmf or parsed text). */
export type ModelInfo = {
  name: string;
  fields: string[];
  indexed: string[][];
  ids: string[];
  uniques: string[][];
};
export const isIndexed = (m: ModelInfo, field: string) =>
  m.ids.includes(field) || [...m.indexed, ...m.uniques].some((ix) => ix[0] === field);
export function indexAdvice(m: ModelInfo, queriedFields: string[]): string[] {
  return [...new Set(queriedFields)].filter((f) => m.fields.includes(f) && !isIndexed(m, f));
}
export function parseSchemaModels(text: string): ModelInfo[] {
  const out: ModelInfo[] = [];
  for (const block of text.matchAll(/^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm)) {
    const fields: string[] = [],
      indexed: string[][] = [],
      ids: string[] = [],
      uniques: string[][] = [];
    for (const raw of block[2].split("\n")) {
      const l = raw.trim();
      if (!l || l.startsWith("//")) continue;
      const ix = /^@@index\(\[([^\]]+)\]/.exec(l);
      if (ix) {
        indexed.push(ix[1].split(",").map((s) => s.trim()));
        continue;
      }
      const un = /^@@unique\(\[([^\]]+)\]/.exec(l);
      if (un) {
        uniques.push(un[1].split(",").map((s) => s.trim()));
        continue;
      }
      if (l.startsWith("@@")) continue;
      const m = /^(\w+)\s+\S+/.exec(l);
      if (!m) continue;
      fields.push(m[1]);
      if (/@id\b/.test(l)) ids.push(m[1]);
      if (/@unique\b/.test(l)) uniques.push([m[1]]);
    }
    out.push({ name: block[1], fields, indexed, ids, uniques });
  }
  return out;
}

/** PERF004: connection pool sizing. */
export function poolProblems(p: {
  connectionLimit: number | null;
  poolTimeoutS: number | null;
  instances: number;
  maxConnections: number;
}): string[] {
  const out: string[] = [];
  if (p.connectionLimit === null)
    out.push("connection_limit is not set; Prisma will use cpus*2+1 per instance.");
  else {
    if (p.connectionLimit < 2) out.push("connection_limit below 2 will serialise requests.");
    if (p.connectionLimit * p.instances > p.maxConnections * 0.8)
      out.push(
        `${p.instances} instance(s) × ${p.connectionLimit} connections could use more than 80% of the database's ${p.maxConnections}.`,
      );
  }
  if (p.poolTimeoutS !== null && p.poolTimeoutS < 5)
    out.push("pool_timeout under 5 seconds fails requests during short spikes.");
  return out;
}
export const parsePoolParams = (url: string | undefined) => {
  try {
    const u = new URL(url ?? "");
    const n = (k: string) => {
      const v = u.searchParams.get(k);
      return v && /^\d+$/.test(v) ? Number(v) : null;
    };
    return { connectionLimit: n("connection_limit"), poolTimeoutS: n("pool_timeout") };
  } catch {
    return { connectionLimit: null, poolTimeoutS: null };
  }
};

/** PERF005/033: cache policy and invalidation. */
export const cachePolicyProblem = (p: { tag: string; ttlSeconds: number }): string | null =>
  !/^[a-z0-9][a-z0-9:._-]{1,39}$/i.test(p.tag)
    ? "Tag: 2-40 letters, digits or : . _ -"
    : !Number.isInteger(p.ttlSeconds) || p.ttlSeconds < 0 || p.ttlSeconds > 86_400
      ? "Time to live: 0 (cache off) to 86400 seconds."
      : null;
export const versionedKey = (key: string, version: number) => `${key}@v${version}`;
export const staleVerdict = (cached: unknown, fresh: unknown) => {
  const a = JSON.stringify(cached ?? null),
    b = JSON.stringify(fresh ?? null);
  return a === b ? ("fresh" as const) : ("stale" as const);
};
export const invalidationProblem = (i: { tag: string; reason: string }): string | null =>
  i.tag.trim().length < 2
    ? "Name the cache tag."
    : i.reason.trim().length < 5
      ? "Say why the cache is being cleared."
      : null;

/** PERF006: static-asset response headers. */
export function assetHeaderProblems(url: string, h: Record<string, string | undefined>): string[] {
  const out: string[] = [],
    cc = (h["cache-control"] ?? "").toLowerCase(),
    hashed = /-[A-Za-z0-9_]{8,}\.(js|css|woff2?|png|jpg|svg|webp)$/.test(url.split("?")[0]);
  if (hashed) {
    const m = /max-age=(\d+)/.exec(cc);
    if (!m || Number(m[1]) < 2_592_000)
      out.push("Fingerprinted file should be cached for at least 30 days.");
    if (!cc.includes("immutable")) out.push("Fingerprinted file should be marked immutable.");
  } else if (/\.html?$|\/$/.test(url.split("?")[0]) && !/no-cache|max-age=0|no-store/.test(cc))
    out.push("The HTML shell must revalidate (no-cache) so new releases are picked up.");
  if (/\.(js|css|svg|json)$/.test(url.split("?")[0]) && !h["content-encoding"])
    out.push("Text asset is served without compression.");
  return out;
}

/** PERF008: chunked, resumable uploads. */
export const MAX_CHUNK_BYTES = 4 * 1024 * 1024,
  MAX_UPLOAD_BYTES = 520 * 1024 * 1024;
export const uploadProblem = (u: {
  fileName: string;
  totalBytes: number;
  chunkBytes: number;
}): string | null =>
  u.fileName.trim().length < 1 || u.fileName.length > 200
    ? "Give a file name."
    : !Number.isInteger(u.totalBytes) || u.totalBytes < 1
      ? "The file is empty."
      : u.totalBytes > MAX_UPLOAD_BYTES
        ? `Files may be at most ${Math.round(MAX_UPLOAD_BYTES / 1048576)} MB.`
        : !Number.isInteger(u.chunkBytes) ||
            u.chunkBytes < 64 * 1024 ||
            u.chunkBytes > MAX_CHUNK_BYTES
          ? "Chunks are 64 KB to 4 MB."
          : null;
export const chunkCount = (total: number, chunk: number) => Math.ceil(total / chunk);
export const chunkSizeAt = (total: number, chunk: number, index: number) =>
  index < 0 || index >= chunkCount(total, chunk) ? 0 : Math.min(chunk, total - index * chunk);
export const missingChunks = (total: number, chunk: number, received: number[]) => {
  const have = new Set(received);
  const out: number[] = [];
  for (let i = 0; i < chunkCount(total, chunk); i++) if (!have.has(i)) out.push(i);
  return out;
};

/** PERF013: per-role limits as a multiplier on the class limit. */
export const roleLimitProblem = (r: { role: string; multiplierPct: number }): string | null =>
  r.role.trim().length < 3
    ? "Name the role."
    : !Number.isInteger(r.multiplierPct) || r.multiplierPct < 10 || r.multiplierPct > 1000
      ? "Multiplier is 10% to 1000%."
      : null;
export const effectiveLimit = (
  base: number,
  role: string | undefined,
  byRole: Record<string, number>,
) => Math.max(1, Math.round((base * (role && byRole[role] ? byRole[role] : 100)) / 100));

/** PERF019/020/035: capacity. */
export const usagePct = (used: number, total: number) =>
  total > 0 ? Math.round((used / total) * 1000) / 10 : 0;
export type Snap = { at: Date; usedBytes: number };
/** Days until `capacityBytes` is reached, from a least-squares slope over the snapshots. null when flat or shrinking or too little data. */
export function daysUntilFull(snaps: Snap[], capacityBytes: number): number | null {
  if (snaps.length < 3 || capacityBytes <= 0) return null;
  const s = [...snaps].sort((a, b) => a.at.getTime() - b.at.getTime()),
    t0 = s[0].at.getTime(),
    xs = s.map((p) => (p.at.getTime() - t0) / 86_400_000),
    ys = s.map((p) => p.usedBytes),
    n = xs.length,
    mx = xs.reduce((a, b) => a + b, 0) / n,
    my = ys.reduce((a, b) => a + b, 0) / n;
  const den = xs.reduce((a, x) => a + (x - mx) ** 2, 0);
  if (den === 0) return null;
  const slope = xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0) / den;
  if (slope <= 0) return null;
  const last = ys[ys.length - 1];
  return Math.max(0, Math.round((capacityBytes - last) / slope));
}
export const capacityLevel = (pct: number, days: number | null) =>
  pct >= 95 || (days !== null && days <= 14)
    ? ("critical" as const)
    : pct >= 80 || (days !== null && days <= 60)
      ? ("warning" as const)
      : ("ok" as const);
export const snapshotProblem = (s: {
  kind: string;
  usedBytes: number;
  totalBytes: number;
}): string | null =>
  !["db", "storage"].includes(s.kind)
    ? "Kind is db or storage."
    : s.usedBytes < 0 || s.totalBytes < 0 || s.usedBytes > s.totalBytes * 2
      ? "Check the byte counts."
      : null;

/** PERF021/022/026: alert rules over rolled-up metrics. */
export const ALERT_KINDS = [
  "latency_p95",
  "error_rate",
  "availability",
  "backlog",
  "memory",
  "disk",
  "event_loop_lag",
] as const;
export type AlertRule = {
  name: string;
  kind: string;
  route?: string | null;
  threshold: number;
  windowMinutes: number;
  severity: string;
  cooldownMinutes: number;
  lastFiredAt: Date | null;
  enabled: boolean;
};
export const alertRuleProblem = (r: {
  name: string;
  kind: string;
  threshold: number;
  windowMinutes: number;
  severity: string;
  cooldownMinutes: number;
}): string | null =>
  r.name.trim().length < 3
    ? "Name the alert rule."
    : !(ALERT_KINDS as readonly string[]).includes(r.kind)
      ? `Kind is one of ${ALERT_KINDS.join(", ")}.`
      : !(r.threshold > 0)
        ? "The threshold must be above zero."
        : !Number.isInteger(r.windowMinutes) || r.windowMinutes < 1 || r.windowMinutes > 1440
          ? "Window: 1 to 1440 minutes."
          : !["warning", "critical"].includes(r.severity)
            ? "Severity is warning or critical."
            : r.cooldownMinutes < 5 || r.cooldownMinutes > 10080
              ? "Cooldown: 5 minutes to 7 days."
              : null;
export const shouldFire = (
  breached: boolean,
  r: { lastFiredAt: Date | null; cooldownMinutes: number; enabled: boolean },
  now: Date,
) =>
  breached &&
  r.enabled &&
  (!r.lastFiredAt || now.getTime() - r.lastFiredAt.getTime() >= r.cooldownMinutes * 60_000);
export const errorRatePct = (count: number, errors: number) =>
  count > 0 ? Math.round((errors / count) * 1000) / 10 : 0;
export const minRequestsForRate = 20;
export const rateBreached = (count: number, errors: number, thresholdPct: number) =>
  count >= minRequestsForRate && errorRatePct(count, errors) >= thresholdPct;

/** PERF023: uptime from probes. */
export type Probe = { ok: boolean; at: Date; latencyMs: number };
export const uptimePct = (probes: Probe[]) =>
  probes.length
    ? Math.round((probes.filter((p) => p.ok).length / probes.length) * 10000) / 100
    : null;
export function outages(
  probes: Probe[],
  minFailures = 2,
): { from: Date; to: Date; failures: number }[] {
  const s = [...probes].sort((a, b) => a.at.getTime() - b.at.getTime()),
    out: { from: Date; to: Date; failures: number }[] = [];
  let run: Probe[] = [];
  const flush = () => {
    if (run.length >= minFailures)
      out.push({ from: run[0].at, to: run[run.length - 1].at, failures: run.length });
    run = [];
  };
  for (const p of s) {
    if (!p.ok) run.push(p);
    else flush();
  }
  flush();
  return out;
}
export const probeTargetProblem = (t: string): string | null => {
  try {
    const u = new URL(t);
    return u.protocol === "http:" || u.protocol === "https:"
      ? null
      : "Use an http or https address.";
  } catch {
    return "That is not a valid address.";
  }
};

/** PERF025: queue backlog. */
export const backlogLevel = (queued: number, oldestAgeMinutes: number | null) =>
  queued === 0
    ? ("ok" as const)
    : queued >= 200 || (oldestAgeMinutes ?? 0) >= 120
      ? ("critical" as const)
      : queued >= 50 || (oldestAgeMinutes ?? 0) >= 30
        ? ("warning" as const)
        : ("ok" as const);

/** PERF026: process resource levels. */
export function resourceLevel(r: {
  heapUsedMb: number;
  heapLimitMb: number;
  rssMb: number;
  eventLoopLagMs: number;
  diskUsedPct: number | null;
}) {
  const reasons: string[] = [];
  const heapPct = r.heapLimitMb ? (r.heapUsedMb / r.heapLimitMb) * 100 : 0;
  if (heapPct >= 90) reasons.push(`Memory heap ${Math.round(heapPct)}% full.`);
  else if (heapPct >= 75) reasons.push(`Memory heap ${Math.round(heapPct)}% full (warning).`);
  if (r.eventLoopLagMs >= 500) reasons.push(`Event loop lag ${r.eventLoopLagMs} ms.`);
  else if (r.eventLoopLagMs >= 200)
    reasons.push(`Event loop lag ${r.eventLoopLagMs} ms (warning).`);
  if (r.diskUsedPct !== null && r.diskUsedPct >= 95) reasons.push(`Disk ${r.diskUsedPct}% full.`);
  else if (r.diskUsedPct !== null && r.diskUsedPct >= 85)
    reasons.push(`Disk ${r.diskUsedPct}% full (warning).`);
  const critical = heapPct >= 90 || r.eventLoopLagMs >= 500 || (r.diskUsedPct ?? 0) >= 95;
  return {
    level: critical
      ? ("critical" as const)
      : reasons.length
        ? ("warning" as const)
        : ("ok" as const),
    reasons,
  };
}

/** PERF027: graceful degradation. */
export const DEGRADE_LEVELS = ["normal", "degraded", "essential_only"] as const;
export type DegradeLevel = (typeof DEGRADE_LEVELS)[number];
const OPTIONAL_PREFIXES = [
  "/api/ai",
  "/api/reports",
  "/api/exports",
  "/api/analytics",
  "/api/registry-prv38/inventory",
  "/api/library/recommend",
];
const ESSENTIAL_PREFIXES = [
  "/api/auth",
  "/api/health",
  "/api/ready",
  "/api/quizzes",
  "/api/assessments",
  "/api/submissions",
  "/api/attendance",
  "/api/me",
  "/api/registry-adm39",
  "/api/registry-bkp39",
  "/api/registry-lms38",
  "/api/media/file",
];
export type PathClass = "essential" | "standard" | "optional";
export const pathClass = (path: string): PathClass =>
  ESSENTIAL_PREFIXES.some((p) => path === p || path.startsWith(p + "/"))
    ? "essential"
    : OPTIONAL_PREFIXES.some((p) => path.startsWith(p))
      ? "optional"
      : "standard";
export const degradeDecision = (
  level: DegradeLevel,
  method: string,
  path: string,
): { shed: boolean; retryAfterSeconds: number } => {
  const c = pathClass(path);
  if (level === "normal") return { shed: false, retryAfterSeconds: 0 };
  if (level === "degraded") return { shed: c === "optional", retryAfterSeconds: 60 };
  return { shed: c !== "essential", retryAfterSeconds: 120 };
};
export function autoLevel(m: {
  eventLoopLagMs: number;
  heapPct: number;
  inFlight: number;
  backlog: "ok" | "warning" | "critical";
}): DegradeLevel {
  if (m.eventLoopLagMs >= 800 || m.heapPct >= 95 || m.inFlight >= 400) return "essential_only";
  if (m.eventLoopLagMs >= 300 || m.heapPct >= 85 || m.inFlight >= 200 || m.backlog === "critical")
    return "degraded";
  return "normal";
}

/** PERF029: circuit breaker state machine. */
export type Circuit = {
  state: "closed" | "open" | "half_open";
  failures: number;
  openedAt: number | null;
};
export type CircuitCfg = { threshold: number; cooldownMs: number };
export const newCircuit = (): Circuit => ({ state: "closed", failures: 0, openedAt: null });
export function circuitAllows(
  c: Circuit,
  cfg: CircuitCfg,
  now: number,
): { allow: boolean; circuit: Circuit } {
  if (c.state === "closed") return { allow: true, circuit: c };
  if (c.state === "open") {
    if (c.openedAt !== null && now - c.openedAt >= cfg.cooldownMs)
      return { allow: true, circuit: { ...c, state: "half_open" } };
    return { allow: false, circuit: c };
  }
  return { allow: true, circuit: c };
}
export const circuitSuccess = (_c: Circuit): Circuit => newCircuit();
export function circuitFailure(c: Circuit, cfg: CircuitCfg, now: number): Circuit {
  if (c.state === "half_open") return { state: "open", failures: c.failures + 1, openedAt: now };
  const failures = c.failures + 1;
  return failures >= cfg.threshold
    ? { state: "open", failures, openedAt: now }
    : { ...c, failures };
}
export const circuitCfgProblem = (c: CircuitCfg): string | null =>
  !Number.isInteger(c.threshold) || c.threshold < 2 || c.threshold > 100
    ? "Open after 2 to 100 failures."
    : c.cooldownMs < 5_000 || c.cooldownMs > 3_600_000
      ? "Cooldown 5 seconds to 1 hour."
      : null;

/** PERF037: service-level objectives. */
export const SLO_KINDS = ["availability", "latency_p95", "error_rate"] as const;
export const sloProblem = (s: {
  name: string;
  kind: string;
  target: number;
  windowDays: number;
}): string | null =>
  s.name.trim().length < 3
    ? "Name the objective."
    : !(SLO_KINDS as readonly string[]).includes(s.kind)
      ? `Kind is one of ${SLO_KINDS.join(", ")}.`
      : s.windowDays < 1 || s.windowDays > 90
        ? "Window: 1 to 90 days."
        : s.kind === "availability" && (s.target < 90 || s.target > 99.999)
          ? "Availability target is 90 to 99.999 (percent)."
          : s.kind === "error_rate" && (s.target <= 0 || s.target > 50)
            ? "Error-rate target is above 0 and at most 50 (percent)."
            : s.kind === "latency_p95" && (s.target < 50 || s.target > 60_000)
              ? "Latency target is 50 to 60000 ms."
              : null;
/** `measured` is availability %, p95 ms or error %. Budget is the share of allowed badness still unused. */
export function sloStatus(
  kind: string,
  target: number,
  measured: number | null,
): { met: boolean | null; budgetRemainingPct: number | null } {
  if (measured === null) return { met: null, budgetRemainingPct: null };
  if (kind === "availability") {
    const allowed = 100 - target,
      used = 100 - measured;
    return {
      met: measured >= target,
      budgetRemainingPct: allowed > 0 ? Math.max(0, Math.round((1 - used / allowed) * 100)) : 0,
    };
  }
  return {
    met: measured <= target,
    budgetRemainingPct: Math.max(0, Math.round((1 - measured / target) * 100)),
  };
}

/** PERF040: performance test runs. */
export const testRunProblem = (t: {
  name: string;
  scenario: string;
  durationSec: number;
  concurrency: number;
  requests: number;
  errors: number;
  p50: number;
  p95: number;
  p99: number;
}): string | null =>
  t.name.trim().length < 3
    ? "Name the test."
    : t.scenario.trim().length < 5
      ? "Describe the scenario."
      : t.durationSec < 1 || t.concurrency < 1 || t.requests < 1
        ? "Duration, users and requests must be above zero."
        : t.errors < 0 || t.errors > t.requests
          ? "Errors cannot exceed requests."
          : !(t.p50 <= t.p95 && t.p95 <= t.p99)
            ? "Percentiles must rise: p50 ≤ p95 ≤ p99."
            : null;
export const testVerdict = (
  t: { requests: number; errors: number; p95: number },
  limits: { maxErrorPct: number; maxP95Ms: number },
) => {
  const e = errorRatePct(t.requests, t.errors),
    reasons: string[] = [];
  if (e > limits.maxErrorPct) reasons.push(`Error rate ${e}% is above ${limits.maxErrorPct}%.`);
  if (t.p95 > limits.maxP95Ms) reasons.push(`p95 ${t.p95} ms is above ${limits.maxP95Ms} ms.`);
  return { passed: reasons.length === 0, errorPct: e, reasons };
};
export const compareRuns = (
  a: { p95: number; requests: number; durationSec: number; errors: number },
  b: { p95: number; requests: number; durationSec: number; errors: number },
) => {
  const rps = (x: { requests: number; durationSec: number }) =>
      Math.round((x.requests / x.durationSec) * 10) / 10,
    pct = (n: number, o: number) => (o ? Math.round(((n - o) / o) * 1000) / 10 : 0);
  return {
    p95ChangePct: pct(b.p95, a.p95),
    throughputChangePct: pct(rps(b), rps(a)),
    errorRateChangePts:
      Math.round((errorRatePct(b.requests, b.errors) - errorRatePct(a.requests, a.errors)) * 10) /
      10,
    regression: pct(b.p95, a.p95) > 20 || pct(rps(b), rps(a)) < -20,
  };
};
/** PERF003: fields that are usually filtered on (foreign keys, status, dates) but have no index. */
export const unindexedCandidates = (m: ModelInfo): string[] =>
  m.fields.filter(
    (f) =>
      (/Id$/.test(f) || ["status", "createdAt", "startedAt", "bucket", "key"].includes(f)) &&
      !isIndexed(m, f),
  );
/** Rows from the slowest models first. */
export const worstModels = (rows: { model: string; ms: number }[]) => {
  const by = new Map<string, { n: number; total: number; max: number }>();
  for (const r of rows) {
    const a = by.get(r.model) ?? { n: 0, total: 0, max: 0 };
    a.n++;
    a.total += r.ms;
    a.max = Math.max(a.max, r.ms);
    by.set(r.model, a);
  }
  return [...by.entries()]
    .map(([model, a]) => ({
      model,
      slowQueries: a.n,
      avgMs: Math.round(a.total / a.n),
      maxMs: a.max,
    }))
    .sort((x, y) => y.slowQueries - x.slowQueries || y.maxMs - x.maxMs);
};
