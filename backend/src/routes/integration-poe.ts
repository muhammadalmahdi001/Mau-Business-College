// MAU Portfolio of Evidence (POE) <-> main portal integration.
//
// Mounted at /api/sync/poe (inside sync-contract.ts). Two parts:
//
// 1. The portal contract the Portfolio of Evidence (POE) service calls (header X-Portal-Key = POE_PORTAL_KEY):
//      POST /auth               check a person's portal password (used for sign-in on the POE page)
// 2. An OpenID Connect provider (authorization-code + PKCE) so people already signed in to the
//    portal can open POE without typing a password again:
//      GET  /oidc/.well-known/openid-configuration, GET /oidc/jwks.json
//      POST /oidc/authorize (portal session)  POST /oidc/token  GET /oidc/userinfo
// POE keeps working when the portal is down: it has its own sign-in page and a cached verifier.
//
// Nothing here simulates success: when the environment is not configured the endpoints answer 503.
import express, { Router, type Request, type Response } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { createHash, createHmac, createPrivateKey, createPublicKey, generateKeyPairSync, randomUUID, type KeyObject } from "node:crypto";
import { prisma } from "../lib/prisma.js";
import { requireAuth, JWT_SECRET, type AuthedRequest } from "../middleware/auth.js";
import { lockoutStatus, throttlePolicy } from "../lib/login-throttle.js";
import { authorizeProblem, pkceChallenge, poeRole, redirectWith, safeEqual, type PoeRole } from "../lib/poe-contract.js";

export const integrationPoeRouter = Router();

// ---------------------------------------------------------------------------------------------
// configuration (all from the environment; nothing is hard-coded or seeded)
// ---------------------------------------------------------------------------------------------
const env = (k: string) => (process.env[k] ?? "").trim();
const poeUrl = () => env("POE_URL").replace(/\/+$/, "");
const portalKey = () => env("POE_PORTAL_KEY");
const apiPublicUrl = () => env("PORTAL_API_PUBLIC_URL").replace(/\/+$/, "");
const issuer = () => `${apiPublicUrl()}/api/sync/poe/oidc`;
const client = () => ({
  id: env("POE_OIDC_CLIENT_ID") || "mau-poe",
  secret: env("POE_OIDC_CLIENT_SECRET"),
  redirectUris: [
    `${poeUrl()}/api/poe/auth/sso/callback`,
    ...env("POE_OIDC_EXTRA_REDIRECTS").split(",").map((s) => s.trim()).filter(Boolean),
  ],
});
const oidcReady = () =>
  Boolean(
    poeUrl() &&
      apiPublicUrl() &&
      env("FRONTEND_ORIGIN") &&
      client().secret.length >= 24 &&
      portalKey().length >= 24 &&
      (process.env.NODE_ENV !== "production" || env("OIDC_SIGNING_KEY_B64").length > 0),
  );

const notConfigured = (res: Response) =>
  res.status(503).json({ message: "Portfolio of Evidence (POE) integration is not configured on this server." });

// Signing key for id_tokens. Production sets OIDC_SIGNING_KEY_B64 (base64 of a PKCS#8 RSA PEM) so
// the key survives restarts; without it a key is generated for this process only.
let signing: { kid: string; priv: KeyObject; pub: KeyObject } | null = null;
function signingKey() {
  if (signing) return signing;
  const b64 = env("OIDC_SIGNING_KEY_B64");
  let priv: KeyObject;
  if (b64) priv = createPrivateKey(Buffer.from(b64, "base64").toString("utf8"));
  else {
    if (process.env.NODE_ENV === "production")
      console.warn("OIDC_SIGNING_KEY_B64 is not set: using a process-local key (id_tokens will not verify after a restart).");
    priv = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey;
  }
  const pub = createPublicKey(priv);
  const kid = createHash("sha256").update(pub.export({ type: "spki", format: "der" })).digest("hex").slice(0, 16);
  signing = { kid, priv, pub };
  return signing;
}
// short-lived artefacts are signed with keys derived from JWT_SECRET so no extra secret is needed
const derive = (purpose: string) => createHmac("sha256", JWT_SECRET).update(`poe:${purpose}`).digest("hex");

// ---------------------------------------------------------------------------------------------
// who is who in the Portfolio of Evidence (POE)
// ---------------------------------------------------------------------------------------------
type Person = { externalId: string; name: string; role: PoeRole; email: string; userId: string };

