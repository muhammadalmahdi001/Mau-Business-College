// A37 SEC — pure rules: HTTPS/HSTS, CSRF origin check, cookie flags, CSP, rate limiting, API abuse, session timeouts, monitoring alerts, DoS limits, field encryption,
// key versions, service accounts, audit retention, data minimisation, retention/legal hold, access-review campaigns, test-data masking, acceptance checks.
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from "node:crypto";
const DAY = 86_400_000,
  MIN = 60_000;
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/* ---- SEC001 HTTPS ---- */
export type HttpsInput = {
  enabled: boolean;
  proto: string | undefined;
  host: string | undefined;
  method: string;
  path: string;
};
export const HTTPS_EXEMPT = ["/api/health", "/healthz", "/api/ping"];
export function httpsDecision(
  i: HttpsInput,
):
  | { action: "pass" }
  | { action: "redirect"; status: number; location: string }
  | { action: "refuse" } {
  if (
    !i.enabled ||
    (i.proto ?? "").split(",")[0].trim().toLowerCase() === "https" ||
    HTTPS_EXEMPT.includes(i.path)
  )
    return { action: "pass" };
  if (!i.host || !/^[a-z0-9.-]+(:\d+)?$/i.test(i.host)) return { action: "refuse" }; // never redirect to an attacker-chosen Host
  return {
    action: "redirect",
    status: ["GET", "HEAD"].includes(i.method.toUpperCase()) ? 308 : 426,
    location: `https://${i.host}${i.path}`,
  };
}
export const hstsHeader = (maxAgeDays: number, subdomains: boolean, preload: boolean) =>
  `max-age=${Math.round(maxAgeDays * 86400)}${subdomains ? "; includeSubDomains" : ""}${preload ? "; preload" : ""}`;
export const hstsProblem = (maxAgeDays: number, subdomains: boolean, preload: boolean) =>
  !(maxAgeDays >= 1 && maxAgeDays <= 730)
    ? "HSTS max-age must be 1 to 730 days."
    : preload && (!subdomains || maxAgeDays < 365)
      ? "HSTS preload needs includeSubDomains and at least 365 days."
      : null;

/* ---- SEC006 CSRF ---- */
export type CsrfInput = {
  method: string;
  origin?: string;
  referer?: string;
  secFetchSite?: string;
  hasBearer: boolean;
  hasCookie: boolean;
  allowedOrigins: string[];
  host?: string;
};
export const SAFE_METHODS = ["GET", "HEAD", "OPTIONS"];
const originOf = (u: string) => {
  try {
    return new URL(u).origin;
  } catch {
    return null;
  }
};
export function csrfDecision(i: CsrfInput): { allow: true } | { allow: false; reason: string } {
  if (SAFE_METHODS.includes(i.method.toUpperCase())) return { allow: true };
  if (i.secFetchSite === "cross-site" && !i.hasBearer)
    return { allow: false, reason: "Cross-site request without a bearer token." };
  const o = i.origin
    ? i.origin === "null"
      ? null
      : originOf(i.origin)
    : i.referer
      ? originOf(i.referer)
      : undefined;
  if (o === null) return { allow: false, reason: "Opaque or malformed origin." };
  if (o === undefined)
    return i.hasCookie && !i.hasBearer
      ? { allow: false, reason: "Cookie-authenticated change with no Origin or Referer." }
      : { allow: true }; // API clients send neither; bearer tokens are not ambient
  const ok =
    i.allowedOrigins.map((a) => originOf(a) ?? a).includes(o) ||
    (!!i.host && (o === `https://${i.host}` || o === `http://${i.host}`));
  return ok || (i.hasBearer && !i.hasCookie)
    ? { allow: true }
    : { allow: false, reason: `Origin ${o} is not allowed to change data.` };
}

/* ---- SEC008 cookies ---- */
export type CookieOpts = {
  httpOnly: boolean;
  secure: boolean;
  sameSite: "strict" | "lax" | "none";
  path: string;
  maxAge?: number;
};
export function secureCookieOpts(
  name: string,
  given: Partial<CookieOpts>,
  production: boolean,
): CookieOpts {
  const hostPrefix = name.startsWith("__Host-");
  return {
    httpOnly: given.httpOnly ?? true,
    secure: hostPrefix || production ? true : (given.secure ?? false),
    sameSite:
      given.sameSite === "none" && !(hostPrefix || production)
        ? "lax"
        : (given.sameSite ?? "strict"),
    path: hostPrefix ? "/" : (given.path ?? "/"),
    ...(given.maxAge !== undefined ? { maxAge: Math.min(given.maxAge, 30 * 86400_000) } : {}),
  };
}
export function cookieProblems(setCookie: string, production: boolean): string[] {
  const p: string[] = [],
    l = setCookie.toLowerCase(),
    name = setCookie.split("=")[0].trim();
  if (!/;\s*httponly/.test(l)) p.push("missing HttpOnly");
  if (production && !/;\s*secure/.test(l)) p.push("missing Secure");
  if (!/;\s*samesite=(strict|lax|none)/.test(l)) p.push("missing SameSite");
  if (/samesite=none/.test(l) && !/;\s*secure/.test(l)) p.push("SameSite=None needs Secure");
  if (name.startsWith("__Host-") && (/;\s*domain=/.test(l) || !/;\s*path=\/(;|$)/.test(l)))
    p.push("__Host- cookies must have Path=/ and no Domain");
  return p;
}

