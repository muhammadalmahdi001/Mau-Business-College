// A37 IAM035 — external identity provider integration (administration side). Registers OIDC providers (issuer, endpoints, client id, the NAME of the environment variable holding the
// client secret), the allowed e-mail domains, a group→role map that can never grant a privileged role, a low-privilege default role and whether unknown users are auto-provisioned.
// A provider must be switched on explicitly, and only after its endpoints answer discovery — the discovery fetch itself needs network access (black).
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { idpProblem, isPrivilegedRole } from "./a37-iam-rules.js";
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN"];
type In = {
  name: string;
  issuer: string;
  clientId: string;
  clientSecretEnv: string;
  authUrl: string;
  tokenUrl: string;
  scopes?: string[];
  allowedDomains?: string[];
  roleMap?: Record<string, string>;
  defaultRole: string;
  autoProvision?: boolean;
};
export async function register(actor: { id: string; role: string }, i: In) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const bad = idpProblem(i);
  if (bad) return fail(400, bad);
  const roleMap = i.roleMap ?? {};
  const badRole = Object.values(roleMap).find((r) => isPrivilegedRole(r) || r === "SUPER_ADMIN");
  if (badRole)
    return fail(
      400,
      `The group map cannot grant ${badRole}; privileged roles are assigned by an administrator.`,
    );
  const row = await prisma.identityProvider
    .create({
      data: {
        name: i.name.trim(),
        issuer: i.issuer.replace(/\/$/, ""),
        clientId: i.clientId.trim(),
        clientSecretEnv: i.clientSecretEnv,
        authUrl: i.authUrl,
        tokenUrl: i.tokenUrl,
        scopes: (i.scopes?.length ? i.scopes : ["openid", "email", "profile"]) as never,
        allowedDomains: (i.allowedDomains ?? []) as never,
        roleMap: roleMap as never,
        defaultRole: i.defaultRole,
        autoProvision: !!i.autoProvision,
        createdById: actor.id,
      },
    })
    .catch(() => fail(409, "A provider with this name already exists."));
  await audit(actor.id, "IDP_REGISTERED", "IdentityProvider", row.id, { name: i.name });
  return { ...row, enabled: false };
}
export async function discover(
  actor: { id: string; role: string },
  id: string,
  get: typeof fetch = fetch,
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const p =
    (await prisma.identityProvider.findUnique({ where: { id } })) ??
    fail(404, "Provider not found.");
  const r = await get(`${p.issuer}/.well-known/openid-configuration`, {
    signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  if (!r?.ok) return fail(502, "The provider's discovery document could not be fetched.");
  const d = (await r.json()) as {
    issuer?: string;
    authorization_endpoint?: string;
    token_endpoint?: string;
    jwks_uri?: string;
  };
  const problems = [
    d.issuer !== p.issuer && "issuer differs from the registered one",
    d.authorization_endpoint !== p.authUrl && "authorisation endpoint differs",
    d.token_endpoint !== p.tokenUrl && "token endpoint differs",
    !d.jwks_uri && "no jwks_uri",
  ].filter(Boolean);
  return { ok: problems.length === 0, problems, jwksUri: d.jwks_uri ?? null };
}
export async function setEnabled(
  actor: { id: string; role: string },
  id: string,
  enabled: boolean,
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const p =
    (await prisma.identityProvider.findUnique({ where: { id } })) ??
    fail(404, "Provider not found.");
  if (enabled && !process.env[p.clientSecretEnv])
    return fail(
      400,
      `${p.clientSecretEnv} is not set on the server, so sign-in through this provider cannot work yet.`,
    );
  await prisma.identityProvider.update({ where: { id }, data: { enabled } });
  await audit(actor.id, enabled ? "IDP_ENABLED" : "IDP_DISABLED", "IdentityProvider", id);
  return { id, enabled };
}
export const list = async (actor: { role: string }) =>
  ADMINS.includes(actor.role)
    ? prisma.identityProvider.findMany({ orderBy: { name: "asc" }, take: 50 })
    : fail(403, "Not allowed.");
/** Providers shown on the sign-in page: names only. */
export const publicList = () =>
  prisma.identityProvider.findMany({
    where: { enabled: true },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
export async function linkedAccounts(actor: { id: string; role: string }, userId: string) {
  if (actor.id !== userId && !ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  return prisma.externalIdentity.findMany({
    where: { userId },
    select: { id: true, providerId: true, email: true, linkedAt: true, lastLoginAt: true },
  });
}
export async function unlink(actor: { id: string; role: string }, id: string) {
  const l =
    (await prisma.externalIdentity.findUnique({ where: { id } })) ?? fail(404, "Link not found.");
  if (l.userId !== actor.id && !ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  await prisma.externalIdentity.delete({ where: { id } });
  await audit(actor.id, "EXTERNAL_IDENTITY_UNLINKED", "User", l.userId);
  return { unlinked: true };
}
