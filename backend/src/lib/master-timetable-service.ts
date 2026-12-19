// A34 CAL020 — master timetable integration: the institution's whole weekly timetable (every course's class slots with its trainer) as one grid, with double-booked trainers flagged and the academic calendar beside it; personal calendars draw their class events from the same table.
import { prisma } from "./prisma.js";
import { timetableClashes, weeklyGrid, type MasterEntry } from "./a34-cal-rules.js";
import { fail } from "./a34-kit.js";

const VIEW = [
  "SUPER_ADMIN",
  "REGISTRAR",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
  "EXAMINATION_OFFICER",
  "QA_OFFICER",
];
export async function masterTimetable(
  actor: { id: string; role: string },
  filter: { programmeId?: string; trainerUserId?: string } = {},
) {
  if (!VIEW.includes(actor.role)) fail(403, "You can't see the master timetable.");
  const rows = await prisma.timetableEntry.findMany({
    include: {
      course: {
        select: {
          id: true,
          title: true,
          archivedAt: true,
          trainer: { select: { userId: true, user: { select: { email: true } } } },
          unit: { select: { programmeId: true } },
        },
      },
    },
    take: 3000,
  });
  const entries: MasterEntry[] = rows
    .filter(
      (r) =>
        !r.course.archivedAt &&
        (!filter.programmeId || r.course.unit.programmeId === filter.programmeId) &&
        (!filter.trainerUserId || r.course.trainer?.userId === filter.trainerUserId),
    )
    .map((r) => ({
      id: r.id,
      courseId: r.courseId,
      courseTitle: r.course.title,
      trainerUserId: r.course.trainer?.userId ?? null,
      trainerName: r.course.trainer?.user.email ?? null,
      dayOfWeek: r.dayOfWeek,
      startTime: r.startTime,
      endTime: r.endTime,
      mode: r.mode,
    }));
  const clashes = timetableClashes(entries);
  const byId = new Map(entries.map((e) => [e.id, e]));
  const academic = await prisma.academicCalendarEvent.findMany({
    where: { endDate: { gte: new Date() } },
    orderBy: { startDate: "asc" },
    take: 30,
  });
  return {
    entries: entries.length,
    week: weeklyGrid(entries),
    clashes: clashes.map((c) => ({
      ...c,
      first: byId.get(c.a)?.courseTitle,
      second: byId.get(c.b)?.courseTitle,
    })),
    academic: academic.map((a) => ({
      title: a.title,
      type: a.type,
      startDate: a.startDate,
      endDate: a.endDate,
    })),
  };
}
export async function trainerLoad(actor: { id: string; role: string }) {
  const m = await masterTimetable(actor);
  const byTrainer = new Map<string, number>();
  for (const d of m.week)
    for (const e of d.entries)
      if (e.trainerUserId) {
        const [sh, sm] = e.startTime.split(":").map(Number),
          [eh, em] = e.endTime.split(":").map(Number);
        byTrainer.set(
          e.trainerUserId,
          (byTrainer.get(e.trainerUserId) ?? 0) + (eh * 60 + em - sh * 60 - sm) / 60,
        );
      }
  return [...byTrainer]
    .map(([trainerUserId, hoursPerWeek]) => ({
      trainerUserId,
      hoursPerWeek: Math.round(hoursPerWeek * 10) / 10,
    }))
    .sort((a, b) => b.hoursPerWeek - a.hoursPerWeek);
}
