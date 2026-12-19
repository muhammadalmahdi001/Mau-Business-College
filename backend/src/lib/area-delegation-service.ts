// A39 ADM036 — administrative delegation. An administrator lends a named administration area (view settings, manage flags, view backups, export configuration, manage maintenance or categories) to someone for at most 30 days. Services that honour delegation call mayAct(actor, area, normalRoles): it is true for the normal roles or for anyone holding a live delegation. Every grant, revoke and use is audited. (Account actions are lent by delegated-administration-service, A36.)
import { prisma } from "./prisma.js";
import { audit, fail, notify } from "./a35-kit.js";
import { AREAS, areaDelegationProblem, delegationActive } from "./a39-adm-rules.js";
const GRANTORS = ["SUPER_ADMIN", "PRINCIPAL"];
export async function grant(
  actor: { id: string; role: string },
  d: { delegateId: string; area: string; expiresAt: Date; reason?: string },
  now = new Date(),
) {
  if (!GRANTORS.includes(actor.role))
    return fail(403, "Only the principal or a super administrator delegates administration areas.");
  const bad = areaDelegationProblem({ delegatorId: actor.id, ...d }, now);
  if (bad) return fail(400, bad);
  if (
    !(await prisma.user.findFirst({
      where: { id: d.delegateId, isActive: true },
      select: { id: true },
    }))
  )
    return fail(404, "Delegate not found.");
  const row = await prisma.areaDelegation.create({
    data: {
      delegatorId: actor.id,
      delegateId: d.delegateId,
      area: d.area,
      expiresAt: d.expiresAt,
      reason: d.reason ?? null,
    },
  });
  await audit(actor.id, "AREA_DELEGATION_GRANTED", "AreaDelegation", row.id, {
    area: d.area,
    delegateId: d.delegateId,
  });
  await notify(
    d.delegateId,
    "Administration area delegated",
    `You may use "${d.area.replace(/_/g, " ")}" until ${d.expiresAt.toISOString().slice(0, 10)}.`,
  );
  return row;
}
export async function revoke(actor: { id: string; role: string }, id: string, now = new Date()) {
  const d = await prisma.areaDelegation.findUnique({ where: { id } });
  if (!d) return fail(404, "No such delegation.");
  if (d.delegatorId !== actor.id && actor.role !== "SUPER_ADMIN")
    return fail(403, "Only the person who delegated, or a super administrator, can revoke.");
  if (d.revokedAt) return fail(409, "Already revoked.");
  await prisma.areaDelegation.update({ where: { id }, data: { revokedAt: now } });
  await audit(actor.id, "AREA_DELEGATION_REVOKED", "AreaDelegation", id);
  return { id, revokedAt: now };
}
export async function mayAct(
  actor: { id: string; role: string },
  area: string,
  normalRoles: readonly string[],
  now = new Date(),
): Promise<boolean> {
  if (normalRoles.includes(actor.role)) return true;
  const rows = await prisma.areaDelegation
    .findMany({
      where: { delegateId: actor.id, area, revokedAt: null, expiresAt: { gt: now } },
      take: 5,
    })
    .catch(() => []);
  const ok = rows.some((r) => delegationActive(r, now));
  if (ok)
    await audit(actor.id, "AREA_DELEGATION_USED", "AreaDelegation", rows[0].id, { area }).catch(
      () => undefined,
    );
  return ok;
}
export async function list(actor: { id: string; role: string }, now = new Date()) {
  if (!GRANTORS.includes(actor.role) && actor.role !== "AUDITOR") return fail(403, "Not allowed.");
  return (await prisma.areaDelegation.findMany({ orderBy: { createdAt: "desc" }, take: 100 })).map(
    (d) => ({ ...d, active: delegationActive(d, now) }),
  );
}
export const mine = async (actor: { id: string }, now = new Date()) =>
  (
    await prisma.areaDelegation.findMany({
      where: { delegateId: actor.id },
      orderBy: { createdAt: "desc" },
      take: 50,
    })
  ).map((d) => ({ ...d, active: delegationActive(d, now) }));
export const areas = () => [...AREAS];
