import { createHmac, createPublicKey, createHash, randomBytes, verify as cryptoVerify } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { ctEqual, hashPassword, verifyPassword } from "../core/crypto";
import type { Role } from "../core/types";
import type { PoeApp } from "./app";
import { C } from "./collections";
import type { UserDoc } from "../services/sec/POE-SEC-022";

/**
 * Sign-in through the main portal (OpenID Connect, code + PKCE) and the portal-down fallback.
 *
 *  - "Sign in with the main portal": /api/poe/auth/sso/start -> portal -> /api/poe/auth/sso/callback -> POE token.
 *  - Password sign-in on POE's own page first asks the portal (POST /api/sync/poe/auth, X-Portal-Key). When the portal
 *    cannot be reached (network error, timeout, 5xx) the salted scrypt verifier cached from the last successful portal
 *    sign-in is accepted for a limited time. A portal refusal (wrong password, locked, no access) is never overridden.
 *  - Accounts created on POE itself (add-user) keep working with no portal at all.
 */

const env = (k: string) => (process.env[k] ?? "").trim();
const trim = (s: string) => s.replace(/\/+$/, "");
export interface SsoConfig {
  portal: string;
  key: string;
  clientId: string;
  clientSecret: string;
  publicUrl: string;
  frontendUrl: string;
  fallbackDays: number;
}
export function ssoConfig(): SsoConfig | null {
  const portal = trim(env("POE_PORTAL_API_URL"));
  const clientSecret = env("POE_OIDC_CLIENT_SECRET");
  const key = env("POE_PORTAL_KEY");
  const publicUrl = trim(env("POE_PUBLIC_URL"));
  if (!portal || clientSecret.length < 24 || key.length < 24 || !publicUrl) return null;
  return {
    portal,
    key,
    clientId: env("POE_OIDC_CLIENT_ID") || "mau-poe",
    clientSecret,
    publicUrl,
    frontendUrl: trim(env("POE_FRONTEND_URL")) || publicUrl,
    fallbackDays: Math.max(0, Number(env("POE_PORTAL_FALLBACK_DAYS") || 14)),
  };
}

/** Portal role family (see the portal's poe-contract) -> POE roles. */
export function rolesFor(family: string): Role[] | null {
  switch (family) {
    case "student": return ["student"];
    case "trainer": return ["trainer", "internal_assessor"];
    case "admin": return ["institution_admin"];
    case "auditor": return ["auditor"];
    case "registrar": return ["registrar"];
    case "coordinator": return ["programme_coordinator"];
    case "assessor": return ["external_assessor"];
    default: return null;
  }
}

type PortalUser = UserDoc & { source?: "portal"; name?: string; portalVerifiedAt?: string; suspended?: boolean };
const SYSTEM = { id: "system:server", roles: ["system_admin"] as Role[] };

function upsertPortalUser(app: PoeApp, externalId: string, name: string, family: string, password?: string) {
  const roles = rolesFor(family);
  if (!roles) return null;
  const key = externalId.toLowerCase();
  const old = app.store.get<PortalUser>(C.users, key);
  // a local (add-user) account with the same name is never taken over by the portal
  if (old && old.source !== "portal") return null;
  let passwordHash = old?.passwordHash ?? hashPassword(randomBytes(24).toString("base64url"));
  if (password && !verifyPassword(password, passwordHash).ok) passwordHash = hashPassword(password);
  const doc: PortalUser = {
    ...(old ?? { mfa: null, createdAt: new Date().toISOString() }),
    username: key,
    actorId: externalId,
    roles,
    name,
    passwordHash,
    source: "portal",
    ...(password ? { portalVerifiedAt: new Date().toISOString() } : {}),
  } as PortalUser;
  app.store.put(C.users, key, doc);
  return doc;
}

async function jfetch(url: string, init: RequestInit & { timeoutMs?: number } = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), init.timeoutMs ?? 5000);
  try {
    const res = await fetch(url, { ...init, signal: ctl.signal });
    const body = await res.json().catch(() => ({}));
    return { status: res.status, body: body as any };
  } finally {
    clearTimeout(t);
  }
}

