// A42 ACC030 — accommodation confidentiality. Every read of an accommodation or arrangement record is logged with who, whose and why; the barrier, reason and notes are hidden from everyone except the learner and the support office; a learner can see exactly who looked at their records.
import { prisma } from "./prisma.js";
import { ACCOMMODATION_VIEWERS, redactAccommodation } from "./a42-acc-rules.js";
import { fail, mustBeRole, type Actor } from "./a42-kit.js";
export { redactAccommodation };
export async function logAccess(
  actor: Actor,
  subjectUserIds: string[],
  purpose: string,
  fields: string[],
) {
  const ids = [...new Set(subjectUserIds)].filter((id) => id !== actor.id).slice(0, 500);
  if (!ids.length) return 0;
  const full = (ACCOMMODATION_VIEWERS as readonly string[]).includes(actor.role);
  await prisma.a11yAccommodationAccess.createMany({
    data: ids.map((subjectUserId) => ({
      viewerId: actor.id,
      viewerRole: actor.role,
      subjectUserId,
      purpose: purpose.slice(0, 120),
      allowed: true,
      fields: (full
        ? fields
        : fields.filter(
            (f) => !["barrier", "reason", "notes", "decisionNote"].includes(f),
          )) as object,
    })),
  });
  return ids.length;
}
export const mayReadReasons = (role: string) =>
  (ACCOMMODATION_VIEWERS as readonly string[]).includes(role);
export async function whoSawMine(actor: Actor, limit = 100) {
  const rows = await prisma.a11yAccommodationAccess.findMany({
    where: { subjectUserId: actor.id },
    orderBy: { at: "desc" },
    take: Math.min(limit, 500),
  });
  return rows.map((r) => ({ at: r.at, role: r.viewerRole, purpose: r.purpose, fields: r.fields }));
}
export async function accessLog(actor: Actor, subjectUserId?: string, limit = 200) {
  mustBeRole(
    actor,
    ["SUPER_ADMIN", "PRINCIPAL", "AUDITOR"],
    "The access log is for the principal, the auditor and administrators.",
  );
  return prisma.a11yAccommodationAccess.findMany({
    where: subjectUserId ? { subjectUserId } : {},
    orderBy: { at: "desc" },
    take: Math.min(limit, 1000),
  });
}
export async function summary(actor: Actor, days = 30) {
  mustBeRole(actor, ["SUPER_ADMIN", "PRINCIPAL", "AUDITOR"], "Not allowed.");
  const since = new Date(Date.now() - days * 86_400_000);
  const rows = await prisma.a11yAccommodationAccess.findMany({
    where: { at: { gte: since } },
    select: { viewerId: true, viewerRole: true, subjectUserId: true },
    take: 20_000,
  });
  const by = new Map<string, number>();
  for (const r of rows)
    by.set(`${r.viewerId}|${r.viewerRole}`, (by.get(`${r.viewerId}|${r.viewerRole}`) ?? 0) + 1);
  return {
    days,
    reads: rows.length,
    viewers: by.size,
    heaviestViewers: [...by]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([k, n]) => ({ viewerId: k.split("|")[0], role: k.split("|")[1], reads: n })),
  };
}
/** Used by the existing accommodation list so staff reads are logged and the reason fields are hidden. */
export async function guardRows<T extends { studentUserId: string }>(
  actor: Actor,
  rows: T[],
  purpose: string,
) {
  await logAccess(
    actor,
    rows.map((r) => r.studentUserId),
    purpose,
    ["extraTimeMinutes", "notes"],
  );
  return rows.map(
    (r) =>
      redactAccommodation(
        actor.role,
        r.studentUserId === actor.id,
        r as unknown as Record<string, unknown>,
      ) as unknown as T,
  );
}
export const refuseIfNotSupport = (actor: Actor) => {
  if (!mayReadReasons(actor.role))
    fail(403, "Reasons for accommodations are only visible to the support office.");
};
