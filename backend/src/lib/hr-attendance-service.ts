// B2 HRM-014 — staff clock-in/out, HR corrections and attendance summaries.
import { prisma } from "./prisma.js";
import { assertBusinessRecordAccess } from "./business-record-gate-service.js";
import { audit, dayStart, fail, people, nameOf, type Actor } from "./hr-common.js";
import {
  clockInProblem,
  clockOutProblem,
  correctionProblem,
  hoursWorked,
  lateBy,
  statusForClockIn,
  summarise,
} from "./hr-attendance-rules.js";
import { countDays } from "./hr-leave-rules.js";

export async function today(userId: string, now = new Date()) {
  const day = dayStart(now);
  const e = await prisma.hrAttendanceEntry.findUnique({ where: { userId_day: { userId, day } } });
  const onLeave =
    (await prisma.hrLeaveRequest.count({
      where: { userId, status: "approved", startDate: { lte: day }, endDate: { gte: day } },
    })) > 0;
  const isHoliday = (await prisma.hrHoliday.count({ where: { date: day } })) > 0;
  const dow = day.getUTCDay();
  return {
    day,
    entry: e
      ? {
          clockIn: e.clockIn,
          clockOut: e.clockOut,
          status: e.status,
          hours: hoursWorked(e.clockIn, e.clockOut),
          lateByMinutes: e.clockIn ? lateBy(e.clockIn) : 0,
        }
      : null,
    onLeave,
    isHoliday,
    isWeekend: dow === 0 || dow === 6,
  };
}

export async function clockIn(actor: Actor, now = new Date()) {
  const t = await today(actor.id, now);
  const bad = clockInProblem({
    existingClockIn: t.entry?.clockIn ?? null,
    onLeave: t.onLeave,
    isHoliday: t.isHoliday,
    isWeekend: t.isWeekend,
  });
  if (bad) fail(409, bad);
  const status = statusForClockIn(now);
  await prisma.hrAttendanceEntry.upsert({
    where: { userId_day: { userId: actor.id, day: t.day } },
    create: { userId: actor.id, day: t.day, clockIn: now, status },
    update: { clockIn: now, status },
  });
  return { status, lateByMinutes: lateBy(now) };
}

export async function clockOut(actor: Actor, now = new Date()) {
  const t = await today(actor.id, now);
  const bad = clockOutProblem({
    clockIn: t.entry?.clockIn ?? null,
    clockOut: t.entry?.clockOut ?? null,
    now,
  });
  if (bad) fail(409, bad);
  await prisma.hrAttendanceEntry.update({
    where: { userId_day: { userId: actor.id, day: t.day } },
    data: { clockOut: now },
  });
  return { hours: hoursWorked(t.entry!.clockIn, now) };
}

export async function myMonth(userId: string, year: number, month: number) {
  const from = new Date(Date.UTC(year, month - 1, 1));
  const to = new Date(Date.UTC(year, month, 0));
  const [entries, holidays] = await Promise.all([
    prisma.hrAttendanceEntry.findMany({
      where: { userId, day: { gte: from, lte: to } },
      orderBy: { day: "asc" },
    }),
    prisma.hrHoliday.findMany({ where: { date: { gte: from, lte: to } } }),
  ]);
  const working = countDays(
    from,
    to > dayStart(new Date()) ? dayStart(new Date()) : to,
    holidays.map((h) => h.date),
  );
  return {
    entries: entries.map((e) => ({
      day: e.day,
      status: e.status,
      clockIn: e.clockIn,
      clockOut: e.clockOut,
      hours: hoursWorked(e.clockIn, e.clockOut),
      note: e.note,
      method: e.method,
    })),
    summary: summarise(entries, working),
  };
}

export async function register(actor: Actor, day: Date) {
  await assertBusinessRecordAccess(actor, "hr_leave_all");
  const d = dayStart(day);
  const staff = await prisma.user.findMany({
    where: {
      isActive: true,
      role: { notIn: ["STUDENT", "APPLICANT", "ALUMNUS", "EMPLOYER", "OBSERVER"] },
    },
    select: { id: true },
    take: 500,
  });
  const [entries, leave] = await Promise.all([
    prisma.hrAttendanceEntry.findMany({ where: { day: d } }),
    prisma.hrLeaveRequest.findMany({
      where: { status: "approved", startDate: { lte: d }, endDate: { gte: d } },
      select: { userId: true },
    }),
  ]);
  const who = await people(staff.map((s) => s.id));
  const e = new Map(entries.map((x) => [x.userId, x]));
  const l = new Set(leave.map((x) => x.userId));
  return staff
    .map((s) => {
      const row = e.get(s.id);
      return {
        userId: s.id,
        name: nameOf(who, s.id),
        role: who.get(s.id)?.role ?? "",
        status: row?.status ?? (l.has(s.id) ? "leave" : "not_recorded"),
        clockIn: row?.clockIn ?? null,
        clockOut: row?.clockOut ?? null,
        hours: row ? hoursWorked(row.clockIn, row.clockOut) : null,
        note: row?.note ?? null,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function correct(
  actor: Actor,
  userId: string,
  dayIso: string,
  i: { status: string; clockIn?: string | null; clockOut?: string | null; reason: string },
) {
  await assertBusinessRecordAccess(actor, "hr_leave_all", { write: true });
  const day = dayStart(new Date(dayIso));
  const ci = i.clockIn ? new Date(i.clockIn) : null;
  const co = i.clockOut ? new Date(i.clockOut) : null;
  const bad = correctionProblem({
    status: i.status,
    clockIn: ci,
    clockOut: co,
    reason: i.reason,
    day,
    now: new Date(),
  });
  if (bad) fail(400, bad);
  const data = {
    status: i.status,
    clockIn: ci,
    clockOut: co,
    method: "hr_entry",
    note: i.reason.trim(),
    editedById: actor.id,
  };
  await prisma.hrAttendanceEntry.upsert({
    where: { userId_day: { userId, day } },
    create: { userId, day, ...data },
    update: data,
  });
  await audit(
    actor,
    "ATTENDANCE_CORRECT",
    "HrAttendanceEntry",
    `${userId}:${day.toISOString().slice(0, 10)}`,
    { status: i.status, reason: i.reason },
  );
  return { ok: true };
}

export async function monthlyReport(actor: Actor, year: number, month: number) {
  await assertBusinessRecordAccess(actor, "hr_leave_all");
  const from = new Date(Date.UTC(year, month - 1, 1));
  const to = new Date(Date.UTC(year, month, 0));
  const [entries, holidays] = await Promise.all([
    prisma.hrAttendanceEntry.findMany({ where: { day: { gte: from, lte: to } } }),
    prisma.hrHoliday.findMany({ where: { date: { gte: from, lte: to } } }),
  ]);
  const working = countDays(
    from,
    to > dayStart(new Date()) ? dayStart(new Date()) : to,
    holidays.map((h) => h.date),
  );
  const ids = [...new Set(entries.map((e) => e.userId))];
  const who = await people(ids);
  return {
    workingDays: working,
    rows: ids
      .map((id) => ({
        userId: id,
        name: nameOf(who, id),
        ...summarise(
          entries.filter((e) => e.userId === id),
          working,
        ),
      }))
      .sort((a, b) => b.late - a.late),
  };
}
