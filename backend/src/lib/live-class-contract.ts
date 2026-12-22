// MAU Live Class integration — pure helpers (no database, no network) so they can be unit-tested.
// Contract with the Live Class service (see "live class/INTEGRATION.md"):
//   POST /auth {externalId,password}   GET /sync   POST /timetable-update   (header X-Portal-Key)
// plus an OpenID Connect provider so people can sign in to the Live Class through the portal.
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export type LiveRole = "student" | "trainer" | "admin" | "auditor";

/** Portal role -> Live Class role. Anything not listed has no Live Class access. */
export function liveRole(portalRole: string): LiveRole | null {
  switch (portalRole) {
    case "STUDENT":
      return "student";
    case "TRAINER":
      return "trainer";
    case "SUPER_ADMIN":
    case "ICT_ADMIN":
      return "admin";
    case "PRINCIPAL":
    case "DEPUTY_PRINCIPAL":
    case "DEPARTMENT_HEAD":
    case "PROGRAMME_COORDINATOR":
    case "QA_OFFICER":
      return "auditor";
    default:
      return null;
  }
}

export const liveClassSsoStartUrl = (base: string): string =>
  `${base.replace(/\/+$/, "")}/api/v1/auth/oidc/start`;

export const liveClassOidcRedirectUris = (base: string, extra: string[] = []): string[] => {
  const root = base.replace(/\/+$/, "");
  return [
    `${root}/api/v1/auth/oidc/callback`,
    `${root}/api/v1/auth/sso/callback`,
    ...extra,
  ];
};

/** Constant-time string comparison that does not leak length through an early return. */
export function safeEqual(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb) && a.length === b.length;
}

/** Cohort ids are `<unit code>-<semester>` restricted to URL-safe characters. */
export function cohortId(unitCode: string, semester: string): string {
  const clean = (s: string) => s.trim().replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  return `${clean(unitCode)}-${clean(semester)}`.slice(0, 64);
}

/** HMAC the Live Class puts on a timetable change: sha256 over `${timestamp}.${body}`. */
export function signChange(key: string, timestamp: string, body: string): string {
  return createHmac("sha256", key).update(`${timestamp}.${body}`).digest("hex");
}

export function verifyChangeSignature(
  key: string,
  timestamp: string | undefined,
  body: string,
  signature: string | undefined,
  nowMs: number = Date.now(),
  skewMs = 5 * 60_000,
): { ok: true } | { ok: false; reason: string } {
  if (!key) return { ok: false, reason: "not_configured" };
  if (!timestamp || !signature) return { ok: false, reason: "missing_signature" };
  const t = Number(timestamp);
  if (!Number.isFinite(t) || Math.abs(nowMs - t) > skewMs) return { ok: false, reason: "stale" };
  return safeEqual(signChange(key, timestamp, body), signature)
    ? { ok: true }
    : { ok: false, reason: "bad_signature" };
}

/** RFC 7636 S256 challenge for a verifier. */
export const pkceChallenge = (verifier: string): string =>
  createHash("sha256").update(verifier).digest("base64url");

type GradePassbackItem = {
  externalId: string;
  attendancePct: number | null;
  quizPct: number | null;
  counted: number;
};

export type GradePassback = {
  eventId: string;
  type: "grades";
  cohortId: string;
  checksum: string;
  sourceChecksum: string;
  items: GradePassbackItem[];
};

type AttendancePassbackItem = {
  attendanceId: string;
  studentId: string;
  classRef: string;
  cohortId: string;
  status: string;
  attendedMin: number;
};

