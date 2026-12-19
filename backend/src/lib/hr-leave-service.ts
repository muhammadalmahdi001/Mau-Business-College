// B2 HRM-013 — staff leave: request, balances, approval, team calendar.
import { prisma } from "./prisma.js";
import { assertBusinessRecordAccess } from "./business-record-gate-service.js";
import { audit, dayStart, fail, notify, people, nameOf, type Actor } from "./hr-common.js";
import {
  awayOn,
  balance,
  cancelProblem,
  countDays,
  decisionProblem,
  isCalendarLeave,
  LEAVE_TYPES,
  requestProblem,
} from "./hr-leave-rules.js";

const holidaysBetween = async (a: Date, b: Date) =>
  (await prisma.hrHoliday.findMany({ where: { date: { gte: a, lte: b } } })).map((h) => h.date);

export async function myBalances(userId: string, now = new Date()) {
  const year = now.getUTCFullYear();
  const used = await prisma.hrLeaveRequest.findMany({
    where: {
      userId,
      startDate: { gte: new Date(Date.UTC(year, 0, 1)), lt: new Date(Date.UTC(year + 1, 0, 1)) },
    },
    select: { leaveType: true, days: true, status: true, startDate: true },
  });
  return Object.keys(LEAVE_TYPES).map((t) => balance(t, used, year));
}

export async function request(
  actor: Actor,
  i: {
    leaveType: string;
    startDate: string;
    endDate: string;
    reason?: string;
    coverUserId?: string;
  },
) {
  const start = dayStart(new Date(i.startDate));
  const end = dayStart(new Date(i.endDate));
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) fail(400, "Enter valid dates.");
  const days =
    end >= start
      ? countDays(start, end, await holidaysBetween(start, end), isCalendarLeave(i.leaveType))
      : 0;
  const overlaps =
    (await prisma.hrLeaveRequest.count({
      where: {
        userId: actor.id,
        status: { in: ["pending", "approved"] },
        startDate: { lte: end },
        endDate: { gte: start },
      },
    })) > 0;
  const bal = (await myBalances(actor.id, start)).find((b) => b.type === i.leaveType);
  const bad = requestProblem({
    type: i.leaveType,
    start,
    end,
    days,
    remaining: bal?.remaining ?? null,
    reason: i.reason ?? "",
    overlaps,
    now: new Date(),
    coverUserId: i.coverUserId,
    selfId: actor.id,
  });
  if (bad) fail(400, bad);
  const r = await prisma.hrLeaveRequest.create({
    data: {
      userId: actor.id,
      leaveType: i.leaveType,
      startDate: start,
      endDate: end,
      days,
      reason: i.reason?.trim() || null,
      coverUserId: i.coverUserId ?? null,
    },
  });
  const hr = await prisma.user.findMany({
    where: { role: "HR_OFFICER", isActive: true },
    select: { id: true },
    take: 20,
  });
  await notify(
    hr.map((h) => h.id),
    "Leave request waiting",
    `${days} day${days === 1 ? "" : "s"} of ${LEAVE_TYPES[i.leaveType].label.toLowerCase()} from ${start.toDateString()}.`,
  );
  await notify(
    [i.coverUserId],
    "You were named as cover",
    `You are down to cover from ${start.toDateString()} to ${end.toDateString()}.`,
  );
  return r;
}

export async function mine(userId: string) {
  const rows = await prisma.hrLeaveRequest.findMany({
    where: { userId },
    orderBy: { startDate: "desc" },
    take: 100,
  });
  return {
    balances: await myBalances(userId),
    requests: rows.map((r) => ({
      id: r.id,
      type: LEAVE_TYPES[r.leaveType]?.label ?? r.leaveType,
      startDate: r.startDate,
      endDate: r.endDate,
      days: r.days,
      status: r.status,
      decisionNote: r.decisionNote,
      reason: r.reason,
    })),
  };
}

export async function cancelMine(actor: Actor, id: string) {
  const r = await prisma.hrLeaveRequest.findUnique({ where: { id } });
  if (!r || r.userId !== actor.id) fail(404, "Request not found.");
  const bad = cancelProblem(r.status, r.startDate, new Date());
  if (bad) fail(409, bad);
  await prisma.hrLeaveRequest.update({ where: { id }, data: { status: "cancelled" } });
  return { ok: true };
}

