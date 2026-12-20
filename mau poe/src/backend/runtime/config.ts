/**
 * One place that reads the environment. Every setting has a documented default, a type and a range, and a bad value is reported
 * with the variable's name instead of becoming `NaN` somewhere deep in the server. `loadServerConfig` returns every problem at
 * once so an operator fixes the whole file in one pass, and production mode adds the checks that matter for a public site.
 */
import { b2ConfigFromEnv, type B2Config } from "./b2";
import { providersFromEnv, type Providers } from "./providers";
export interface ServerConfig {
  /** Backblaze B2 settings, or null when evidence stays on the server's own disk. */
  providers: Providers;
  b2: B2Config | null;
  cacheMaxBytes: number;
  maxEvidenceBytes: number;
  nodeEnv: "development" | "production" | "test";
  port: number;
  host: string;
  dataDir: string;
  staticDir: string | undefined;
  secret: string;
  /** Exact IPs or IPv4 CIDRs of reverse proxies whose X-Forwarded-For header is believed. Empty means the header is ignored. */
  trustedProxies: string[];
  /** Origins allowed to call the API from a browser (the main portal). `*` is never accepted in production. */
  corsOrigins: string[];
  publicBaseUrl: string | undefined;
  metricsToken: string | undefined;
  maxRequestsPerMinute: number;
  loginAttemptsPerMinute: number;
  maxJsonBytes: number;
  maxChunkBytes: number;
  maxSseStreams: number;
  maxSseStreamsPerActor: number;
  requestTimeoutMs: number;
  headersTimeoutMs: number;
  keepAliveTimeoutMs: number;
  shutdownGraceMs: number;
  loopIntervalMs: number;
  logLevel: "debug" | "info" | "warn" | "error" | "silent";
  allowDevActor: boolean;
  seedDemo: boolean;
  hsts: boolean;
  retention: {
    eventDays: number;
    doneJobDays: number;
    deadJobDays: number;
    integrationCalls: number;
    webhookDeliveryDays: number;
  };
}

export interface ConfigResult {
  config: ServerConfig;
  errors: string[];
  warnings: string[];
}
type Env = Record<string, string | undefined>;

