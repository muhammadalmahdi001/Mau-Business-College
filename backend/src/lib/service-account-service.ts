// A37 SEC022 — least-privilege service accounts. Integrations (Moodle sync, VBL, notification senders) use a named non-human account that carries at most five scopes, an accountable owner and
// an expiry (max 365 days). The token is shown once and only its SHA-256 is stored. verify() checks token, status, expiry and scope in one call, records last use, and refuses disabled or expired
// accounts; unused accounts (90 days) are listed for removal. Scopes are NOT roles: a service account can never act as a person.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import {
  newServiceToken,
  SCOPES,
  saStale,
  scopeAllowed,
  serviceAccountProblem,
  tokenHash,
} from "./a37-sec-rules.js";
import { ADMIN_ROLES } from "./sec-config-core.js";
export async function create(
  actor: { id: string; role: string },
  a: { name: string; purpose: string; scopes: string[]; expiresAt: Date; ownerId?: string },
  now = new Date(),
) {
  if (!ADMIN_ROLES.includes(actor.role)) return fail(403, "Not allowed.");
  const ownerId = a.ownerId ?? actor.id;
  const bad =
    serviceAccountProblem(
      { name: a.name, scopes: a.scopes, expiresAt: a.expiresAt, ownerId },
      now,
    ) ?? (a.purpose.trim().length < 10 ? "Describe what it is for." : null);
  if (bad) return fail(400, bad);
  if (
    !(await prisma.user.findFirst({ where: { id: ownerId, isActive: true }, select: { id: true } }))
  )
    return fail(400, "The owner must be an active user.");
  const token = newServiceToken();
  const row = await prisma.serviceAccount
    .create({
      data: {
        name: a.name,
        ownerId,
        purpose: a.purpose.trim(),
        scopes: [...new Set(a.scopes)] as never,
        tokenHash: tokenHash(token),
        expiresAt: a.expiresAt,
        createdById: actor.id,
      },
    })
    .catch(() => fail(409, "A service account with this name exists."));
  await audit(actor.id, "SERVICE_ACCOUNT_CREATED", "ServiceAccount", row.id, {
    name: a.name,
    scopes: a.scopes,
  });
  return { id: row.id, name: row.name, token, shownOnce: true };
}
export async function verify(token: string, scope: string, now = new Date()) {
  const a = await prisma.serviceAccount.findUnique({ where: { tokenHash: tokenHash(token) } });
  if (!a) return { ok: false as const, reason: "unknown token" };
  if (
    !scopeAllowed(
      { scopes: a.scopes as string[], status: a.status, expiresAt: a.expiresAt },
      scope,
      now,
    )
  )
    return {
      ok: false as const,
      reason:
        a.status !== "active" ? "disabled" : a.expiresAt <= now ? "expired" : "scope not granted",
    };
  await prisma.serviceAccount.update({ where: { id: a.id }, data: { lastUsedAt: now } });
  return { ok: true as const, name: a.name, ownerId: a.ownerId };
}
export async function setStatus(
  actor: { id: string; role: string },
  id: string,
  status: "active" | "disabled",
) {
  if (!ADMIN_ROLES.includes(actor.role)) return fail(403, "Not allowed.");
  await prisma.serviceAccount.update({ where: { id }, data: { status } });
  await audit(actor.id, "SERVICE_ACCOUNT_" + status.toUpperCase(), "ServiceAccount", id);
  return { id, status };
}
export async function rotate(actor: { id: string; role: string }, id: string) {
  if (!ADMIN_ROLES.includes(actor.role)) return fail(403, "Not allowed.");
  const token = newServiceToken();
  await prisma.serviceAccount.update({ where: { id }, data: { tokenHash: tokenHash(token) } });
  await audit(actor.id, "SERVICE_ACCOUNT_ROTATED", "ServiceAccount", id);
  return { token, shownOnce: true };
}
export async function list(actor: { role: string }, now = new Date()) {
  if (![...ADMIN_ROLES, "AUDITOR"].includes(actor.role)) return fail(403, "Not allowed.");
  return (
    await prisma.serviceAccount.findMany({
      orderBy: { name: "asc" },
      take: 200,
      select: {
        id: true,
        name: true,
        ownerId: true,
        purpose: true,
        scopes: true,
        status: true,
        expiresAt: true,
        lastUsedAt: true,
        createdAt: true,
      },
    })
  ).map((a) => ({
    ...a,
    stale: saStale(a.lastUsedAt, a.createdAt, now),
    expired: a.expiresAt <= now,
  }));
}
export const knownScopes = () => [...SCOPES];