/** Runs before POE's own password check. "deny" means the portal said no (or the cache is too old); "continue" means go on. */
export async function portalPreLogin(
  app: PoeApp,
  username: string,
  password: string,
): Promise<{ action: "continue" } | { action: "deny"; message: string }> {
  const cfg = ssoConfig();
  if (!cfg || !username || !password) return { action: "continue" };
  const key = username.toLowerCase();
  const local = app.store.get<PortalUser>(C.users, key);
  try {
    const r = await jfetch(`${cfg.portal}/api/sync/poe/auth`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Portal-Key": cfg.key },
      body: JSON.stringify({ externalId: username, password }),
    });
    if (r.status === 200 && r.body?.externalId) {
      const doc = upsertPortalUser(app, String(r.body.externalId), String(r.body.name ?? ""), String(r.body.role ?? ""), password);
      if (!doc && local?.source !== "portal" && local) return { action: "continue" };
      return doc ? { action: "continue" } : { action: "deny", message: "this account has no access to the Portfolio of Evidence" };
    }
    if (r.status === 401 && r.body?.error === "use_portal_sign_in")
      return { action: "deny", message: "this account must use “Sign in with the main portal”" };
    if (r.status === 401 || r.status === 429 || r.status === 400) {
      // the portal answered: wrong password, locked or no access. Portal-owned accounts must not fall back to the cache.
      return local?.source === "portal" ? { action: "deny", message: "username or password is wrong" } : { action: "continue" };
    }
    throw new Error(`portal answered ${r.status}`); // 5xx / 503 (not configured): treat as unreachable
  } catch {
    if (local?.source === "portal") {
      const at = Date.parse(local.portalVerifiedAt ?? "");
      const ageDays = (Date.now() - at) / 86_400_000;
      if (!Number.isFinite(at) || ageDays > cfg.fallbackDays)
        return { action: "deny", message: "the main portal cannot be reached and your offline sign-in has expired; sign in once while the portal is up" };
    }
    return { action: "continue" }; // SEC-022 checks the cached scrypt verifier / the local account
  }
}

// ---------------------------------------------------------------------------------------------
// OpenID Connect client
// ---------------------------------------------------------------------------------------------
const b64u = (b: Buffer | string) => Buffer.from(b).toString("base64url");
let disco: { at: number; v: any } | null = null;
async function discovery(cfg: SsoConfig) {
  if (disco && Date.now() - disco.at < 600_000) return disco.v;
  const r = await jfetch(`${cfg.portal}/api/sync/poe/oidc/.well-known/openid-configuration`);
  if (r.status !== 200 || !r.body?.issuer) throw new Error("portal discovery failed");
  disco = { at: Date.now(), v: r.body };
  return r.body;
}
const cookieName = "poe_sso";
const sign = (secret: string, v: string) => createHmac("sha256", secret).update(`sso:${v}`).digest("base64url");
function readCookie(req: IncomingMessage, secret: string): { s: string; v: string; n: string; t: number } | null {
  const raw = String(req.headers.cookie ?? "").split(/;\s*/).find((c) => c.startsWith(`${cookieName}=`));
  if (!raw) return null;
  const [body, mac] = raw.slice(cookieName.length + 1).split(".");
  if (!body || !mac || !ctEqual(sign(secret, body), mac)) return null;
  try {
    const j = JSON.parse(Buffer.from(body, "base64url").toString());
    return Date.now() - j.t < 600_000 ? j : null;
  } catch {
    return null;
  }
}

export interface SsoReply { status: number; headers?: Record<string, string>; body?: unknown }