const list = (v: string | undefined): string[] =>
  (v ?? "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);

export function loadServerConfig(env: Env): ConfigResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const int = (name: string, def: number, min: number, max: number): number => {
    const raw = env[name];
    if (raw === undefined || raw === "") return def;
    if (!/^-?\d+$/.test(raw.trim())) {
      errors.push(`${name} must be a whole number (got "${raw}")`);
      return def;
    }
    const n = Number(raw);
    if (n < min || n > max) {
      errors.push(`${name} must be between ${min} and ${max} (got ${n})`);
      return def;
    }
    return n;
  };
  const flag = (name: string, def: boolean): boolean => {
    const raw = env[name];
    if (raw === undefined || raw === "") return def;
    const v = raw.trim().toLowerCase();
    if (["1", "true", "yes", "on"].includes(v)) return true;
    if (["0", "false", "no", "off"].includes(v)) return false;
    errors.push(`${name} must be 1/0, true/false, yes/no or on/off (got "${raw}")`);
    return def;
  };
  const ne = env.NODE_ENV;
  const nodeEnv: ServerConfig["nodeEnv"] =
    ne === "production" || ne === "test" ? ne : "development";
  if (ne && !["production", "development", "test"].includes(ne))
    warnings.push(`NODE_ENV="${ne}" is not recognised; treated as development`);
  const prod = nodeEnv === "production";

  const secret = env.POE_SECRET ?? "";
  if (secret.length < 32)
    errors.push("POE_SECRET must be set to a random value of at least 32 characters");
  else if (prod) {
    if (new Set(secret).size < 10)
      errors.push(
        "POE_SECRET looks too simple; use a random value (for example `openssl rand -base64 48`)",
      );
    if (
      /^(.)\1+$/.test(secret) ||
      /(password|changeme|change-me|secret|example|0123456789|abcdefgh)/i.test(secret)
    )
      errors.push(
        "POE_SECRET contains an obvious word or pattern; use a random value (for example `openssl rand -base64 48`)",
      );
    if (shannonBitsPerChar(secret) < 3.2)
      errors.push(
        "POE_SECRET is not random enough (too many repeated characters); use `openssl rand -base64 48`",
      );
  }

  const NONE = (v: string | undefined) => (v ?? "").trim().toLowerCase() === "none";
  const trustedProxies = NONE(env.POE_TRUSTED_PROXIES) ? [] : list(env.POE_TRUSTED_PROXIES);
  if (prod && !NONE(env.POE_TRUSTED_PROXIES) && !trustedProxies.length)
    errors.push(
      'POE_TRUSTED_PROXIES is required in production: list your reverse proxy addresses (or write "none" if clients connect straight to this server)',
    );
  for (const p of trustedProxies)
    if (!isValidProxyEntry(p))
      errors.push(`POE_TRUSTED_PROXIES entry "${p}" is not an IP address or IPv4 CIDR`);

  const corsOrigins = NONE(env.POE_CORS_ORIGINS) ? [] : list(env.POE_CORS_ORIGINS);
  if (prod && !NONE(env.POE_CORS_ORIGINS) && !corsOrigins.length)
    errors.push(
      'POE_CORS_ORIGINS is required in production: list the exact https origins of the main portal (or write "none" if only this site calls the API)',
    );
  for (const o of corsOrigins) {
    if (o === "*") {
      if (prod)
        errors.push('POE_CORS_ORIGINS must list exact origins in production; "*" is refused');
      continue;
    }
    try {
      const u = new URL(o);
      if (u.pathname !== "/" || u.search || u.hash) throw new Error("path");
      if (prod && u.protocol !== "https:")
        errors.push(`POE_CORS_ORIGINS entry "${o}" must use https in production`);
    } catch {
      errors.push(
        `POE_CORS_ORIGINS entry "${o}" is not an origin such as https://portal.example.ac.ke`,
      );
    }
  }

  const publicBaseUrl = env.POE_PUBLIC_URL?.trim() || undefined;
  if (publicBaseUrl) {
    try {
      const u = new URL(publicBaseUrl);
      if (prod && u.protocol !== "https:")
        errors.push("POE_PUBLIC_URL must use https in production");
    } catch {
      errors.push(`POE_PUBLIC_URL "${publicBaseUrl}" is not a valid URL`);
    }
  } else if (prod)
    errors.push(
      "POE_PUBLIC_URL is required in production (the https address people use); notification links are built from it",
    );

  const metricsToken = env.POE_METRICS_TOKEN?.trim() || undefined;
  if (metricsToken && metricsToken.length < 24)
    errors.push("POE_METRICS_TOKEN must be at least 24 characters");
  if (prod && !metricsToken)
    errors.push(
      "POE_METRICS_TOKEN is required in production (at least 24 characters, for example `openssl rand -hex 24`)",
    );
  if (prod && metricsToken && metricsToken === secret)
    errors.push("POE_METRICS_TOKEN must differ from POE_SECRET");
  if (
    prod &&
    env.POE_DATA_DIR !== undefined &&
    env.POE_DATA_DIR.trim() !== "" &&
    !env.POE_DATA_DIR.trim().startsWith("/")
  )
    warnings.push("POE_DATA_DIR is a relative path; use an absolute path on a persistent volume");

  const allowDevActor = flag("POE_ALLOW_DEV_ACTOR", false);
  const seedDemo = flag("POE_SEED_DEMO", false);
  if (prod && allowDevActor)
    errors.push(
      "POE_ALLOW_DEV_ACTOR=1 is refused in production: it lets any caller choose who they are",
    );
  if (prod && seedDemo)
    errors.push("POE_SEED_DEMO=1 is for trial installs and is refused in production");

  const st = b2ConfigFromEnv(env, prod);
  errors.push(...st.errors);
  warnings.push(...st.warnings);
  const pv = providersFromEnv(env, prod);
  errors.push(...pv.errors);
  warnings.push(...pv.warnings);
  const level = (env.POE_LOG_LEVEL ?? (prod ? "info" : "info")).toLowerCase();
  const logLevel =
    (["debug", "info", "warn", "error", "silent"] as const).find((l) => l === level) ?? "info";
  if (logLevel !== level)
    errors.push(`POE_LOG_LEVEL must be one of debug, info, warn, error, silent (got "${level}")`);

  const config: ServerConfig = {
    providers: pv.providers,
    b2: st.config,
    cacheMaxBytes: int("POE_STORAGE_CACHE_MB", 2048, 64, 10_000_000) * 1024 * 1024,
    maxEvidenceBytes: int("POE_MAX_EVIDENCE_MB", 256, 1, 4096) * 1024 * 1024,
    nodeEnv,
    port: int("PORT", 8080, 1, 65535),
    host: env.POE_HOST?.trim() || "0.0.0.0",
    dataDir: env.POE_DATA_DIR?.trim() || "./data",
    staticDir: env.POE_STATIC_DIR?.trim() || undefined,
    secret,
    trustedProxies,
    corsOrigins,
    publicBaseUrl,
    metricsToken,
    maxRequestsPerMinute: int("POE_RATE_LIMIT_PER_MINUTE", 600, 10, 100_000),
    loginAttemptsPerMinute: int("POE_LOGIN_ATTEMPTS_PER_MINUTE", 10, 1, 1000),
    maxJsonBytes: int("POE_MAX_JSON_BYTES", 1_000_000, 1024, 50_000_000),
    maxChunkBytes: int("POE_MAX_CHUNK_BYTES", 8 * 1024 * 1024, 1024, 256 * 1024 * 1024),
    maxSseStreams: int("POE_MAX_SSE_STREAMS", 500, 1, 100_000),
    maxSseStreamsPerActor: int("POE_MAX_SSE_STREAMS_PER_ACTOR", 4, 1, 100),
    requestTimeoutMs: int("POE_REQUEST_TIMEOUT_MS", 120_000, 1000, 3_600_000),
    headersTimeoutMs: int("POE_HEADERS_TIMEOUT_MS", 15_000, 1000, 300_000),
    keepAliveTimeoutMs: int("POE_KEEPALIVE_TIMEOUT_MS", 65_000, 1000, 600_000),
    shutdownGraceMs: int("POE_SHUTDOWN_GRACE_MS", 15_000, 1000, 300_000),
    loopIntervalMs: int("POE_LOOP_INTERVAL_MS", 1000, 100, 60_000),
    logLevel,
    allowDevActor,
    seedDemo,
    hsts: flag("POE_HSTS", prod),
    retention: {
      eventDays: int("POE_RETAIN_EVENT_DAYS", 30, 1, 3650),
      doneJobDays: int("POE_RETAIN_DONE_JOB_DAYS", 3, 1, 3650),
      deadJobDays: int("POE_RETAIN_DEAD_JOB_DAYS", 60, 1, 3650),
      integrationCalls: int("POE_RETAIN_INTEGRATION_CALLS", 2000, 100, 1_000_000),
      webhookDeliveryDays: int("POE_RETAIN_WEBHOOK_DAYS", 30, 1, 3650),
    },
  };
  if (config.headersTimeoutMs >= config.keepAliveTimeoutMs + 60_000)
    warnings.push(
      "POE_HEADERS_TIMEOUT_MS is much larger than the keep-alive timeout; slow clients can hold sockets open",
    );
  if (config.requestTimeoutMs < config.headersTimeoutMs)
    errors.push("POE_REQUEST_TIMEOUT_MS must not be smaller than POE_HEADERS_TIMEOUT_MS");
  return { config, errors, warnings };
}

/** Entropy of the character distribution, in bits per character: a cheap guard against secrets like "abababab...". */
export function shannonBitsPerChar(s: string): number {
  const f = new Map<string, number>();
  for (const c of s) f.set(c, (f.get(c) ?? 0) + 1);
  let h = 0;
  for (const n of f.values()) {
    const p = n / s.length;
    h -= p * Math.log2(p);
  }
  return h;
}

export function isValidProxyEntry(s: string): boolean {
  const [ip, bits, ...rest] = s.split("/");
  if (rest.length) return false;
  if (isIpv4(ip)) {
    if (bits === undefined) return true;
    return /^\d{1,2}$/.test(bits) && Number(bits) <= 32;
  }
  return bits === undefined && /^[0-9a-f:]+$/i.test(ip) && ip.includes(":");
}
export function isIpv4(s: string): boolean {
  const p = s.split(".");
  return p.length === 4 && p.every((x) => /^\d{1,3}$/.test(x) && Number(x) <= 255);
}