/* ---- SEC009 CSP ---- */
export type CspConfig = {
  reportOnly: boolean;
  reportUri: string;
  extraConnect: string[];
  extraImg: string[];
};
export function buildCsp(c: CspConfig): string {
  const d: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": ["'self'"],
    "style-src": ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
    "font-src": ["'self'", "https://fonts.gstatic.com", "data:"],
    "img-src": ["'self'", "data:", "blob:", ...c.extraImg],
    "connect-src": ["'self'", ...c.extraConnect],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'self'"],
  };
  return [
    ...Object.entries(d).map(([k, v]) => `${k} ${v.join(" ")}`),
    `report-uri ${c.reportUri}`,
  ].join("; ");
}
export const cspProblem = (policy: string) =>
  /script-src[^;]*'unsafe-(inline|eval)'/.test(policy)
    ? "script-src must not allow 'unsafe-inline' or 'unsafe-eval'."
    : /default-src[^;]*\*/.test(policy)
      ? "default-src must not be a wildcard."
      : !/object-src 'none'/.test(policy)
        ? "object-src should be 'none'."
        : !/frame-ancestors/.test(policy)
          ? "Add frame-ancestors to stop click-jacking."
          : null;
export type CspViolation = { directive: string; blocked: string; document: string };
export function parseCspReport(body: unknown): CspViolation | null {
  const r = (body as { "csp-report"?: Record<string, unknown> } | null)?.["csp-report"];
  if (!r || typeof r !== "object") return null;
  const s = (v: unknown) => (typeof v === "string" ? v.slice(0, 300) : "");
  const directive = s(r["effective-directive"]) || s(r["violated-directive"]).split(" ")[0];
  if (!directive) return null;
  return { directive, blocked: s(r["blocked-uri"]) || "inline", document: s(r["document-uri"]) };
}
export function topViolations(rows: CspViolation[], n = 10) {
  const m = new Map<string, number>();
  for (const r of rows) {
    const k = `${r.directive}|${r.blocked.replace(/\?.*$/, "")}`;
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return [...m]
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([k, count]) => {
      const [directive, blocked] = k.split("|");
      return { directive, blocked, count };
    });
}

/* ---- SEC015 rate limiting / SEC017 API abuse ---- */
export type RateClass = "auth" | "write" | "read" | "export" | "public";
export const DEFAULT_LIMITS: Record<RateClass, { limit: number; windowMs: number }> = {
  auth: { limit: 30, windowMs: 10 * MIN },
  write: { limit: 120, windowMs: MIN },
  read: { limit: 600, windowMs: MIN },
  export: { limit: 10, windowMs: 10 * MIN },
  public: { limit: 120, windowMs: MIN },
};
export function rateClass(method: string, path: string): RateClass {
  if (
    /^\/api\/auth\/(login|forgot-password|reset-password)/.test(path) ||
    /\/(mfa|sso|invitations\/accept)/.test(path)
  )
    return "auth";
  if (/export|download|\.csv|\/report/i.test(path)) return "export";
  return ["GET", "HEAD"].includes(method.toUpperCase()) ? "read" : "write";
}
export const limitsProblem = (
  l: Partial<Record<RateClass, { limit: number; windowMs: number }>>,
) => {
  for (const [k, v] of Object.entries(l)) {
    if (!v || !Number.isInteger(v.limit) || v.limit < 1 || v.limit > 100_000)
      return `${k}: limit must be 1 to 100,000.`;
    if (!Number.isInteger(v.windowMs) || v.windowMs < 1000 || v.windowMs > 3_600_000)
      return `${k}: window must be 1 second to 1 hour.`;
  }
  return null;
};
/** Sliding-window counter: timestamps kept for the window; returns whether allowed, remaining and retry-after. */
export function slide(
  hits: number[],
  now: number,
  limit: number,
  windowMs: number,
): { allowed: boolean; hits: number[]; remaining: number; retryAfterSec: number } {
  const live = hits.filter((t) => now - t < windowMs);
  if (live.length >= limit)
    return {
      allowed: false,
      hits: live,
      remaining: 0,
      retryAfterSec: Math.max(1, Math.ceil((live[0] + windowMs - now) / 1000)),
    };
  live.push(now);
  return { allowed: true, hits: live, remaining: limit - live.length, retryAfterSec: 0 };
}
export const rateKey = (userId: string | undefined, ip: string | undefined, cls: RateClass) =>
  `${cls}|${userId ? `u:${userId}` : `ip:${ip ?? "?"}`}`;
