// A34 CAL006 — live-class event display: live classes as calendar events for learners and trainers with a join state (joinable 10 minutes early, live now, ended, cancelled) and the room link only when joinable.
import { prisma } from "./prisma.js";
import { joinState } from "./live-class-calendar-service.js";
import { myCourses } from "./a34-kit.js";
import { listAssignedClasses } from "./assigned-class-listing-service.js";

export async function liveClassEvents(userId: string, role: string, from: Date, to: Date) {
  const courses =
    role === "STUDENT"
      ? (await myCourses(userId)).courses
      : [
          ...Object.values(await listAssignedClasses(userId, from))
            .filter(Array.isArray)
            .flat(),
        ]
          .filter((c: unknown) => (c as { courseId?: string }).courseId)
          .map((c) => ({
            courseId: (c as { courseId: string }).courseId,
            title: (c as { title: string }).title,
          }));
  const ids = [...new Set(courses.map((c) => c.courseId))];
  const title = new Map(courses.map((c) => [c.courseId, c.title]));
  const rows = await prisma.liveClassSession.findMany({
    where: {
      courseId: { in: ids },
      scheduledAt: { gte: new Date(from.getTime() - 3 * 3_600_000), lte: to },
    },
    orderBy: { scheduledAt: "asc" },
    take: 400,
  });
  return rows.map((r) => {
    const state = joinState(r, new Date());
    return {
      uid: `live-${r.id}`,
      kind: "live_class" as const,
      title: `${r.title}${state === "cancelled" ? " (cancelled)" : ""}`,
      courseTitle: title.get(r.courseId) ?? "",
      startsAt: r.scheduledAt,
      endsAt: new Date(r.scheduledAt.getTime() + r.durationMinutes * 60_000),
      allDay: false,
      detail: state,
      joinState: state,
      source: "live_class",
      cancelled: state === "cancelled",
      location:
        state === "joinable" || state === "live"
          ? ((r as { roomUrl?: string | null }).roomUrl ?? "In-portal classroom")
          : null,
    };
  });
}