export type AttendancePassback = {
  eventId: string;
  type: "attendance";
  batchId: string;
  checksum: string;
  count: number;
  items: AttendancePassbackItem[];
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const hasKeys = (value: Record<string, unknown>, expected: string[]): boolean =>
  Object.keys(value).length === expected.length && expected.every((key) => Object.hasOwn(value, key));
const cleanText = (value: unknown, max: number): value is string =>
  typeof value === "string" &&
  value.trim().length > 0 &&
  value.length <= max &&
  value.trim() === value &&
  !/[\u0000-\u001f\u007f]/.test(value);
const validDigest = (value: unknown): value is string =>
  typeof value === "string" && /^[a-f0-9]{64}$/i.test(value);
const integerInRange = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
const validPercent = (value: unknown): value is number | null =>
  value === null || (typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100);
const digestJson = (value: unknown): string =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");

export function parseGradePassback(
  value: unknown,
  verifyChecksum = true,
): { ok: true; data: GradePassback } | { ok: false; reason: string } {
  if (!isRecord(value) || value.type !== "grades") return { ok: false, reason: "invalid_type" };
  if (
    !cleanText(value.eventId, 128) ||
    !/^[A-Za-z0-9._:-]+$/.test(value.eventId) ||
    !cleanText(value.cohortId, 64) ||
    !validDigest(value.checksum) ||
    !validDigest(value.sourceChecksum) ||
    !Array.isArray(value.items) ||
    value.items.length < 1 ||
    value.items.length > 1000
  )
    return { ok: false, reason: "invalid_envelope" };

  const seen = new Set<string>();
  const items: GradePassbackItem[] = [];
  for (const item of value.items) {
    if (
      !isRecord(item) ||
      !hasKeys(item, ["externalId", "attendancePct", "quizPct", "counted"]) ||
      !cleanText(item.externalId, 120) ||
      !validPercent(item.attendancePct) ||
      !validPercent(item.quizPct) ||
      !integerInRange(item.counted, 0, 1000)
    )
      return { ok: false, reason: "invalid_grade_item" };
    if (seen.has(item.externalId)) return { ok: false, reason: "duplicate_student" };
    seen.add(item.externalId);
    items.push({
      externalId: item.externalId,
      attendancePct: item.attendancePct,
      quizPct: item.quizPct,
      counted: item.counted,
    });
  }
  if (verifyChecksum && digestJson(value.items) !== value.checksum)
    return { ok: false, reason: "checksum_mismatch" };
  return {
    ok: true,
    data: {
      eventId: value.eventId,
      type: "grades",
      cohortId: value.cohortId,
      checksum: value.checksum,
      sourceChecksum: value.sourceChecksum,
      items,
    },
  };
}

export function parseAttendancePassback(
  value: unknown,
  verifyChecksum = true,
): { ok: true; data: AttendancePassback } | { ok: false; reason: string } {
  if (!isRecord(value) || value.type !== "attendance") return { ok: false, reason: "invalid_type" };
  if (
    !cleanText(value.eventId, 128) ||
    !/^[A-Za-z0-9._:-]+$/.test(value.eventId) ||
    !cleanText(value.batchId, 80) ||
    !validDigest(value.checksum) ||
    !integerInRange(value.count, 1, 1000) ||
    !Array.isArray(value.items) ||
    value.items.length < 1 ||
    value.items.length > 1000 ||
    value.count !== value.items.length
  )
    return { ok: false, reason: "invalid_envelope" };

  const seen = new Set<string>();
  const items: AttendancePassbackItem[] = [];
  for (const item of value.items) {
    if (
      !isRecord(item) ||
      !hasKeys(item, ["attendanceId", "studentId", "classRef", "cohortId", "status", "attendedMin"]) ||
      !cleanText(item.attendanceId, 100) ||
      !cleanText(item.studentId, 120) ||
      !cleanText(item.classRef, 120) ||
      !cleanText(item.cohortId, 64) ||
      !cleanText(item.status, 32) ||
      !/^[a-z][a-z0-9_-]*$/i.test(item.status) ||
      !integerInRange(item.attendedMin, 0, 10080)
    )
      return { ok: false, reason: "invalid_attendance_item" };
    if (seen.has(item.attendanceId)) return { ok: false, reason: "duplicate_attendance" };
    seen.add(item.attendanceId);
    items.push({
      attendanceId: item.attendanceId,
      studentId: item.studentId,
      classRef: item.classRef,
      cohortId: item.cohortId,
      status: item.status,
      attendedMin: item.attendedMin,
    });
  }
  if (verifyChecksum && digestJson(value.items) !== value.checksum)
    return { ok: false, reason: "checksum_mismatch" };
  return {
    ok: true,
    data: {
      eventId: value.eventId,
      type: "attendance",
      batchId: value.batchId,
      checksum: value.checksum,
      count: value.count,
      items,
    },
  };
}

export type AuthorizeParams = {
  response_type?: string;
  client_id?: string;
  redirect_uri?: string;
  scope?: string;
  state?: string;
  nonce?: string;
  code_challenge?: string;
  code_challenge_method?: string;
};

/**
 * Validate an authorization request. Problems about the client or redirect_uri are `fatal`
 * (the user must NOT be redirected to an unverified address); other problems are returned to
 * the client's redirect_uri as an OAuth error.
 */
export function authorizeProblem(
  p: AuthorizeParams,
  client: { id: string; redirectUris: string[] },
): { fatal: boolean; error: string; description: string } | null {
  if (!p.client_id || p.client_id !== client.id)
    return { fatal: true, error: "unauthorized_client", description: "Unknown client." };
  if (!p.redirect_uri || !client.redirectUris.includes(p.redirect_uri))
    return { fatal: true, error: "invalid_request", description: "redirect_uri is not registered." };
  if (p.response_type !== "code")
    return { fatal: false, error: "unsupported_response_type", description: "Only the code flow is supported." };
  if (!(p.scope ?? "").split(/\s+/).includes("openid"))
    return { fatal: false, error: "invalid_scope", description: "The openid scope is required." };
  if (!p.state || p.state.length > 512)
    return { fatal: false, error: "invalid_request", description: "state is required." };
  if (!p.code_challenge || p.code_challenge_method !== "S256" || !/^[A-Za-z0-9_-]{43}$/.test(p.code_challenge))
    return { fatal: false, error: "invalid_request", description: "PKCE with S256 is required." };
  return null;
}

/** Build the redirect back to the client with either a code or an error. */
export function redirectWith(redirectUri: string, params: Record<string, string | undefined>): string {
  const u = new URL(redirectUri);
  for (const [k, v] of Object.entries(params)) if (v !== undefined) u.searchParams.set(k, v);
  return u.toString();
}