export async function handleSso(app: PoeApp, req: IncomingMessage, path: string, query: URLSearchParams, secret: string, issueToken: (actorId: string, roles: Role[]) => { token: string; expiresAt: string }): Promise<SsoReply | null> {
  const cfg = ssoConfig();
  if (path === "/api/poe/auth/sso/config")
    return { status: 200, body: { enabled: !!cfg, startUrl: cfg ? `${cfg.publicUrl}/api/poe/auth/sso/start` : null } };
  if (path !== "/api/poe/auth/sso/start" && path !== "/api/poe/auth/sso/callback") return null;
  const back = (frag: string): SsoReply => ({
    status: 302,
    headers: { Location: `${cfg?.frontendUrl ?? "/"}/#${frag}`, "Set-Cookie": `${cookieName}=; Max-Age=0; Path=/api/poe/auth/sso; HttpOnly; SameSite=Lax` },
  });
  if (!cfg) return { status: 503, body: { error: "SSO_NOT_CONFIGURED", message: "Sign-in through the main portal is not configured here." } };
  const redirectUri = `${cfg.publicUrl}/api/poe/auth/sso/callback`;
  try {
    if (path.endsWith("/start")) {
      const d = await discovery(cfg);
      const state = randomBytes(18).toString("base64url");
      const verifier = randomBytes(48).toString("base64url");
      const nonce = randomBytes(18).toString("base64url");
      const body = b64u(JSON.stringify({ s: state, v: verifier, n: nonce, t: Date.now() }));
      const u = new URL(d.authorization_endpoint);
      for (const [k, v] of Object.entries({
        response_type: "code", client_id: cfg.clientId, redirect_uri: redirectUri, scope: "openid profile email",
        state, nonce, code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256",
      })) u.searchParams.set(k, v);
      const secure = cfg.publicUrl.startsWith("https:") ? "; Secure" : "";
      return { status: 302, headers: { Location: u.toString(), "Set-Cookie": `${cookieName}=${body}.${sign(secret, body)}; Max-Age=600; Path=/api/poe/auth/sso; HttpOnly; SameSite=Lax${secure}` } };
    }
    // callback
    const st = readCookie(req, secret);
    if (query.get("error")) return back(`sso_error=${encodeURIComponent(query.get("error_description") || query.get("error")!)}`);
    if (!st || !query.get("code") || query.get("state") !== st.s) return back("sso_error=Sign-in+expired.+Please+try+again.");
    const d = await discovery(cfg);
    const tok = await jfetch(d.token_endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "authorization_code", code: query.get("code")!, redirect_uri: redirectUri, client_id: cfg.clientId, client_secret: cfg.clientSecret, code_verifier: st.v }).toString(),
    });
    if (tok.status !== 200 || !tok.body?.id_token) return back("sso_error=The+portal+refused+the+sign-in.");
    const claims = await verifyIdToken(cfg, d, tok.body.id_token, st.n);
    const doc = upsertPortalUser(app, String(claims.sub), String(claims.name ?? ""), String(claims.role ?? ""));
    if (!doc) return back("sso_error=This+account+has+no+access+to+the+Portfolio+of+Evidence.");
    if (doc.suspended) return back("sso_error=This+account+is+suspended.");
    const t = issueToken(doc.actorId ?? doc.username, doc.roles);
    app.rt.audit({ actor: doc.username, action: "login.sso", entity: "user", entityId: doc.username });
    return back(`sso=${b64u(JSON.stringify(t))}`);
  } catch {
    return back("sso_error=The+main+portal+could+not+be+reached.+Use+your+POE+username+and+password+instead.");
  }
}

async function verifyIdToken(cfg: SsoConfig, d: any, idToken: string, nonce: string) {
  const [h, p, s] = idToken.split(".");
  const header = JSON.parse(Buffer.from(h, "base64url").toString());
  const claims = JSON.parse(Buffer.from(p, "base64url").toString());
  if (header.alg !== "RS256") throw new Error("alg");
  const jwks = await jfetch(d.jwks_uri);
  const jwk = (jwks.body.keys ?? []).find((k: any) => k.kid === header.kid);
  if (!jwk) throw new Error("kid");
  const ok = cryptoVerify("RSA-SHA256", Buffer.from(`${h}.${p}`), createPublicKey({ key: jwk, format: "jwk" }), Buffer.from(s, "base64url"));
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!ok || claims.iss !== d.issuer || !aud.includes(cfg.clientId) || claims.exp * 1000 < Date.now() || claims.nonce !== nonce || !claims.sub)
    throw new Error("id_token");
  return claims;
}
