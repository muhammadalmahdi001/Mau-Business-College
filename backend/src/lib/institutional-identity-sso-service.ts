// A45 INTG002 — institutional identity and SSO: an administrator registers the college's OpenID Connect provider (secret stored encrypted, only https, only the college's email domains); a learner or staff member signs in through it, an existing LMS account is matched by linked identity or verified email, roles follow the provider's groups only where the map allows, and no account is ever created automatically.
import { createCipheriv, createDecipheriv, randomBytes, createHash } from "node:crypto";
import { prisma } from "./prisma.js";
import {
  ssoProblems,
  ssoAuthUrl,
  decodeJwtPayload,
  claimsProblems,
  roleFromGroups,
  emailDomainAllowed,
  type SsoInput,
  type IdClaims,
} from "./a45-intg-rules.js";
import { reportOutcome } from "./integration-failure-alerts-service.js";
import { mintToken } from "./iam-signin-core.js";
import {
  fail,
  audit,
  env,
  realHttp,
  mustAdminIntg,
  type Actor,
  type Http,
} from "./a45-intg-kit.js";

const k = () =>
  createHash("sha256")
    .update(env("SSO_SECRET_KEY") || env("JWT_SECRET") || "dev-only-sso-key")
    .digest();
export const seal = (plain: string) => {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", k(), iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `${iv.toString("hex")}.${c.getAuthTag().toString("hex")}.${enc.toString("hex")}`;
};
export const unseal = (s: string) => {
  const [iv, tag, enc] = s.split(".");
  const d = createDecipheriv("aes-256-gcm", k(), Buffer.from(iv, "hex"));
  d.setAuthTag(Buffer.from(tag, "hex"));
  return Buffer.concat([d.update(Buffer.from(enc, "hex")), d.final()]).toString("utf8");
};

