// A36 LIB035 — copyright and licensing notices. Staff record the licence holder, a notice text and an expiry date; readers see the notice next to the resource; links stop being delivered after the licence expires and staff are told 30 days before.
import { prisma } from "./prisma.js";
import { audit, fail, notify, activeUsersWithRole } from "./a35-kit.js";
import { licenceProblem, licenceState, noticeText } from "./a36-lib-rules.js";
import {
  metaOfResource,
  resourceOf,
  staffOnly,
  touchMeta,
  type Actor,
} from "./library-policy-core.js";
export async function setLicenceNotice(
  actor: Actor,
  resourceId: string,
  l: { holder?: string | null; notice?: string | null; expiresAt?: Date | null },
  now = new Date(),
) {
  staffOnly(actor);
  await resourceOf(resourceId);
  const bad = licenceProblem(l, now);
  if (bad) return fail(400, bad);
  const m = await metaOfResource(resourceId);
  const r = await prisma.libraryResourceMeta.update({
    where: { id: m.id },
    data: {
      ...(l.holder !== undefined ? { licenceHolder: l.holder?.trim() || null } : {}),
      ...(l.notice !== undefined ? { licenceNotice: l.notice?.trim() || null } : {}),
      ...(l.expiresAt !== undefined ? { licenceExpiresAt: l.expiresAt } : {}),
      ...touchMeta(),
    },
  });
  await audit(actor.id, "LIBRARY_LICENCE_SET", "LibraryResource", resourceId);
  return { resourceId, state: licenceState(r.licenceExpiresAt, now), notice: noticeText(r, now) };
}
export async function noticeFor(resourceId: string, now = new Date()) {
  const m = await metaOfResource(resourceId);
  return {
    resourceId,
    state: licenceState(m.licenceExpiresAt, now),
    notice: noticeText(m, now),
    expiresAt: m.licenceExpiresAt,
  };
}
export async function licencesExpiring(actor: Actor, days = 30, now = new Date()) {
  staffOnly(actor);
  const rows = await prisma.libraryResourceMeta.findMany({
    where: { licenceExpiresAt: { lte: new Date(now.getTime() + days * 86_400_000) } },
    orderBy: { licenceExpiresAt: "asc" },
    take: 200,
  });
  const res = new Map(
    (
      await prisma.libraryResource.findMany({
        where: { id: { in: rows.map((r) => r.resourceId) } },
        select: { id: true, title: true },
      })
    ).map((r) => [r.id, r.title]),
  );
  return rows.map((r) => ({
    resourceId: r.resourceId,
    title: res.get(r.resourceId),
    holder: r.licenceHolder,
    expiresAt: r.licenceExpiresAt,
    state: licenceState(r.licenceExpiresAt, now),
  }));
}
export async function warnExpiringLicences(now = new Date()) {
  const soon = await prisma.libraryResourceMeta.findMany({
    where: { licenceExpiresAt: { gt: now, lte: new Date(now.getTime() + 30 * 86_400_000) } },
    take: 100,
  });
  const lib = await activeUsersWithRole("LIBRARIAN", 5);
  let n = 0;
  for (const m of soon) {
    const key = `LIC_WARN:${m.resourceId}:${m.licenceExpiresAt!.toISOString().slice(0, 10)}`;
    if (await prisma.auditLog.findFirst({ where: { action: key } })) continue;
    for (const u of lib)
      await notify(
        u,
        "Licence ending within 30 days",
        `Resource ${m.resourceId} (${m.licenceHolder ?? "licence"}) ends ${m.licenceExpiresAt!.toISOString().slice(0, 10)}.`,
      );
    await audit(null, key, "LibraryResource", m.resourceId);
    n++;
  }
  return { warned: n };
}
