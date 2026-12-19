// A43 LIVE029 — live-class calendar integration: a private subscribe-by-link ICS feed (token, rotate to revoke) with reminders and cancellations, per-class .ics download and an add-to-Google link; works for learners and trainers.
import { prisma } from "./prisma.js";
import { buildIcs, googleCalendarLink, type IcsEvent } from "./a43-live-rules.js";
import { mustJoin, enrolledUserIds } from "./a43-live-support.js";
import { sha, fail, type Actor } from "./a43-kit.js";
import { randomBytes } from "node:crypto";
export async function feedLink(actor: Actor, rotate = false) {
  const existing = await prisma.a43CalendarFeed.findUnique({ where: { userId: actor.id } });
  if (existing && !rotate)
    return {
      exists: true,
      message: "A feed already exists. Rotate it to get a new link (the old one stops working).",
    };
  const token = randomBytes(24).toString("base64url");
  if (existing)
    await prisma.a43CalendarFeed.update({
      where: { userId: actor.id },
      data: { tokenHash: sha(token), rotatedAt: new Date() },
    });
  else await prisma.a43CalendarFeed.create({ data: { userId: actor.id, tokenHash: sha(token) } });
  return {
    exists: false,
    path: `/api/registry-live43/calendar/feed/${token}.ics`,
    note: "Anyone with this link can see your class times. Rotate it if it leaks.",
  };
}
async function userCourseIds(userId: string): Promise<string[]> {
  const st = await prisma.student.findUnique({ where: { userId }, select: { id: true } });
  if (st)
    return [
      ...new Set(
        (
          await prisma.enrollment.findMany({
            where: { studentId: st.id, status: "in_progress", courseId: { not: null } },
            select: { courseId: true },
            take: 500,
          })
        ).map((e) => e.courseId!),
      ),
    ];
  const t = await prisma.trainer.findUnique({ where: { userId }, select: { id: true } });
  return t
    ? (
        await prisma.course.findMany({
          where: { trainerId: t.id },
          select: { id: true },
          take: 500,
        })
      ).map((c) => c.id)
    : [];
}
export async function eventsFor(
  userId: string,
  from = new Date(Date.now() - 7 * 86_400_000),
  to = new Date(Date.now() + 120 * 86_400_000),
): Promise<IcsEvent[]> {
  const courses = await userCourseIds(userId);
  const ss = await prisma.liveClassSession.findMany({
    where: {
      OR: [{ courseId: { in: courses } }, { hostUserId: userId }],
      scheduledAt: { gte: from, lte: to },
    },
    orderBy: { scheduledAt: "asc" },
    take: 500,
  });
  return ss.map((s) => ({
    uid: s.id,
    title: s.title,
    start: s.scheduledAt,
    minutes: s.durationMinutes,
    description: s.description ?? undefined,
    url: s.externalUrl ?? undefined,
    cancelled: String(s.status) === "CANCELLED",
    location: "Online (MAU Business College live class)",
  }));
}
export async function icsByToken(token: string) {
  const f = await prisma.a43CalendarFeed.findFirst({ where: { tokenHash: sha(token) } });
  if (!f) return fail(404, "This calendar link is not valid.");
  return buildIcs(await eventsFor(f.userId), "MAU Business College live classes");
}
export async function icsForSession(actor: Actor, sessionId: string) {
  const s = await mustJoin(actor, sessionId);
  return buildIcs(
    [
      {
        uid: s.id,
        title: s.title,
        start: s.scheduledAt,
        minutes: s.durationMinutes,
        url: s.externalUrl ?? undefined,
        cancelled: s.status === "CANCELLED",
        location: "Online (MAU Business College live class)",
      },
    ],
    s.title,
  );
}
export async function addLinks(actor: Actor, sessionId: string) {
  const s = await mustJoin(actor, sessionId);
  const e: IcsEvent = {
    uid: s.id,
    title: s.title,
    start: s.scheduledAt,
    minutes: s.durationMinutes,
    description: s.courseTitle,
  };
  return {
    google: googleCalendarLink(e),
    icsPath: `/api/registry-live43/calendar/sessions/${s.id}.ics`,
  };
}
void enrolledUserIds;