type UserWithProfiles = {
  id: string;
  email: string;
  role: string;
  student: { studentNumber: string; fullName: string } | null;
  trainer: { id: string; staffNumber: string | null; fullName: string } | null;
  staff: { staffNumber: string | null; fullName: string } | null;
};

export function personOf(u: UserWithProfiles): Person | null {
  const role = poeRole(u.role);
  if (!role) return null;
  if (role === "student") {
    if (!u.student) return null;
    return { externalId: u.student.studentNumber, name: u.student.fullName, role, email: u.email, userId: u.id };
  }
  if (role === "trainer") {
    if (!u.trainer) return null;
    return {
      externalId: u.trainer.staffNumber || `TR-${u.trainer.id}`,
      name: u.trainer.fullName,
      role,
      email: u.email,
      userId: u.id,
    };
  }
  return {
    externalId: u.staff?.staffNumber || u.email,
    name: u.staff?.fullName || u.email,
    role,
    email: u.email,
    userId: u.id,
  };
}

const profileInclude = {
  student: { select: { studentNumber: true, fullName: true } },
  trainer: { select: { id: true, staffNumber: true, fullName: true } },
  staff: { select: { staffNumber: true, fullName: true } },
} as const;

/** Find a user from whatever a person types on the Portfolio of Evidence (POE) login page. */
async function findByLoginId(ident: string) {
  const i = ident.trim();
  if (!i || i.length > 120) return null;
  const student = await prisma.student.findFirst({
    where: { OR: [{ studentNumber: i }, { admissionNumber: i }] },
    select: { userId: true },
  });
  const trainer = student ? null : await prisma.trainer.findFirst({ where: { staffNumber: i }, select: { userId: true } });
  const staff = student || trainer ? null : await prisma.staffProfile.findFirst({ where: { staffNumber: i }, select: { userId: true } });
  const userId = student?.userId ?? trainer?.userId ?? staff?.userId;
  return prisma.user.findFirst({
    where: userId ? { id: userId } : { email: { equals: i, mode: "insensitive" } },
    include: profileInclude,
  });
}

// ---------------------------------------------------------------------------------------------
// machine authentication
// ---------------------------------------------------------------------------------------------
function requirePortalKey(req: Request, res: Response, next: express.NextFunction) {
  const key = portalKey();
  if (key.length < 24) return notConfigured(res);
  const got = req.header("x-portal-key") ?? "";
  if (!safeEqual(got, key)) return res.status(401).json({ error: "bad_key" });
  next();
}

// ---------------------------------------------------------------------------------------------
// 1. contract: POST /auth
// ---------------------------------------------------------------------------------------------
integrationPoeRouter.post("/auth", requirePortalKey, async (req, res) => {
  const b = (req.body ?? {}) as { externalId?: unknown; password?: unknown };
  if (typeof b.externalId !== "string" || typeof b.password !== "string" || !b.password || b.password.length > 256)
    return res.status(400).json({ error: "invalid_request" });
  const ident = b.externalId.trim();

  const user = await findByLoginId(ident);
  const policy = throttlePolicy();
  const now = new Date();
  const windowStart = new Date(now.getTime() - policy.windowMinutes * 60_000);
  const since = user?.lastLoginAt && user.lastLoginAt > windowStart ? user.lastLoginAt : windowStart;
  const fails = await prisma.failedLoginAttempt.findMany({
    where: { email: { equals: ident, mode: "insensitive" }, attemptedAt: { gt: since }, reason: { not: "locked" } },
    select: { attemptedAt: true },
    take: policy.maxFailures + 50,
  });
  const lock = lockoutStatus(fails.map((f: { attemptedAt: Date }) => f.attemptedAt), now, policy.maxFailures, policy.windowMinutes);
  if (lock.locked) {
    await prisma.failedLoginAttempt.create({ data: { email: ident, ipAddress: req.ip, reason: "locked" } });
    res.setHeader("Retry-After", String(lock.retryAfterSeconds));
    return res.status(429).json({ error: "locked", retryAfterSeconds: lock.retryAfterSeconds });
  }

  const person = user && user.isActive ? personOf(user) : null;
  // one bcrypt comparison either way so response time does not reveal which ids exist
  const hash = user?.passwordHash ?? "$2a$10$CwTycUXWue0Thq9StjUM0uJ8.NfN1nq5mBmd3m3J7m7qQh3kQz5eK";
  const ok = await bcrypt.compare(b.password, hash);
  if (!user || !person || !ok) {
    await prisma.failedLoginAttempt.create({
      data: { email: ident, ipAddress: req.ip, reason: !user ? "no_such_user" : !ok ? "wrong_password" : "no_poe_role" },
    });
    return res.status(401).json({ error: "invalid" });
  }
  // A password alone must not bypass a second factor or a forced password change: those people
  // use "Sign in with the main portal" (which runs the portal's own sign-in).
  if (user.mfaEnabled || user.mustChangePassword)
    return res.status(401).json({ error: "use_portal_sign_in" });

  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  await prisma.auditLog.create({
    data: { userId: user.id, action: "POE_PASSWORD_AUTH", entityType: "User", entityId: user.id, metadata: { role: person.role } },
  });
  res.json({ externalId: person.externalId, name: person.name, role: person.role });
});

