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
    case "QA_OFFICER":
      return "auditor";
    default:
      return null;
  }
}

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