export const BLOCK_AFTER = 5;
export const BLOCK_WINDOW_MS = 5 * MIN;
export const BLOCK_MS = 15 * MIN;
/** Repeated limit hits in a short window → temporary block of the key. */
export const shouldBlock = (limitHitTimes: number[], now: number) =>
  limitHitTimes.filter((t) => now - t < BLOCK_WINDOW_MS).length >= BLOCK_AFTER;
export type Pattern = { distinctIds: number; requests: number; errors4xx: number; minutes: number };
export function abusePattern(p: Pattern): string | null {
  const per = Math.max(1, p.minutes);
  if (p.distinctIds / per > 150 && p.requests > 300) return "enumeration"; // walking many different record ids
  if (p.requests > 40 && p.errors4xx / p.requests > 0.7) return "probing"; // mostly failures
  if (p.requests / per > 400) return "flooding";
  return null;
}
export const SKIP_RATE_PATHS = [
  "/api/health",
  "/healthz",
  "/api/ping",
  "/api/registry-sec37/csp-report",
];

/* ---- SEC055 session timeouts ---- */
export type TimeoutCfg = {
  absoluteMinutes: number;
  idleMinutes: number;
  privilegedAbsoluteMinutes: number;
};
export const DEFAULT_TIMEOUT: TimeoutCfg = {
  absoluteMinutes: 720,
  idleMinutes: 0,
  privilegedAbsoluteMinutes: 480,
};
export function timeoutProblem(c: TimeoutCfg): string | null {
  if (!Number.isInteger(c.absoluteMinutes) || c.absoluteMinutes < 15 || c.absoluteMinutes > 1440)
    return "Session length must be 15 minutes to 24 hours.";
  if (
    !Number.isInteger(c.idleMinutes) ||
    c.idleMinutes < 0 ||
    (c.idleMinutes > 0 && c.idleMinutes < 5) ||
    c.idleMinutes > 480
  )
    return "Idle timeout must be 0 (off) or 5 to 480 minutes.";
  if (
    !Number.isInteger(c.privilegedAbsoluteMinutes) ||
    c.privilegedAbsoluteMinutes < 15 ||
    c.privilegedAbsoluteMinutes > c.absoluteMinutes
  )
    return "Privileged sessions must be at least 15 minutes and no longer than ordinary ones.";
  if (c.idleMinutes > 0 && c.idleMinutes > c.absoluteMinutes)
    return "The idle timeout cannot exceed the session length.";
  return null;
}
export const ttlMinutesFor = (c: TimeoutCfg, privileged: boolean) =>
  privileged ? Math.min(c.privilegedAbsoluteMinutes, c.absoluteMinutes) : c.absoluteMinutes;
export const idleExpired = (lastSeenAt: Date, now: Date, idleMinutes: number) =>
  idleMinutes > 0 && now.getTime() - lastSeenAt.getTime() > idleMinutes * MIN;