// ---------------------------------------------------------------------------------------------
// who can see the launch link in the portal
// ---------------------------------------------------------------------------------------------
integrationPoeRouter.get("/config", requireAuth, async (req: AuthedRequest, res) => {
  const role = poeRole(req.user!.role);
  res.json({
    enabled: oidcReady() && role !== null,
    role,
    // opening this address starts the portal sign-in (single sign-on) for the Portfolio of Evidence (POE)
    launchUrl: oidcReady() && role ? `${poeUrl()}/api/poe/auth/sso/start` : null,
    directUrl: env("POE_FRONTEND_URL").replace(/\/+$/, "") || poeUrl() || null,
  });
});

// ---------------------------------------------------------------------------------------------
// 2. OpenID Connect provider
// ---------------------------------------------------------------------------------------------
integrationPoeRouter.get("/oidc/.well-known/openid-configuration", (_req, res) => {
  if (!oidcReady()) return notConfigured(res);
  const front = env("FRONTEND_ORIGIN").replace(/\/+$/, "");
  res.json({
    issuer: issuer(),
    // the browser step happens on a portal page (it needs the person's portal session)
    authorization_endpoint: `${front}/oidc/authorize-poe.html`,
    token_endpoint: `${issuer()}/token`,
    userinfo_endpoint: `${issuer()}/userinfo`,
    jwks_uri: `${issuer()}/jwks.json`,
    response_types_supported: ["code"],
    subject_types_supported: ["public"],
    id_token_signing_alg_values_supported: ["RS256"],
    scopes_supported: ["openid", "profile", "email"],
    token_endpoint_auth_methods_supported: ["client_secret_post", "client_secret_basic"],
    code_challenge_methods_supported: ["S256"],
    claims_supported: ["sub", "name", "email", "role", "preferred_username"],
  });
});

integrationPoeRouter.get("/oidc/jwks.json", (_req, res) => {
  if (!oidcReady()) return notConfigured(res);
  const { kid, pub } = signingKey();
  res.json({ keys: [{ ...pub.export({ format: "jwk" }), kid, use: "sig", alg: "RS256" }] });
});

// Called by the portal page /oidc/authorize with the person's portal session. Returns where to send
// the browser next: back to the Portfolio of Evidence (POE) with a one-time code (or an OAuth error).
integrationPoeRouter.post("/oidc/authorize", requireAuth, express.json({ limit: "8kb" }), async (req: AuthedRequest, res) => {
  if (!oidcReady()) return notConfigured(res);
  const p = (req.body ?? {}) as Record<string, string | undefined>;
  const bad = authorizeProblem(p, client());
  if (bad?.fatal) return res.status(400).json({ error: bad.error, message: bad.description });
  const back = (params: Record<string, string | undefined>) => ({ redirectTo: redirectWith(p.redirect_uri!, { ...params, state: p.state, iss: issuer() }) });
  if (bad) return res.json(back({ error: bad.error, error_description: bad.description }));

  const user = await prisma.user.findUnique({ where: { id: req.user!.id }, include: profileInclude });
  const person = user && user.isActive ? personOf(user) : null;
  if (!user || !person)
    return res.json(back({ error: "access_denied", error_description: "This account has no Portfolio of Evidence (POE) access." }));

  const jti = randomUUID();
  const code = jwt.sign(
    { sub: user.id, cid: p.client_id, ru: p.redirect_uri, cc: p.code_challenge, nonce: p.nonce, scope: p.scope },
    derive("code"),
    { algorithm: "HS256", expiresIn: 60, jwtid: jti, issuer: issuer(), audience: "poe-code" },
  );
  await prisma.auditLog.create({
    data: { userId: user.id, action: "POE_SSO_AUTHORIZE", entityType: "User", entityId: user.id, metadata: { role: person.role } },
  });
  res.json(back({ code }));
});

