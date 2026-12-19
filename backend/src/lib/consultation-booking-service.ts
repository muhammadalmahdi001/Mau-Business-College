// A34 TRN038 — consultation booking: trainers publish slots (no overlaps, 10–120 min, up to 60 days ahead); learners book a slot with a trainer who teaches them (one booking per slot, no double-booking themselves, 2 h notice, cancel 4 h ahead); both sides are notified and the trainer calendar (TRN040) shows booked slots.
import { prisma } from "./prisma.js";
import { bookingProblem, cancelProblem, slotProblem } from "./a34-trn-rules.js";
import { audit, fail, notify } from "./a34-kit.js";

type Actor = { id: string; role: string };
export async function publishSlot(
  input: { startsAt: Date; endsAt: Date; mode: string; location?: string | null },
  actor: Actor,
) {
  if (actor.role !== "TRAINER") fail(403, "Only trainers publish consultation slots.");
  const existing = await prisma.consultationSlot.findMany({
    where: {
      trainerUserId: actor.id,
      status: { in: ["open", "booked"] },
      endsAt: { gt: new Date() },
    },
    select: { startsAt: true, endsAt: true },
  });
  const bad = slotProblem({
    startsAt: input.startsAt,
    endsAt: input.endsAt,
    now: new Date(),
    mode: input.mode,
    location: input.location ?? null,
    existing,
  });
  if (bad) fail(400, bad);
  const row = await prisma.consultationSlot.create({
    data: {
      trainerUserId: actor.id,
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      mode: input.mode,
      location: input.location?.trim() || null,
    },
  });
  await audit(actor.id, "CONSULTATION_SLOT_PUBLISHED", "ConsultationSlot", row.id);
  return row;
}
export async function withdrawSlot(slotId: string, actor: Actor) {
  const s = await prisma.consultationSlot.findUnique({ where: { id: slotId } });
  if (!s || s.trainerUserId !== actor.id) return fail(404, "Slot not found.");
  if (s.status === "cancelled") fail(409, "Already withdrawn.");
  const bookings = await prisma.consultationBooking.findMany({
    where: { slotId, status: "booked" },
  });
  await prisma.$transaction([
    prisma.consultationSlot.update({ where: { id: slotId }, data: { status: "cancelled" } }),
    prisma.consultationBooking.updateMany({
      where: { slotId, status: "booked" },
      data: { status: "cancelled", cancelledAt: new Date(), cancelledById: actor.id },
    }),
  ]);
  for (const b of bookings)
    await notify(
      b.studentUserId,
      "Consultation cancelled",
      `Your trainer withdrew the slot on ${s.startsAt.toISOString().slice(0, 16).replace("T", " ")}.`,
    );
  await audit(actor.id, "CONSULTATION_SLOT_WITHDRAWN", "ConsultationSlot", slotId, {
    cancelledBookings: bookings.length,
  });
  return { withdrawn: true, cancelledBookings: bookings.length };
}
async function teachesStudent(trainerUserId: string, studentUserId: string): Promise<boolean> {
  const t = await prisma.trainer.findUnique({
    where: { userId: trainerUserId },
    select: { id: true },
  });
  if (!t) return false;
  const st = await prisma.student.findUnique({
    where: { userId: studentUserId },
    select: { id: true },
  });
  if (!st) return false;
  const courses = await prisma.course.findMany({
    where: { OR: [{ trainerId: t.id }, { coTrainers: { some: { trainerId: t.id } } }] },
    select: { unitId: true },
    take: 300,
  });
  return !!(await prisma.enrollment.findFirst({
    where: {
      studentId: st.id,
      unitId: { in: courses.map((c) => c.unitId) },
      status: { in: ["in_progress", "completed"] },
    },
    select: { id: true },
  }));
}
export async function bookSlot(slotId: string, topic: string, actor: Actor) {
  if (actor.role !== "STUDENT") fail(403, "Only learners book consultations.");
  const slot = await prisma.consultationSlot.findUnique({ where: { id: slotId } });
  if (!slot) return fail(404, "Slot not found.");
  const mine = await prisma.consultationBooking.findMany({
    where: { studentUserId: actor.id, status: "booked" },
    select: { slotId: true },
  });
  const mySlots = await prisma.consultationSlot.findMany({
    where: { id: { in: mine.map((m) => m.slotId) }, endsAt: { gt: new Date() } },
    select: { startsAt: true, endsAt: true },
  });
  const bad = bookingProblem({
    slot,
    now: new Date(),
    slotTaken: !!(await prisma.consultationBooking.findFirst({
      where: { slotId, status: "booked" },
      select: { id: true },
    })),
    topic,
    studentBookings: mySlots,
    slotWindow: slot,
    enrolledWithTrainer: await teachesStudent(slot.trainerUserId, actor.id),
  });
  if (bad) fail(409, bad);
  const row = await prisma.$transaction(async (tx) => {
    const claimed = await tx.consultationSlot.updateMany({
      where: { id: slotId, status: "open" },
      data: { status: "booked" },
    });
    if (claimed.count !== 1)
      throw Object.assign(new Error("That slot has just been booked."), { status: 409 });
    return tx.consultationBooking.create({
      data: { slotId, studentUserId: actor.id, topic: topic.trim() },
    });
  });
  await notify(slot.trainerUserId, "Consultation booked", topic.trim().slice(0, 120));
  await audit(actor.id, "CONSULTATION_BOOKED", "ConsultationBooking", row.id, { slotId });
  return row;
}
export async function cancelBooking(bookingId: string, actor: Actor) {
  const b = await prisma.consultationBooking.findUnique({ where: { id: bookingId } });
  if (!b || b.status !== "booked") return fail(404, "Booking not found.");
  const slot = await prisma.consultationSlot.findUnique({ where: { id: b.slotId } });
  if (!slot) return fail(404, "Slot not found.");
  const byStudent = b.studentUserId === actor.id;
  if (!byStudent && slot.trainerUserId !== actor.id) fail(403, "That isn't your booking.");
  const bad = cancelProblem(slot.startsAt, new Date(), byStudent);
  if (bad) fail(409, bad);
  await prisma.$transaction([
    prisma.consultationBooking.update({
      where: { id: b.id },
      data: { status: "cancelled", cancelledAt: new Date(), cancelledById: actor.id },
    }),
    prisma.consultationSlot.update({
      where: { id: slot.id },
      data: { status: slot.startsAt > new Date() ? "open" : "cancelled" },
    }),
  ]);
  await notify(
    byStudent ? slot.trainerUserId : b.studentUserId,
    "Consultation cancelled",
    slot.startsAt.toISOString().slice(0, 16).replace("T", " "),
  );
  await audit(actor.id, "CONSULTATION_CANCELLED", "ConsultationBooking", b.id);
  return { cancelled: true };
}
export async function openSlotsForStudent(actor: Actor) {
  const st = await prisma.student.findUnique({ where: { userId: actor.id }, select: { id: true } });
  if (!st) return [];
  const units = (
    await prisma.enrollment.findMany({
      where: { studentId: st.id, status: "in_progress" },
      select: { unitId: true },
    })
  ).map((e) => e.unitId);
  const courses = await prisma.course.findMany({
    where: { unitId: { in: units } },
    select: {
      trainer: { select: { userId: true } },
      coTrainers: { select: { trainer: { select: { userId: true } } } },
    },
    take: 300,
  });
  const trainerIds = [
    ...new Set(
      courses
        .flatMap((c) => [c.trainer?.userId, ...c.coTrainers.map((x) => x.trainer.userId)])
        .filter((x): x is string => !!x),
    ),
  ];
  return prisma.consultationSlot.findMany({
    where: {
      trainerUserId: { in: trainerIds },
      status: "open",
      startsAt: { gt: new Date(Date.now() + 2 * 3_600_000) },
    },
    orderBy: { startsAt: "asc" },
    take: 100,
  });
}
export const mySlots = (actor: Actor) =>
  prisma.consultationSlot.findMany({
    where: { trainerUserId: actor.id, endsAt: { gt: new Date() } },
    orderBy: { startsAt: "asc" },
    take: 200,
  });
export const myBookings = (actor: Actor) =>
  prisma.consultationBooking.findMany({
    where: { studentUserId: actor.id },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
