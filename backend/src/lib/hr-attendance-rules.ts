// B2 HRM-014 — staff attendance. Pure.
export const WORK_START_HOUR = 8; // 08:00 local (Nairobi, UTC+3) => 05:00 UTC
export const LATE_GRACE_MIN = 15;
export const NAIROBI_OFFSET_H = 3;

export function lateBy(clockIn: Date): number {
  const local = new Date(clockIn.getTime() + NAIROBI_OFFSET_H * 3_600_000);
  const mins = local.getUTCHours() * 60 + local.getUTCMinutes() - WORK_START_HOUR * 60;
  return Math.max(0, mins);
}
export const statusForClockIn = (clockIn: Date): "present" | "late" =>
  lateBy(clockIn) > LATE_GRACE_MIN ? "late" : "present";

export function clockInProblem(i: {
  existingClockIn: Date | null;
  onLeave: boolean;
  isHoliday: boolean;
  isWeekend: boolean;
}): string | null {
  if (i.existingClockIn) return "You have already clocked in today.";
  if (i.onLeave) return "You are on approved leave today.";
  if (i.isHoliday) return "Today is a public holiday.";
  if (i.isWeekend) return "Today is a weekend.";
  return null;
}
export function clockOutProblem(i: {
  clockIn: Date | null;
  clockOut: Date | null;
  now: Date;
}): string | null {
  if (!i.clockIn) return "You have not clocked in today.";
  if (i.clockOut) return "You have already clocked out today.";
  if (i.now.getTime() <= i.clockIn.getTime()) return "The time is before you clocked in.";
  return null;
}
export const hoursWorked = (a: Date | null, b: Date | null) =>
  a && b && b > a ? Math.round(((b.getTime() - a.getTime()) / 3_600_000) * 10) / 10 : null;

export function correctionProblem(i: {
  status: string;
  clockIn: Date | null;
  clockOut: Date | null;
  reason: string;
  day: Date;
  now: Date;
}): string | null {
  if (!["present", "late", "absent", "leave", "holiday"].includes(i.status))
    return "Choose a valid status.";
  if (i.reason.trim().length < 5) return "Say why the record is being corrected.";
  if (i.day.getTime() > i.now.getTime()) return "You cannot record attendance for a future day.";
  if (i.clockIn && i.clockOut && i.clockOut <= i.clockIn)
    return "Clock-out must be after clock-in.";
  if (
    (i.status === "absent" || i.status === "leave" || i.status === "holiday") &&
    (i.clockIn || i.clockOut)
  )
    return `A day marked ${i.status} cannot have clock times.`;
  return null;
}

export type Entry = { userId: string; status: string; clockIn: Date | null; clockOut: Date | null };
export function summarise(entries: Entry[], workingDays: number) {
  const present = entries.filter((e) => e.status === "present" || e.status === "late").length;
  const late = entries.filter((e) => e.status === "late").length;
  const absent = entries.filter((e) => e.status === "absent").length;
  const hours = entries.reduce((a, e) => a + (hoursWorked(e.clockIn, e.clockOut) ?? 0), 0);
  return {
    present,
    late,
    absent,
    leave: entries.filter((e) => e.status === "leave").length,
    workingDays,
    rate: workingDays > 0 ? Math.round((present / workingDays) * 100) : 0,
    hours: Math.round(hours * 10) / 10,
  };
}
