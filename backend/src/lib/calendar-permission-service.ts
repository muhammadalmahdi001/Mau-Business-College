// A34 CAL025 — calendar access permissions: nobody sees another person's calendar unless its owner shares it — "busy" shows times only (titles, places and notes withheld), "full" shows everything; sharing can expire and be revoked, and every view by someone else is audited.
import { prisma } from "./prisma.js";
import { redactFor, shareActive, shareProblem, viewerAccess } from "./a34-cal-rules.js";
import { audit, fail, notify } from "./a34-kit.js";
import { unifiedEvents } from "./learning-calendar-service.js";

export async function shareCalendar(
  ownerId: string,
  input: { viewerUserId: string; level: string; expiresAt?: Date | null },
) {
  const viewer = await prisma.user.findUnique({
    where: { id: input.viewerUserId },
    select: { id: true },
  });
  const existing = (
    await prisma.calendarShare.findMany({
      where: { ownerUserId: ownerId, viewerUserId: input.viewerUserId, revokedAt: null },
    })
  ).some((s) => shareActive(s, new Date()));
  const bad = shareProblem({
    level: input.level,
    ownerId,
    viewerId: input.viewerUserId,
    viewerExists: !!viewer,
    existing,
    expiresAt: input.expiresAt ?? null,
    now: new Date(),
  });
  if (bad) fail(409, bad);
  const row = await prisma.calendarShare.create({
    data: {
      ownerUserId: ownerId,
      viewerUserId: input.viewerUserId,
      level: input.level,
      expiresAt: input.expiresAt ?? null,
    },
  });
  await notify(
    input.viewerUserId,
    "A calendar was shared with you",
    input.level === "busy" ? "You can see when they are busy." : "You can see their full calendar.",
  );
  await audit(ownerId, "CALENDAR_SHARED", "CalendarShare", row.id, {
    viewer: input.viewerUserId,
    level: input.level,
  });
  return row;
}
export async function revokeShare(ownerId: string, shareId: string) {
  const s = await prisma.calendarShare.findUnique({ where: { id: shareId } });
  if (!s || s.ownerUserId !== ownerId || s.revokedAt) return fail(404, "Share not found.");
  const row = await prisma.calendarShare.update({
    where: { id: shareId },
    data: { revokedAt: new Date() },
  });
  await audit(ownerId, "CALENDAR_SHARE_REVOKED", "CalendarShare", shareId);
  return row;
}
export async function mySharing(userId: string) {
  const now = new Date();
  const out = await prisma.calendarShare.findMany({
    where: { ownerUserId: userId, revokedAt: null },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  const inn = await prisma.calendarShare.findMany({
    where: { viewerUserId: userId, revokedAt: null },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  return {
    sharedByMe: out.filter((s) => shareActive(s, now)),
    sharedWithMe: inn
      .filter((s) => shareActive(s, now))
      .map((s) => ({
        id: s.id,
        ownerUserId: s.ownerUserId,
        level: s.level,
        expiresAt: s.expiresAt,
      })),
  };
}
export async function viewCalendarOf(
  viewerId: string,
  viewerRole: string,
  ownerId: string,
  from = new Date(),
  days = 14,
) {
  const shares =
    viewerId === ownerId
      ? []
      : await prisma.calendarShare.findMany({
          where: { ownerUserId: ownerId, viewerUserId: viewerId, revokedAt: null },
        });
  const share = shares.find((s) => shareActive(s, new Date())) ?? null;
  const level = viewerAccess({ viewerId, viewerRole, ownerId, share });
  if (!level) return fail(403, "This calendar hasn't been shared with you.");
  const owner = await prisma.user.findUnique({
    where: { id: ownerId },
    select: { id: true, role: true },
  });
  if (!owner) return fail(404, "Person not found.");
  const events = await unifiedEvents(ownerId, owner.role, from, Math.min(60, days));
  if (level !== "owner") await audit(viewerId, "CALENDAR_VIEWED", "User", ownerId, { level });
  return {
    ownerUserId: ownerId,
    access: level,
    events: events.map((e) => redactFor(level, e as never)),
  };
}
