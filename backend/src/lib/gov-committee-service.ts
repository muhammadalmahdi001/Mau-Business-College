// B2 BRD-015 (committees and members) and BRD-018 (attendance and quorum).
import { prisma } from "./prisma.js";
import { audit, dayStartUtc, fail, notify, people, nameOf, type Actor } from "./gov-common.js";
import {
  attendanceProblem,
  committeeProblem,
  memberProblem,
  quorum,
  repeatedAbsence,
} from "./gov-board-rules.js";

const current = { OR: [{ endDate: null }, { endDate: { gt: new Date() } }] };

export async function createCommittee(
  actor: Actor,
  i: {
    name: string;
    purpose: string;
    responsibilities: string[];
    meetingLabel?: string;
    quorumPercent: number;
  },
) {
  const bad = committeeProblem(i);
  if (bad) fail(400, bad);
  if (await prisma.govCommittee.findUnique({ where: { name: i.name.trim() } }))
    fail(409, "A committee with this name already exists.");
  const c = await prisma.govCommittee.create({
    data: {
      name: i.name.trim(),
      purpose: i.purpose.trim(),
      responsibilities: i.responsibilities,
      meetingLabel: i.meetingLabel ?? null,
      quorumPercent: i.quorumPercent,
      createdById: actor.id,
    },
  });
  await audit(actor, "COMMITTEE_CREATE", "GovCommittee", c.id, { name: c.name });
  return c;
}

export async function committees() {
  const rows = await prisma.govCommittee.findMany({
    where: { active: true },
    include: { members: true },
    orderBy: { name: "asc" },
  });
  const who = await people(rows.flatMap((c) => c.members.map((m) => m.userId)));
  const now = new Date();
  return rows.map((c) => {
    const live = c.members.filter((m) => !m.endDate || m.endDate > now);
    return {
      id: c.id,
      name: c.name,
      purpose: c.purpose,
      responsibilities: c.responsibilities as string[],
      meetingLabel: c.meetingLabel,
      quorumPercent: c.quorumPercent,
      chair: nameOf(who, live.find((m) => m.role === "chair")?.userId),
      secretary: nameOf(who, live.find((m) => m.role === "secretary")?.userId),
      members: live.map((m) => ({
        id: m.id,
        userId: m.userId,
        name: nameOf(who, m.userId),
        role: m.role,
        startDate: m.startDate,
        endDate: m.endDate,
      })),
    };
  });
}

export async function addMember(
  actor: Actor,
  committeeId: string,
  i: { userId: string; role: string; startDate: string; endDate?: string | null },
) {
  const c = await prisma.govCommittee.findUnique({
    where: { id: committeeId },
    include: { members: { where: current } },
  });
  if (!c) fail(404, "Committee not found.");
  if (!(await prisma.user.findUnique({ where: { id: i.userId }, select: { id: true } })))
    fail(404, "Person not found.");
  const start = dayStartUtc(new Date(i.startDate));
  const end = i.endDate ? dayStartUtc(new Date(i.endDate)) : null;
  const bad = memberProblem({
    role: i.role,
    start,
    end,
    alreadyMember: c.members.some((m) => m.userId === i.userId),
    chairExists: c.members.some((m) => m.role === "chair"),
    secretaryExists: c.members.some((m) => m.role === "secretary"),
  });
  if (bad) fail(409, bad);
  const m = await prisma.govCommitteeMember.create({
    data: {
      committeeId,
      userId: i.userId,
      role: i.role,
      startDate: start,
      endDate: end,
      addedById: actor.id,
    },
  });
  await notify([i.userId], `You joined ${c.name}`, `Role: ${i.role}.`);
  await audit(actor, "COMMITTEE_MEMBER_ADD", "GovCommittee", committeeId, {
    userId: i.userId,
    role: i.role,
  });
  return m;
}

export async function endMembership(actor: Actor, memberId: string, endDate: string) {
  const m = await prisma.govCommitteeMember.findUnique({ where: { id: memberId } });
  if (!m) fail(404, "Membership not found.");
  const end = dayStartUtc(new Date(endDate));
  if (end.getTime() <= m.startDate.getTime())
    fail(400, "The end date must be after the start date.");
  await prisma.govCommitteeMember.update({ where: { id: memberId }, data: { endDate: end } });
  await audit(actor, "COMMITTEE_MEMBER_END", "GovCommitteeMember", memberId, {});
  return { ok: true };
}