const form = express.urlencoded({ extended: false, limit: "20kb" });

integrationPoeRouter.post("/oidc/token", form, async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (!oidcReady()) return notConfigured(res);
  const c = client();
  const b = (req.body ?? {}) as Record<string, string | undefined>;
  let id = b.client_id;
  let secret = b.client_secret;
  const basic = req.header("authorization");
  if (basic?.startsWith("Basic ")) {
    const [i, ...s] = Buffer.from(basic.slice(6), "base64").toString("utf8").split(":");
    id = decodeURIComponent(i);
    secret = decodeURIComponent(s.join(":"));
  }
  if (!id || !secret || id !== c.id || !safeEqual(secret, c.secret))
    return res.status(401).json({ error: "invalid_client" });
  if (b.grant_type !== "authorization_code" || !b.code || !b.code_verifier)
    return res.status(400).json({ error: "invalid_request" });

  let claims: jwt.JwtPayload & { cid?: string; ru?: string; cc?: string; nonce?: string; scope?: string };
  try {
    claims = jwt.verify(b.code, derive("code"), { algorithms: ["HS256"], issuer: issuer(), audience: "poe-code" }) as typeof claims;
  } catch {
    return res.status(400).json({ error: "invalid_grant" });
  }
  if (claims.cid !== c.id || claims.ru !== b.redirect_uri || !claims.cc || pkceChallenge(b.code_verifier) !== claims.cc)
    return res.status(400).json({ error: "invalid_grant" });
  // a code works once
  const first = await prisma.systemSetting
    .create({ data: { key: `oidc.code.${claims.jti}`, value: { at: Date.now() } } })
    .then(() => true)
    .catch(() => false);
  if (!first) return res.status(400).json({ error: "invalid_grant" });
  void prisma.systemSetting
    .deleteMany({ where: { key: { startsWith: "oidc.code." }, updatedAt: { lt: new Date(Date.now() - 86_400_000) } } })
    .catch(() => undefined);

  const user = await prisma.user.findUnique({ where: { id: String(claims.sub) }, include: profileInclude });
  const person = user && user.isActive ? personOf(user) : null;
  if (!user || !person) return res.status(400).json({ error: "invalid_grant" });

  const { kid, priv } = signingKey();
  const idToken = jwt.sign(
    { name: person.name, email: user.email, role: person.role, preferred_username: person.externalId, ...(claims.nonce ? { nonce: claims.nonce } : {}) },
    priv,
    { algorithm: "RS256", keyid: kid, issuer: issuer(), audience: c.id, subject: person.externalId, expiresIn: 300 },
  );
  const accessToken = jwt.sign({ cid: c.id }, derive("access"), {
    algorithm: "HS256",
    expiresIn: 300,
    subject: user.id,
    issuer: issuer(),
    audience: "poe-userinfo",
  });
  res.json({ access_token: accessToken, token_type: "Bearer", expires_in: 300, id_token: idToken, scope: claims.scope ?? "openid" });
});

integrationPoeRouter.get("/oidc/userinfo", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (!oidcReady()) return notConfigured(res);
  const h = req.header("authorization");
  if (!h?.startsWith("Bearer ")) return res.status(401).json({ error: "invalid_token" });
  let sub: string;
  try {
    sub = String((jwt.verify(h.slice(7), derive("access"), { algorithms: ["HS256"], issuer: issuer(), audience: "poe-userinfo" }) as jwt.JwtPayload).sub);
  } catch {
    return res.status(401).json({ error: "invalid_token" });
  }
  const user = await prisma.user.findUnique({ where: { id: sub }, include: profileInclude });
  const person = user && user.isActive ? personOf(user) : null;
  if (!user || !person) return res.status(401).json({ error: "invalid_token" });
  // `sub` is the Portfolio of Evidence (POE) external id (the portal's student / staff number)
  res.json({ sub: person.externalId, name: person.name, email: user.email, role: person.role, preferred_username: person.externalId });
});