export async function queue(actor: Actor, status = "pending") {
  await assertBusinessRecordAccess(actor, "hr_leave_all");
  const rows = await prisma.hrLeaveRequest.findMany({
    where: { status },
    orderBy: { startDate: "asc" },
    take: 200,
  });
  const who = await people(rows.flatMap((r) => [r.userId, r.coverUserId, r.decidedById]));
  return rows.map((r) => ({
    id: r.id,
    who: nameOf(who, r.userId),
    type: LEAVE_TYPES[r.leaveType]?.label ?? r.leaveType,
    startDate: r.startDate,
    endDate: r.endDate,
    days: r.days,
    reason: r.reason,
    status: r.status,
    cover: nameOf(who, r.coverUserId),
    decidedBy: nameOf(who, r.decidedById),
    decisionNote: r.decisionNote,
  }));
}

export async function decide(actor: Actor, id: string, approve: boolean, note?: string) {
  await assertBusinessRecordAccess(actor, "hr_leave_all", { write: true });
  const r = await prisma.hrLeaveRequest.findUnique({ where: { id } });
  if (!r) fail(404, "Request not found.");
  const bad = decisionProblem({
    status: r.status,
    approve,
    note,
    deciderId: actor.id,
    requesterId: r.userId,
  });
  if (bad) fail(409, bad);
  if (approve) {
    const bal = (await myBalances(r.userId, r.startDate)).find((b) => b.type === r.leaveType);
    if (bal && bal.entitled !== null && bal.taken + r.days > bal.entitled)
      fail(409, "Approving this would take the staff member over their entitlement.");
  }
  await prisma.hrLeaveRequest.update({
    where: { id },
    data: {
      status: approve ? "approved" : "rejected",
      decidedById: actor.id,
      decidedAt: new Date(),
      decisionNote: note?.trim() || null,
    },
  });
  await notify(
    [r.userId],
    approve ? "Your leave was approved" : "Your leave was not approved",
    approve ? `${r.days} days from ${r.startDate.toDateString()}.` : note!.trim(),
  );
  await audit(actor, approve ? "LEAVE_APPROVE" : "LEAVE_REJECT", "HrLeaveRequest", id, {
    userId: r.userId,
    days: r.days,
  });
  return { ok: true };
}

export async function teamCalendar(actor: Actor, from: Date, days = 14) {
  await assertBusinessRecordAccess(actor, "hr_leave_all");
  const start = dayStart(from);
  const end = new Date(start.getTime() + (days - 1) * 86_400_000);
  const rows = await prisma.hrLeaveRequest.findMany({
    where: { status: "approved", startDate: { lte: end }, endDate: { gte: start } },
  });
  const who = await people(rows.map((r) => r.userId));
  const out = [];
  for (let n = 0; n < days; n += 1) {
    const d = new Date(start.getTime() + n * 86_400_000);
    out.push({
      day: d,
      away: awayOn(rows, d).map((r) => ({
        name: nameOf(who, r.userId),
        type: LEAVE_TYPES[r.leaveType]?.label ?? r.leaveType,
      })),
    });
  }
  return out;
}

export async function holidays(year: number) {
  return prisma.hrHoliday.findMany({
    where: {
      date: { gte: new Date(Date.UTC(year, 0, 1)), lt: new Date(Date.UTC(year + 1, 0, 1)) },
    },
    orderBy: { date: "asc" },
  });
}
export async function addHoliday(actor: Actor, dateIso: string, name: string) {
  await assertBusinessRecordAccess(actor, "hr_leave_all", { write: true });
  if (name.trim().length < 3) fail(400, "Name the holiday.");
  const date = dayStart(new Date(dateIso));
  if (Number.isNaN(date.getTime())) fail(400, "Enter a valid date.");
  return prisma.hrHoliday.upsert({
    where: { date },
    create: { date, name: name.trim() },
    update: { name: name.trim() },
  });
}
