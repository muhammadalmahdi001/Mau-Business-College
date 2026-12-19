// A37 IAM019 — single sign-on through an external OIDC provider (authorisation-code flow with PKCE, state and nonce). start() stores state/nonce/verifier and returns the provider URL;
// finish() exchanges the code, verifies the id_token signature against the provider's JWKS and its claims (issuer, audience, expiry, nonce, verified e-mail, allowed domain), finds the
// linked account — or links an existing account with the same verified e-mail, or provisions a low-privilege one if the provider allows it — then opens a normal session and token,
// so every existing gate (archive, temp expiry, session limits) still applies. Needs a live provider and a browser to exercise end to end (black).
import type { JsonWebKey } from "node:crypto";
import { createPublicKey } from "node:crypto";
import jwt from "jsonwebtoken";
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import {
  buildAuthUrl,
  claimsProblem,
  mapRole,
  newPkceVerifier,
  newToken,
  stateProblem,
  type Idp,
} from "./a37-iam-rules.js";
import { mintToken, openSession, signInGate } from "./iam-signin-core.js";
import bcrypt from "bcryptjs";
const toIdp = (p: {
  issuer: string;
  clientId: string;
  authUrl: string;
  scopes: unknown;
  allowedDomains: unknown;
  roleMap: unknown;
  autoProvision: boolean;
  defaultRole: string;
}): Idp => ({
  issuer: p.issuer,
  clientId: p.clientId,
  authUrl: p.authUrl,
  scopes: p.scopes as string[],
  allowedDomains: p.allowedDomains as string[],
  roleMap: p.roleMap as Record<string, string>,
  autoProvision: p.autoProvision,
  defaultRole: p.defaultRole,
});
export async function start(providerId: string, redirectUri: string, now = new Date()) {
  const p = await prisma.identityProvider.findFirst({ where: { id: providerId, enabled: true } });
  if (!p) return fail(404, "This sign-in method is not available.");
  const s = { state: newToken(), nonce: newToken(), verifier: newPkceVerifier() };
  await prisma.ssoState.create({
    data: { providerId, ...s, expiresAt: new Date(now.getTime() + 10 * 60_000) },
  });
  return { url: buildAuthUrl(toIdp(p), { redirectUri, ...s }) };
}
export async function verifyIdToken(
  idToken: string,
  jwksUri: string,
  get: typeof fetch = fetch,
): Promise<jwt.JwtPayload & { groups?: string[]; email?: string; email_verified?: boolean }> {
  const hdr = jwt.decode(idToken, { complete: true })?.header;
  if (!hdr?.kid || hdr.alg !== "RS256")
    return fail(401, "The token is not signed with a supported algorithm.");
  const jwks = (await (await get(jwksUri, { signal: AbortSignal.timeout(8000) })).json()) as {
    keys: (JsonWebKey & { kid?: string })[];
  };
  const k = jwks.keys.find((x) => x.kid === hdr.kid);
  if (!k) return fail(401, "The token's signing key is unknown.");
  try {
    return jwt.verify(
      idToken,
      createPublicKey({ key: k as never, format: "jwk" }).export({
        type: "spki",
        format: "pem",
      }) as string,
      { algorithms: ["RS256"] },
    ) as never;
  } catch {
    return fail(401, "The token signature is not valid.");
  }
}
export async function finish(
  i: { state: string; code: string; redirectUri: string; ip?: string | null; ua?: string | null },
  deps: { get?: typeof fetch; jwksUri: (issuer: string) => Promise<string> },
  now = new Date(),
) {
  const get = deps.get ?? fetch;
  const st = await prisma.ssoState.findUnique({ where: { state: i.state } });
  if (!st) return fail(400, "This sign-in attempt is not recognised.");
  const bad = stateProblem(st, now);
  if (bad) return fail(400, bad);
  const claimed = await prisma.ssoState.updateMany({
    where: { id: st.id, usedAt: null },
    data: { usedAt: now },
  });
  if (!claimed.count) return fail(400, "This sign-in was already completed.");
  const p =
    (await prisma.identityProvider.findFirst({ where: { id: st.providerId, enabled: true } })) ??
    fail(404, "This sign-in method is not available.");
  const secret = process.env[p.clientSecretEnv];
  if (!secret) return fail(500, "Single sign-on is not configured on the server.");
  const tr = await get(p.tokenUrl, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code: i.code,
      redirect_uri: i.redirectUri,
      client_id: p.clientId,
      client_secret: secret,
      code_verifier: st.verifier,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!tr.ok) return fail(401, "The provider refused the sign-in.");
  const tok = (await tr.json()) as { id_token?: string };
  if (!tok.id_token) return fail(401, "The provider returned no identity token.");
  const claims = await verifyIdToken(tok.id_token, await deps.jwksUri(p.issuer), get);
  const idp = toIdp(p);
  const cp = claimsProblem(claims as never, idp, st.nonce, Math.floor(now.getTime() / 1000));
  if (cp) return fail(401, cp);
  const email = String(claims.email).toLowerCase(),
    sub = String(claims.sub);
  let link = await prisma.externalIdentity.findUnique({
    where: { providerId_subject: { providerId: p.id, subject: sub } },
  });
  let userId = link?.userId ?? null;
  if (!userId) {
    const existing = await prisma.user.findFirst({
      where: { email: { equals: email, mode: "insensitive" } },
      select: { id: true },
    });
    if (existing) userId = existing.id;
    else if (p.autoProvision) {
      const role = mapRole(claims.groups, idp);
      userId = (
        await prisma.user.create({
          data: {
            email,
            passwordHash: await bcrypt.hash(newToken(), 10),
            role: role as never,
            isActive: true,
          },
        })
      ).id;
      await audit(userId, "SSO_ACCOUNT_PROVISIONED", "User", userId, { provider: p.name, role });
    } else
      return fail(
        403,
        "No account matches this identity. Ask the college office to create or invite you.",
      );
    link = await prisma.externalIdentity.create({
      data: { userId, providerId: p.id, subject: sub, email },
    });
  }
  await prisma.externalIdentity.update({ where: { id: link!.id }, data: { lastLoginAt: now } });
  const u =
    (await prisma.user.findUnique({ where: { id: userId } })) ?? fail(404, "Account not found.");
  if (!u.isActive) return fail(401, "This account is inactive.");
  const gate = await signInGate(u, now);
  if (gate.kind === "block") return fail(gate.status, gate.message);
  if (gate.kind === "mfa" || gate.kind === "setup")
    return {
      mfaRequired: gate.kind === "mfa",
      mfaSetupRequired: gate.kind === "setup",
      challenge: gate.challenge,
    };
  const sid = await openSession(u.id, i.ip, i.ua, now);
  await audit(u.id, "SSO_SIGN_IN", "User", u.id, { provider: p.name });
  return {
    token: mintToken(
      u,
      typeof sid === "string" ? sid : (sid as { id: string }).id,
      u.mustChangePassword,
    ),
    role: u.role,
  };
}