export async function myCommittees(userId: string) {
  const rows = await prisma.govCommitteeMember.findMany({
    where: { userId, ...current },
    select: { committeeId: true, role: true },
  });
  const cs = await prisma.govCommittee.findMany({
    where: { id: { in: rows.map((r) => r.committeeId) } },
  });
  return rows.map((r) => ({
    committeeId: r.committeeId,
    role: r.role,
    name: cs.find((c) => c.id === r.committeeId)?.name ?? "",
    responsibilities: (cs.find((c) => c.id === r.committeeId)?.responsibilities as string[]) ?? [],
  }));
}

export async function meetingsFor(committeeId: string) {
  const c = await prisma.govCommittee.findUnique({ where: { id: committeeId } });
  if (!c) fail(404, "Committee not found.");
  if (!c.meetingLabel) return [];
  const rows = await prisma.meeting.findMany({
    where: { committee: c.meetingLabel },
    orderBy: { scheduledAt: "desc" },
    take: 30,
  });
  const att = await prisma.govAttendance.groupBy({
    by: ["meetingId", "status"],
    where: { meetingId: { in: rows.map((r) => r.id) } },
    _count: { _all: true },
  });
  return rows.map((m) => ({
    id: m.id,
    title: m.title,
    scheduledAt: m.scheduledAt,
    status: m.status,
    hasMinutes: !!m.minutesText,
    recorded: att.filter((a) => a.meetingId === m.id).reduce((n, a) => n + a._count._all, 0),
  }));
}

export async function attendanceSheet(committeeId: string, meetingId: string) {
  const c = await prisma.govCommittee.findUnique({
    where: { id: committeeId },
    include: { members: { where: current } },
  });
  const m = await prisma.meeting.findUnique({ where: { id: meetingId } });
  if (!c || !m) fail(404, "Committee or meeting not found.");
  const rows = await prisma.govAttendance.findMany({ where: { meetingId } });
  const who = await people(c.members.map((x) => x.userId));
  const byUser = new Map(rows.map((r) => [r.userId, r]));
  const present = rows.filter((r) => r.status === "present").length;
  return {
    meeting: { id: m.id, title: m.title, scheduledAt: m.scheduledAt, status: m.status },
    quorum: quorum(c.members.length, present, c.quorumPercent),
    members: c.members.map((x) => ({
      userId: x.userId,
      name: nameOf(who, x.userId),
      role: x.role,
      status: byUser.get(x.userId)?.status ?? null,
      arrivedLate: byUser.get(x.userId)?.arrivedLate ?? false,
      note: byUser.get(x.userId)?.note ?? null,
    })),
  };
}

export async function recordAttendance(
  actor: Actor,
  committeeId: string,
  meetingId: string,
  entries: { userId: string; status: string; arrivedLate?: boolean; note?: string }[],
) {
  const c = await prisma.govCommittee.findUnique({
    where: { id: committeeId },
    include: { members: { where: current } },
  });
  const m = await prisma.meeting.findUnique({ where: { id: meetingId } });
  if (!c || !m) fail(404, "Committee or meeting not found.");
  const bad = attendanceProblem({
    meetingStatus: m.status,
    entries,
    memberIds: c.members.map((x) => x.userId),
  });
  if (bad) fail(400, bad);
  for (const e of entries) {
    await prisma.govAttendance.upsert({
      where: { meetingId_userId: { meetingId, userId: e.userId } },
      create: {
        meetingId,
        userId: e.userId,
        status: e.status,
        arrivedLate: !!e.arrivedLate,
        note: e.note ?? null,
        recordedById: actor.id,
      },
      update: {
        status: e.status,
        arrivedLate: !!e.arrivedLate,
        note: e.note ?? null,
        recordedById: actor.id,
      },
    });
  }
  await audit(actor, "ATTENDANCE_RECORD", "Meeting", meetingId, { count: entries.length });
  const sheet = await attendanceSheet(committeeId, meetingId);
  return sheet.quorum;
}

/** Members absent without apology at their last three meetings. */
export async function absenceWatch(committeeId: string) {
  const c = await prisma.govCommittee.findUnique({ where: { id: committeeId } });
  if (!c?.meetingLabel) return [];
  const meetings = await prisma.meeting.findMany({
    where: { committee: c.meetingLabel, status: "held" },
    orderBy: { scheduledAt: "desc" },
    take: 6,
  });
  const att = await prisma.govAttendance.findMany({
    where: { meetingId: { in: meetings.map((m) => m.id) } },
  });
  const history = meetings.map((m) =>
    att.filter((a) => a.meetingId === m.id).map((a) => ({ userId: a.userId, status: a.status })),
  );
  const ids = repeatedAbsence(history);
  const who = await people(ids);
  return ids.map((id) => ({ userId: id, name: nameOf(who, id) }));
}