export async function configure(
  actor: Actor,
  i: SsoInput & { clientSecret?: string; enabled?: boolean },
) {
  mustAdminIntg(actor);
  const p = ssoProblems(i);
  if (p.length) fail(400, p[0]);
  const hit = await prisma.a45IntgSsoConfig.findFirst({ where: { key: i.key } });
  const data = {
    issuer: i.issuer,
    authUrl: i.authUrl,
    tokenUrl: i.tokenUrl,
    userinfoUrl: i.userinfoUrl ?? null,
    clientId: i.clientId,
    emailDomains: i.emailDomains as never,
    roleMap: (i.roleMap ?? {}) as never,
    enabled: i.enabled ?? false,
    updatedAt: new Date(),
    ...(i.clientSecret ? { secretEnc: seal(i.clientSecret) } : {}),
  };
  if (data.enabled && !(i.clientSecret || hit?.secretEnc))
    fail(400, "Add the client secret before enabling sign-in.");
  const row = hit
    ? await prisma.a45IntgSsoConfig.update({ where: { id: hit.id }, data })
    : await prisma.a45IntgSsoConfig.create({
        data: { key: i.key, createdById: actor.id, ...data },
      });
  await audit(actor.id, "intg.sso.configure", "A45IntgSsoConfig", row.id, {
    key: i.key,
    enabled: row.enabled,
  });
  const { secretEnc, ...safe } = row;
  return { ...safe, hasSecret: !!secretEnc };
}
export async function providers() {
  return (
    await prisma.a45IntgSsoConfig.findMany({
      where: { enabled: true },
      select: { key: true, issuer: true },
      take: 10,
    })
  ).map((p) => ({ key: p.key, name: new URL(p.issuer).hostname }));
}
export async function adminList(actor: Actor) {
  mustAdminIntg(actor);
  return (await prisma.a45IntgSsoConfig.findMany({ take: 20 })).map(({ secretEnc, ...r }) => ({
    ...r,
    hasSecret: !!secretEnc,
  }));
}
export async function start(key: string, redirectUri: string, now = new Date()) {
  const c = await prisma.a45IntgSsoConfig.findFirst({ where: { key, enabled: true } });
  if (!c) return fail(404, "Sign-in with that provider is not available.");
  if (!/^https:\/\/|^http:\/\/localhost/.test(redirectUri))
    fail(400, "The return address must use https.");
  const state = randomBytes(24).toString("hex"),
    nonce = randomBytes(16).toString("hex");
  await prisma.a45IntgSsoState.create({
    data: { state, nonce, configKey: key, expiresAt: new Date(now.getTime() + 600_000) },
  });
  return { url: ssoAuthUrl(c, redirectUri, state, nonce) };
}
export async function callback(
  i: { key: string; code: string; state: string; redirectUri: string },
  http: Http = realHttp,
  now = new Date(),
) {
  const st = await prisma.a45IntgSsoState.findFirst({
    where: { state: i.state, configKey: i.key },
  });
  if (!st || st.usedAt || st.expiresAt < now)
    return fail(400, "This sign-in link has expired. Start again.");
  await prisma.a45IntgSsoState.update({ where: { id: st.id }, data: { usedAt: now } });
  const c = await prisma.a45IntgSsoConfig.findFirst({ where: { key: i.key, enabled: true } });
  if (!c?.secretEnc) return fail(404, "Sign-in with that provider is not available.");
  let idToken: string;
  try {
    const r = await http(c.tokenUrl, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code: i.code,
        redirect_uri: i.redirectUri,
        client_id: c.clientId,
        client_secret: unseal(c.secretEnc),
      }).toString(),
    });
    if (r.status !== 200) throw new Error(`token endpoint ${r.status}`);
    idToken = String(JSON.parse(r.body).id_token ?? "");
    await reportOutcome(`sso:${i.key}`, true);
  } catch (e) {
    await reportOutcome(`sso:${i.key}`, false, e);
    return fail(502, "The identity provider could not be reached. Try again or use your password.");
  }
  const claims = decodeJwtPayload(idToken) as IdClaims | null;
  if (!claims) return fail(401, "The identity provider returned an unreadable token.");
  const probs = claimsProblems(claims, {
    issuer: c.issuer,
    clientId: c.clientId,
    nonce: st.nonce,
    domains: c.emailDomains as string[],
    nowSec: Math.floor(now.getTime() / 1000),
  });
  if (probs.length) return fail(401, probs[0]);
  const email = String(claims.email).toLowerCase();
  const link = await prisma.a45IntgSsoLink.findFirst({
    where: { issuer: c.issuer, subject: String(claims.sub) },
  });
  const user = link
    ? await prisma.user.findUnique({ where: { id: link.userId } })
    : await prisma.user.findUnique({ where: { email } });
  if (!user || !user.isActive)
    return fail(
      403,
      "No active LMS account matches this identity. Ask the registry to create or enable it.",
    );
  if (!emailDomainAllowed(email, c.emailDomains as string[]))
    return fail(403, "That email domain is not allowed.");
  if (!link)
    await prisma.a45IntgSsoLink.create({
      data: {
        userId: user.id,
        issuer: c.issuer,
        subject: String(claims.sub),
        email,
        lastLoginAt: now,
      },
    });
  else
    await prisma.a45IntgSsoLink.update({
      where: { id: link.id },
      data: { lastLoginAt: now, email },
    });
  const rc = roleFromGroups(
    (c.roleMap ?? {}) as Record<string, string>,
    claims.groups ?? [],
    user.role,
  );
  if (rc.change === "blocked")
    await audit(user.id, "intg.sso.role_blocked", "User", user.id, { wanted: rc.role });
  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: now } });
  await audit(user.id, "intg.sso.login", "User", user.id, { provider: i.key });
  return {
    token: mintToken(
      { id: user.id, role: user.role, email: user.email },
      null,
      user.mustChangePassword,
    ),
    user: { id: user.id, role: user.role, email: user.email },
    roleNote:
      rc.change === "blocked"
        ? "The provider asked for a different role; the registry must approve that."
        : null,
  };
}
export async function unlink(actor: Actor, userId: string) {
  mustAdminIntg(actor);
  const r = await prisma.a45IntgSsoLink.deleteMany({ where: { userId } });
  await audit(actor.id, "intg.sso.unlink", "User", userId, { removed: r.count });
  return { removed: r.count };
}