/* ---- SEC057 monitoring alerts ---- */
export type SecSignals = {
  failedByIp: Record<string, number>;
  failedByEmail: Record<string, number>;
  lockouts: number;
  mfaFailures: number;
  privilegedLoginsOffHours: string[];
  newDevicePrivileged: string[];
  abuseBlocks: number;
  cspViolations: number;
  auditChainBroken: boolean;
};
export type Alert = {
  kind: string;
  severity: "low" | "medium" | "high" | "critical";
  key: string;
  detail: string;
};
export function alertsFrom(s: SecSignals, windowKey: string): Alert[] {
  const a: Alert[] = [];
  for (const [ip, n] of Object.entries(s.failedByIp))
    if (n >= 20)
      a.push({
        kind: "credential_stuffing",
        severity: n >= 100 ? "high" : "medium",
        key: `ip:${ip}:${windowKey}`,
        detail: `${n} failed sign-ins from ${ip}`,
      });
  for (const [e, n] of Object.entries(s.failedByEmail))
    if (n >= 10)
      a.push({
        kind: "account_attack",
        severity: "medium",
        key: `email:${e}:${windowKey}`,
        detail: `${n} failed sign-ins for one account`,
      });
  if (s.lockouts >= 10)
    a.push({
      kind: "mass_lockout",
      severity: "high",
      key: `lockouts:${windowKey}`,
      detail: `${s.lockouts} lockouts in the window`,
    });
  if (s.mfaFailures >= 15)
    a.push({
      kind: "mfa_guessing",
      severity: "high",
      key: `mfa:${windowKey}`,
      detail: `${s.mfaFailures} wrong two-step codes`,
    });
  for (const u of s.privilegedLoginsOffHours)
    a.push({
      kind: "off_hours_privileged",
      severity: "medium",
      key: `offhours:${u}:${windowKey}`,
      detail: `Privileged sign-in outside working hours (${u})`,
    });
  for (const u of s.newDevicePrivileged)
    a.push({
      kind: "new_device_privileged",
      severity: "medium",
      key: `newdev:${u}:${windowKey}`,
      detail: `Privileged sign-in from a new device (${u})`,
    });
  if (s.abuseBlocks >= 5)
    a.push({
      kind: "api_abuse_wave",
      severity: "medium",
      key: `abuse:${windowKey}`,
      detail: `${s.abuseBlocks} clients blocked for abuse`,
    });
  if (s.cspViolations >= 200)
    a.push({
      kind: "csp_spike",
      severity: "low",
      key: `csp:${windowKey}`,
      detail: `${s.cspViolations} CSP violations (possible injection or a broken page)`,
    });
  if (s.auditChainBroken)
    a.push({
      kind: "audit_chain_broken",
      severity: "critical",
      key: `audit:${windowKey}`,
      detail: "The audit-log seal chain does not verify",
    });
  return a;
}
export const isOffHours = (d: Date, tzOffsetHours = 3) => {
  const h = (d.getUTCHours() + tzOffsetHours + 24) % 24,
    day = new Date(d.getTime() + tzOffsetHours * 3_600_000).getUTCDay();
  return h < 6 || h >= 21 || day === 0 || day === 6;
};
export const windowKey = (now: Date, minutes = 15) =>
  String(Math.floor(now.getTime() / (minutes * MIN)));

/* ---- SEC058 DoS resilience ---- */
export type DosCfg = {
  maxInFlight: number;
  headersTimeoutMs: number;
  requestTimeoutMs: number;
  keepAliveTimeoutMs: number;
  authBodyKb: number;
  defaultBodyMb: number;
};
export const DEFAULT_DOS: DosCfg = {
  maxInFlight: 200,
  headersTimeoutMs: 20_000,
  requestTimeoutMs: 60_000,
  keepAliveTimeoutMs: 15_000,
  authBodyKb: 16,
  defaultBodyMb: 2,
};
export const dosProblem = (c: DosCfg) =>
  c.maxInFlight < 10 || c.maxInFlight > 5000
    ? "Concurrent requests must be 10 to 5000."
    : c.headersTimeoutMs < 5000 || c.headersTimeoutMs > 60_000
      ? "Header timeout must be 5 to 60 seconds."
      : c.requestTimeoutMs < 10_000 || c.requestTimeoutMs > 600_000
        ? "Request timeout must be 10 seconds to 10 minutes."
        : c.keepAliveTimeoutMs < 1000 || c.keepAliveTimeoutMs >= c.headersTimeoutMs
          ? "Keep-alive must be at least 1 s and below the header timeout."
          : null;
export const shedLoad = (inFlight: number, cfg: DosCfg, path: string) =>
  inFlight >= cfg.maxInFlight && !SKIP_RATE_PATHS.includes(path);
export const bodyLimitBytes = (path: string, cfg: DosCfg) =>
  /^\/api\/(auth|registry-iam|registry-iam37)\//.test(path)
    ? cfg.authBodyKb * 1024
    : cfg.defaultBodyMb * 1024 * 1024;

/* ---- SEC019 field encryption / SEC020 key versions ---- */
export const keyFor = (secret: string, purpose: string) =>
  createHash("sha256").update(`field-key:${purpose}:${secret}`).digest();
