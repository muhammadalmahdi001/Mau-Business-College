// A33 EXM002 — schedule an exam sitting: venue, window and section, with venue/candidate clash and capacity checks; moves are logged and candidates told. Writes Assessment.scheduledAt so every existing exam path (take, window, calendar) follows.
import { prisma } from "./prisma.js";
import {
  candidateClashes,
  rescheduleProblem,
  scheduleProblem,
  slotEnd,
  venueClash,
} from "./a33-exam-rules.js";
import { audit, fail, notify } from "./a33-kit.js";
import { syncRegistrations } from "./exam-registration-sync-service.js";

async function checks(
  assessmentId: string,
  startsAt: Date,
  venue: string,
  capacity: number | null,
) {
  const a = await prisma.assessment.findUnique({
    where: { id: assessmentId },
    select: { id: true, title: true, durationMinutes: true },
  });
  if (!a) return fail(404, "Assessment not found.");
  await syncRegistrations(assessmentId, null);
  const regs = await prisma.examRegistration.findMany({
    where: { assessmentId, status: { in: ["registered", "ineligible"] } },
    select: { studentId: true },
  });
  const bad = scheduleProblem(
    { startsAt, durationMinutes: a.durationMinutes, venue, capacity, candidates: regs.length },
    new Date(),
  );
  if (bad) fail(400, bad);
  const slot = { startsAt, endsAt: slotEnd(startsAt, a.durationMinutes!), venue };
  const near = await prisma.examScheduleSlot.findMany({
    where: {
      assessmentId: { not: assessmentId },
      status: "scheduled",
      startsAt: { lt: slot.endsAt },
      endsAt: { gt: slot.startsAt },
    },
    select: { assessmentId: true, startsAt: true, endsAt: true, venue: true },
  });
  const v = venueClash(slot, near);
  if (v)
    fail(
      409,
      `${venue} is already booked ${v.startsAt.toISOString().slice(11, 16)}–${v.endsAt.toISOString().slice(11, 16)} that day.`,
    );
  const sameCandidates = near.length
    ? await prisma.examRegistration.findMany({
        where: {
          assessmentId: { in: near.map((n) => n.assessmentId) },
          studentId: { in: regs.map((r) => r.studentId) },
          status: "registered",
        },
        select: { assessmentId: true },
      })
    : [];
  const clashing = candidateClashes(
    slot,
    near.filter((n) => sameCandidates.some((c) => c.assessmentId === n.assessmentId)),
  );
  if (clashing.length)
    fail(
      409,
      `Some candidates already sit another exam at that time (${[...new Set(clashing)].length} clashing paper(s)).`,
    );
  return { a, slot, regs };
}
export async function scheduleExam(
  input: {
    assessmentId: string;
    startsAt: Date;
    venue: string;
    section?: string | null;
    capacity?: number | null;
  },
  actorId: string,
) {
  if (
    await prisma.examScheduleSlot.findUnique({
      where: { assessmentId: input.assessmentId },
      select: { id: true },
    })
  )
    fail(409, "This exam is already scheduled; reschedule it instead.");
  const { a, slot, regs } = await checks(
    input.assessmentId,
    input.startsAt,
    input.venue,
    input.capacity ?? null,
  );
  const row = await prisma.$transaction(async (tx) => {
    const r = await tx.examScheduleSlot.create({
      data: {
        assessmentId: input.assessmentId,
        startsAt: slot.startsAt,
        endsAt: slot.endsAt,
        venue: input.venue.trim(),
        section: input.section?.trim() || null,
        capacity: input.capacity ?? null,
        createdById: actorId,
      },
    });
    await tx.assessment.update({
      where: { id: input.assessmentId },
      data: { scheduledAt: slot.startsAt },
    });
    await tx.examScheduleChange.create({
      data: {
        assessmentId: input.assessmentId,
        toStartsAt: slot.startsAt,
        toVenue: input.venue.trim(),
        reason: "Scheduled",
        changedById: actorId,
      },
    });
    return r;
  });
  await tellCandidates(
    regs.map((r) => r.studentId),
    `Exam scheduled: ${a.title}`,
    `${slot.startsAt.toISOString().slice(0, 16).replace("T", " ")} at ${input.venue.trim()}.`,
  );
  await audit(actorId, "EXAM_SCHEDULED", "ExamScheduleSlot", row.id);
  return row;
}
export async function rescheduleExam(
  input: { assessmentId: string; startsAt: Date; venue: string; reason: string },
  actorId: string,
) {
  const cur = await prisma.examScheduleSlot.findUnique({
    where: { assessmentId: input.assessmentId },
  });
  if (!cur) return fail(404, "This exam is not scheduled yet.");
  const bad = rescheduleProblem({
    reason: input.reason,
    sameAsBefore:
      cur.startsAt.getTime() === input.startsAt.getTime() && cur.venue === input.venue.trim(),
    alreadyStarted: cur.startsAt.getTime() <= Date.now(),
  });
  if (bad) fail(409, bad);
  const { a, slot, regs } = await checks(
    input.assessmentId,
    input.startsAt,
    input.venue,
    cur.capacity,
  );
  const row = await prisma.$transaction(async (tx) => {
    const r = await tx.examScheduleSlot.update({
      where: { id: cur.id },
      data: {
        startsAt: slot.startsAt,
        endsAt: slot.endsAt,
        venue: input.venue.trim(),
        updatedAt: new Date(),
      },
    });
    await tx.assessment.update({
      where: { id: input.assessmentId },
      data: { scheduledAt: slot.startsAt },
    });
    await tx.examScheduleChange.create({
      data: {
        assessmentId: input.assessmentId,
        fromStartsAt: cur.startsAt,
        toStartsAt: slot.startsAt,
        fromVenue: cur.venue,
        toVenue: input.venue.trim(),
        reason: input.reason.trim(),
        changedById: actorId,
      },
    });
    return r;
  });
  await tellCandidates(
    regs.map((r) => r.studentId),
    `Exam moved: ${a.title}`,
    `Now ${slot.startsAt.toISOString().slice(0, 16).replace("T", " ")} at ${input.venue.trim()}. Reason: ${input.reason.trim()}`,
  );
  await audit(actorId, "EXAM_RESCHEDULED", "ExamScheduleSlot", row.id);
  return row;
}
export async function cancelSchedule(assessmentId: string, reason: string, actorId: string) {
  const cur = await prisma.examScheduleSlot.findUnique({ where: { assessmentId } });
  if (!cur || cur.status !== "scheduled")
    return fail(404, "There is no active schedule for this exam.");
  if ((reason ?? "").trim().length < 8) fail(400, "Give the reason (candidates are told).");
  await prisma.examScheduleSlot.update({
    where: { id: cur.id },
    data: { status: "cancelled", updatedAt: new Date() },
  });
  await prisma.examScheduleChange.create({
    data: {
      assessmentId,
      fromStartsAt: cur.startsAt,
      toStartsAt: cur.startsAt,
      fromVenue: cur.venue,
      toVenue: cur.venue,
      reason: `Cancelled: ${reason.trim()}`,
      changedById: actorId,
    },
  });
  const regs = await prisma.examRegistration.findMany({
    where: { assessmentId, status: "registered" },
    select: { studentId: true },
  });
  await tellCandidates(
    regs.map((r) => r.studentId),
    "Exam cancelled",
    reason.trim(),
  );
  await audit(actorId, "EXAM_SCHEDULE_CANCELLED", "ExamScheduleSlot", cur.id);
  return { ok: true };
}
async function tellCandidates(studentIds: string[], title: string, body: string) {
  const st = await prisma.student.findMany({
    where: { id: { in: studentIds } },
    select: { userId: true },
  });
  for (const s of st) await notify(s.userId, title, body);
}
export const listSchedule = (f: { from?: Date; to?: Date; venue?: string }) =>
  prisma.examScheduleSlot.findMany({
    where: {
      status: "scheduled",
      ...(f.from || f.to
        ? { startsAt: { ...(f.from ? { gte: f.from } : {}), ...(f.to ? { lte: f.to } : {}) } }
        : {}),
      ...(f.venue ? { venue: f.venue } : {}),
    },
    orderBy: { startsAt: "asc" },
    take: 500,
  });
export const scheduleHistory = (assessmentId: string) =>
  prisma.examScheduleChange.findMany({
    where: { assessmentId },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