export function sealField(plain: string, secret: string, version: number, purpose: string): string {
  const iv = randomBytes(12),
    c = createCipheriv("aes-256-gcm", keyFor(secret, purpose), iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `v${version}.${iv.toString("base64url")}.${c.getAuthTag().toString("base64url")}.${enc.toString("base64url")}`;
}
export const sealedVersion = (sealed: string): number | null => {
  const m = /^v(\d+)\./.exec(sealed);
  return m ? Number(m[1]) : null;
};
export function openField(sealed: string, secret: string, purpose: string): string | null {
  try {
    const [, iv, tag, enc] = sealed.split(".");
    const d = createDecipheriv(
      "aes-256-gcm",
      keyFor(secret, purpose),
      Buffer.from(iv, "base64url"),
    );
    d.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([d.update(Buffer.from(enc, "base64url")), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}
/** Deterministic keyed hash so a sealed identifier can still be checked for uniqueness / looked up without storing it in clear. */
export const blindIndex = (plain: string, secret: string, purpose: string) =>
  createHmac("sha256", keyFor(secret, `blind:${purpose}`))
    .update(plain.trim().toLowerCase().replace(/\s+/g, ""))
    .digest("hex");
export const maskId = (plain: string) =>
  plain.length <= 4
    ? "*".repeat(plain.length)
    : `${"*".repeat(plain.length - 4)}${plain.slice(-4)}`;
export const SEALABLE: Record<string, string> = {
  nationalId: "National ID number",
  passport: "Passport number",
  kraPin: "KRA PIN",
  bankAccount: "Bank account",
  guardianId: "Guardian ID number",
};
export const fieldProblem = (kind: string, plain: string) =>
  !SEALABLE[kind]
    ? `Unknown field kind. Use: ${Object.keys(SEALABLE).join(", ")}.`
    : plain.trim().length < 4 || plain.length > 40
      ? "The value must be 4 to 40 characters."
      : null;
export type KeyVer = { version: number; envName: string; status: string };
export const keyVersionProblem = (k: { envName: string }, existing: KeyVer[]) =>
  !/^[A-Z][A-Z0-9_]{2,60}$/.test(k.envName)
    ? "Name the environment variable that holds the key, never the key itself."
    : existing.some((e) => e.envName === k.envName)
      ? "That variable already backs a key version."
      : null;
export const activeKey = (vs: KeyVer[]) =>
  [...vs].filter((v) => v.status === "active").sort((a, b) => b.version - a.version)[0] ?? null;
export const reencryptNeeded = (sealed: string, active: number) =>
  (sealedVersion(sealed) ?? 0) < active;

/* ---- SEC022 service accounts ---- */
export const SCOPES = [
  "read:students",
  "read:grades",
  "write:grades",
  "read:courses",
  "write:enrolments",
  "read:attendance",
  "write:attendance",
  "read:library",
  "sync:moodle",
  "sync:vbl",
  "send:notifications",
] as const;
export const MAX_SA_DAYS = 365;
export function serviceAccountProblem(
  a: { name: string; scopes: string[]; expiresAt: Date; ownerId: string },
  now: Date,
): string | null {
  if (!/^svc-[a-z0-9-]{3,40}$/.test(a.name))
    return "Service account names look like svc-moodle-sync.";
  if (!a.scopes.length) return "Give it at least one scope.";
  const bad = a.scopes.find((s) => !(SCOPES as readonly string[]).includes(s));
  if (bad) return `Unknown scope ${bad}.`;
  if (a.scopes.length > 5) return "More than 5 scopes is not least privilege; split the account.";
  if (
    a.scopes.some((s) => s.startsWith("write:")) &&
    a.scopes.some((s) => s.startsWith("read:")) &&
    a.scopes.length > 3
  )
    return "A writer should carry only the scopes it needs.";
  if (a.expiresAt <= now) return "The expiry must be in the future.";
  if (a.expiresAt.getTime() - now.getTime() > MAX_SA_DAYS * DAY)
    return `A service account can last at most ${MAX_SA_DAYS} days; renew it.`;
  return a.ownerId ? null : "Name an owner who is accountable for it.";
}
export const scopeAllowed = (
  a: { scopes: string[]; status: string; expiresAt: Date },
  scope: string,
  now: Date,
) => a.status === "active" && a.expiresAt > now && a.scopes.includes(scope);
export const newServiceToken = () => `svc_${randomBytes(32).toString("base64url")}`;
export const tokenHash = sha256;
export const saStale = (lastUsedAt: Date | null, createdAt: Date, now: Date, days = 90) =>
  now.getTime() - (lastUsedAt ?? createdAt).getTime() > days * DAY;

/* ---- SEC027 audit-log retention ---- */
export const MIN_AUDIT_DAYS = 365 * 7;
export const auditRetentionProblem = (days: number) =>
  !Number.isInteger(days) || days < MIN_AUDIT_DAYS
    ? `Audit logs must be kept at least ${MIN_AUDIT_DAYS / 365} years.`
    : days > 365 * 20
      ? "Keep audit logs for at most 20 years."
      : null;
export function auditPurgeEligible(
  log: { createdAt: Date; sealed: boolean },
  now: Date,
  retentionDays: number,
  onHold: boolean,
) {
  return !onHold && log.sealed && now.getTime() - log.createdAt.getTime() > retentionDays * DAY;
}

/* ---- SEC038 data minimisation ---- */
export type FieldStat = {
  model: string;
  field: string;
  populated: number;
  total: number;
  optional: boolean;
};
export const unusedFields = (s: FieldStat[]) =>
  s
    .filter((f) => f.optional && f.total >= 20 && f.populated === 0)
    .map((f) => `${f.model}.${f.field}`);
export const rarelyUsed = (s: FieldStat[], pct = 2) =>
  s
    .filter(
      (f) => f.optional && f.total >= 50 && f.populated > 0 && (f.populated / f.total) * 100 < pct,
    )
    .map((f) => ({ field: `${f.model}.${f.field}`, populated: f.populated, total: f.total }));
export const PURPOSES = [
  "identification",
  "contact",
  "academic_record",
  "assessment",
  "finance",
  "compliance",
  "safety",
  "support",
  "analytics",
] as const;
export const inventoryProblem = (e: {
  model: string;
  field: string;
  purpose: string;
  legalBasis: string;
}) =>
  !(PURPOSES as readonly string[]).includes(e.purpose)
    ? `Purpose must be one of ${PURPOSES.join(", ")}.`
    : e.legalBasis.trim().length < 5
      ? "State the legal basis (e.g. contract, legal obligation, consent)."
      : !/^[A-Z][A-Za-z0-9]+$/.test(e.model) || !/^[a-z][A-Za-z0-9]+$/.test(e.field)
        ? "Use the Prisma model and field names."
        : null;
export const SENSITIVE_FIELD_HINTS =
  /(national|passport|kra|bank|salary|dob|birth|health|disab|religion|ethnic|medical|photo)/i;
export const minimisationFlags = (
  inv: { model: string; field: string; purpose: string; required: boolean }[],
  stats: FieldStat[],
) =>
  inv
    .filter(
      (e) =>
        !e.required &&
        SENSITIVE_FIELD_HINTS.test(e.field) &&
        (stats.find((s) => s.model === e.model && s.field === e.field)?.populated ?? 0) > 0,
    )
    .map((e) => `${e.model}.${e.field}`);

/* ---- SEC044 lawful deletion / retention ---- */
export type RetRule = { recordClass: string; retainDays: number; action: string; enabled: boolean };
export const RET_ACTIONS = ["delete", "anonymise", "archive", "review"] as const;
export const AUTO_CLASSES = [
  "failed_logins",
  "abuse_challenges",
  "sso_states",
  "csp_reports",
  "api_abuse_events",
  "mfa_challenges",
  "delivered_logout_notices",
  "security_alerts_closed",
];
export function retentionRuleProblem(r: RetRule): string | null {
  if (!/^[a-z_]{3,50}$/.test(r.recordClass))
    return "Use a record-class name such as failed_logins.";
  if (!(RET_ACTIONS as readonly string[]).includes(r.action))
    return `Action must be one of ${RET_ACTIONS.join(", ")}.`;
  if (!Number.isInteger(r.retainDays) || r.retainDays < 1 || r.retainDays > 365 * 30)
    return "Retention must be 1 day to 30 years.";
  if (r.action !== "review" && !AUTO_CLASSES.includes(r.recordClass))
    return `${r.recordClass} is not safe to process automatically; use the action "review" so a person decides.`;
  if (r.recordClass === "failed_logins" && r.retainDays < 30)
    return "Keep failed sign-in records at least 30 days for incident investigation.";
  return null;
}
export type Hold = { recordClass: string; reference: string; releasedAt: Date | null };
export const heldClasses = (holds: Hold[]) =>
  new Set(holds.filter((h) => !h.releasedAt).map((h) => h.recordClass));
export const dueForAction = (rule: RetRule, held: Set<string>) =>
  rule.enabled && rule.action !== "review" && !held.has(rule.recordClass);
export const cutoff = (rule: RetRule, now: Date) => new Date(now.getTime() - rule.retainDays * DAY);
export const holdProblem = (h: { recordClass: string; reason: string; reference: string }) =>
  h.reason.trim().length < 10
    ? "Say why the hold is needed (case or investigation reference)."
    : !h.recordClass
      ? "Name the record class."
      : h.reference.trim().length < 3
        ? "Give the case reference."
        : null;

/* ---- SEC049 / SEC053 access-review campaigns ---- */
export type CampaignKind = "data_access" | "privileged";
export const DATA_AREAS: Record<string, string[]> = {
  finance: [
    "FINANCE_OFFICER",
    "ACCOUNTANT",
    "PRINCIPAL",
    "DEPUTY_PRINCIPAL",
    "REGISTRAR",
    "ICT_ADMIN",
    "SUPER_ADMIN",
  ],
  student_records: ["REGISTRAR", "ADMISSIONS_OFFICER", "FINANCE_OFFICER", "TRAINER", "SUPER_ADMIN"],
  staff_records: ["HR_OFFICER", "PRINCIPAL", "ICT_ADMIN", "SUPER_ADMIN"],
  results: ["EXAMINATION_OFFICER", "REGISTRAR", "TRAINER", "SUPER_ADMIN"],
  audit_logs: ["AUDITOR", "ICT_ADMIN", "SUPER_ADMIN", "REGULATORY_INSPECTOR"],
};
export const areasFor = (role: string) =>
  Object.entries(DATA_AREAS)
    .filter(([, r]) => r.includes(role))
    .map(([a]) => a);
export type ReviewItem = {
  userId: string;
  subject: string;
  role: string;
  areas: string[];
  flags: string[];
  decision: string | null;
};
export function campaignOpenProblem(
  c: { kind: string; title: string; dueAt: Date; openCampaigns: number },
  now: Date,
) {
  return !["data_access", "privileged"].includes(c.kind)
    ? "Kind must be data_access or privileged."
    : c.title.trim().length < 5
      ? "Give the review a title."
      : c.dueAt <= now
        ? "The due date must be in the future."
        : c.openCampaigns > 0
          ? "A review of this kind is already open; close it first."
          : null;
}
export const itemDecisionProblem = (d: {
  reviewerId: string;
  subjectId: string;
  decision: string;
  note: string;
  subjectRole: string;
  reviewerRole: string;
}) =>
  !["keep", "reduce", "remove"].includes(d.decision)
    ? "Decision must be keep, reduce or remove."
    : d.reviewerId === d.subjectId
      ? "You cannot review your own access."
      : d.decision !== "keep" && d.note.trim().length < 5
        ? "Say what should change and why."
        : !["SUPER_ADMIN", "ICT_ADMIN", "PRINCIPAL", "AUDITOR"].includes(d.reviewerRole)
          ? "Only a super administrator, ICT administrator, principal or auditor can review access."
          : d.subjectRole === "SUPER_ADMIN" &&
              d.reviewerRole !== "SUPER_ADMIN" &&
              d.reviewerRole !== "AUDITOR"
            ? "Only a super administrator or auditor can review a super administrator."
            : null;
export const campaignProgress = (items: { decision: string | null }[]) => ({
  total: items.length,
  decided: items.filter((i) => i.decision).length,
  pct: items.length ? Math.round((items.filter((i) => i.decision).length / items.length) * 100) : 0,
});
export const signOffProblem = (
  p: { total: number; decided: number },
  signerId: string,
  openedById: string,
  signerRole: string,
) =>
  p.total === 0
    ? "There is nothing to sign off."
    : p.decided < p.total
      ? `${p.total - p.decided} account(s) still have no decision.`
      : signerId === openedById
        ? "A second person must sign the review off."
        : !["SUPER_ADMIN", "PRINCIPAL", "AUDITOR"].includes(signerRole)
          ? "Only a super administrator, principal or auditor can sign off."
          : null;
export const privilegedFlags = (u: {
  role: string;
  isActive: boolean;
  mfaEnabled: boolean;
  daysIdle: number;
  delegations: number;
  serviceAccount?: boolean;
}) =>
  [
    !u.mfaEnabled && "no_mfa",
    u.daysIdle > 45 && "idle",
    u.delegations > 0 && "has_delegations",
    u.serviceAccount && "service_account",
  ].filter(Boolean) as string[];

/* ---- SEC051 production data in testing ---- */
export const SAFE_EMAIL_DOMAINS = [
  "example.org",
  "example.com",
  "example.net",
  "test",
  "invalid",
  "localhost",
  "test.local",
];
export const isSafeTestEmail = (e: string) => {
  const d = e.split("@")[1]?.toLowerCase() ?? "";
  return SAFE_EMAIL_DOMAINS.some((s) => d === s || d.endsWith(`.${s}`));
};
export const maskEmail = (e: string, salt: string) =>
  `user-${sha256(salt + e.toLowerCase()).slice(0, 10)}@example.org`;
export const maskName = (n: string, salt: string) =>
  `Test Person ${sha256(salt + n)
    .slice(0, 4)
    .toUpperCase()}`;
export const maskPhone = (p: string) => (p ? `+2547${"0".repeat(8)}`.slice(0, 13) : p);
export const maskedRow = <T extends Record<string, unknown>>(row: T, salt: string): T => {
  const o: Record<string, unknown> = { ...row };
  for (const [k, v] of Object.entries(o)) {
    if (typeof v !== "string") continue;
    if (/email/i.test(k)) o[k] = maskEmail(v, salt);
    else if (/phone|mobile/i.test(k)) o[k] = maskPhone(v);
    else if (/fullname|name$/i.test(k) && !/code|unit|programme/i.test(k)) o[k] = maskName(v, salt);
    else if (/national|passport|kra|bank|idno|idnumber/i.test(k)) o[k] = "REDACTED";
    else if (/passwordhash/i.test(k)) o[k] = "REDACTED";
  }
  return o as T;
};
export const realDataProblem = (env: string, realEmails: number, total: number) =>
  env === "production" || realEmails === 0
    ? null
    : `${realEmails} of ${total} accounts in this ${env} database look like real people. Load masked data only.`;
export const isProdLike = (env: string | undefined) =>
  (env ?? "production").toLowerCase() === "production";

/* ---- SEC060 acceptance testing ---- */
export type Check = { code: string; title: string; ok: boolean; detail: string };
export type AcceptanceInput = {
  httpsEnforced: boolean;
  hstsDays: number;
  csrfOn: boolean;
  cspPolicyProblem: string | null;
  rateLimitOn: boolean;
  sessionTimeoutProblem: string | null;
  adminMfaEnforced: boolean;
  backupFreshDays: number | null;
  openCriticalVulns: number;
  keysOverdue: number;
  auditChainOk: boolean | null;
  defaultSecretsInUse: boolean;
  jwtSecretLength: number;
  passwordMinLength: number;
  piaOutstanding: number;
};
export function acceptanceChecks(i: AcceptanceInput): Check[] {
  return [
    {
      code: "SA-01",
      title: "HTTPS enforced with HSTS",
      ok: i.httpsEnforced && i.hstsDays >= 180,
      detail: i.httpsEnforced ? `HSTS ${i.hstsDays} days` : "HTTPS redirect is off",
    },
    {
      code: "SA-02",
      title: "Cross-site request protection on",
      ok: i.csrfOn,
      detail: i.csrfOn ? "Origin check active" : "Origin check is off",
    },
    {
      code: "SA-03",
      title: "Content Security Policy has no unsafe script sources",
      ok: !i.cspPolicyProblem,
      detail: i.cspPolicyProblem ?? "Policy passes",
    },
    {
      code: "SA-04",
      title: "Rate limiting active",
      ok: i.rateLimitOn,
      detail: i.rateLimitOn ? "Per-class limits applied" : "Rate limiting is off",
    },
    {
      code: "SA-05",
      title: "Session timeouts configured sanely",
      ok: !i.sessionTimeoutProblem,
      detail: i.sessionTimeoutProblem ?? "Within bounds",
    },
    {
      code: "SA-06",
      title: "MFA enforced for privileged roles",
      ok: i.adminMfaEnforced,
      detail: i.adminMfaEnforced ? "Enforced" : "Not enforced",
    },
    {
      code: "SA-07",
      title: "A verified backup exists from the last 3 days",
      ok: i.backupFreshDays !== null && i.backupFreshDays <= 3,
      detail: i.backupFreshDays === null ? "No backup recorded" : `${i.backupFreshDays} day(s) old`,
    },
    {
      code: "SA-08",
      title: "No open critical vulnerabilities",
      ok: i.openCriticalVulns === 0,
      detail: `${i.openCriticalVulns} open`,
    },
    {
      code: "SA-09",
      title: "No encryption keys overdue for rotation",
      ok: i.keysOverdue === 0,
      detail: `${i.keysOverdue} overdue`,
    },
    {
      code: "SA-10",
      title: "Audit-log seal chain verifies",
      ok: i.auditChainOk === true,
      detail: i.auditChainOk === null ? "Not yet sealed" : i.auditChainOk ? "Verified" : "BROKEN",
    },
    {
      code: "SA-11",
      title: "No default or weak secrets",
      ok: !i.defaultSecretsInUse && i.jwtSecretLength >= 32,
      detail: i.defaultSecretsInUse
        ? "A default secret is in use"
        : `JWT secret ${i.jwtSecretLength} characters`,
    },
    {
      code: "SA-12",
      title: "Password policy minimum length at least 10",
      ok: i.passwordMinLength >= 10,
      detail: `${i.passwordMinLength}`,
    },
    {
      code: "SA-13",
      title: "No privacy-impact assessment waiting longer than 30 days",
      ok: i.piaOutstanding === 0,
      detail: `${i.piaOutstanding} waiting`,
    },
  ];
}
export const acceptanceVerdict = (cs: Check[], manualSignedOff: boolean) =>
  cs.every((c) => c.ok) && manualSignedOff
    ? "accepted"
    : cs.some((c) => !c.ok)
      ? "failed"
      : "awaiting_manual_signoff";
export const MANUAL_CHECKS = [
  "Penetration test report reviewed",
  "Disaster-recovery restore test witnessed",
  "Third-party processors reviewed",
  "Staff security briefing completed",
];
