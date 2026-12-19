// A24 (LIVE026, LIVE027, CAL009, SUP032) — students book consultations in a trainer's published office hours.
import { prisma } from "./prisma.js";
import { trainersForStudent } from "./trainer-student-comms-db.js";
import {
  bookingProblem,
  cancelProblem,
  openStarts,
  outcomeProblem,
  type Slot,
} from "./office-hour-booking-rules.js";

export class BookingError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
type Actor = { id: string; role: string };

const tell = (userId: string, title: string, body: string) =>
  prisma.notification
    .create({
      data: { userId, channel: "in_app", title: title.slice(0, 120), body, sentAt: new Date() },
    })
    .catch(() => undefined);
const when = (d: Date) => d.toUTCString();

async function studentOf(userId: string) {
  const s = await prisma.student.findUnique({
    where: { userId },
    select: { id: true, fullName: true },
  });
  if (!s) throw new BookingError("No student record for this account.", 404);
  return s;
}

/** The open times a student can book with one of their own trainers, with the join link. */
export async function availability(actor: Actor, trainerUserId: string) {
  const student = await studentOf(actor.id);
  const mine = await trainersForStudent(student.id);
  if (!mine.some((t) => t.userId === trainerUserId))
    throw new BookingError("You can only book trainers who teach one of your courses.", 403);
  const now = new Date();
  const [slots, taken] = await Promise.all([
    prisma.officeHourSlot.findMany({ where: { trainerId: trainerUserId, active: true } }),
    prisma.officeHourBooking.findMany({
      where: { trainerUserId, status: "booked", startsAt: { gte: now } },
      select: { startsAt: true },
    }),
  ]);
  return openStarts(
    slots as Slot[],
    now,
    taken.map((t) => t.startsAt),
  ).slice(0, 60);
}

export async function bookConsultation(
  actor: Actor,
  input: { slotId: string; startsAt: string; topic: string },
) {
  const student = await studentOf(actor.id);
  const slot = await prisma.officeHourSlot.findUnique({ where: { id: input.slotId } });
  const startsAt = new Date(input.startsAt);
  const now = new Date();
  const trainers = slot ? await trainersForStudent(student.id) : [];
  const [taken, active] = slot
    ? await Promise.all([
        prisma.officeHourBooking.findMany({
          where: { trainerUserId: slot.trainerId, status: "booked", startsAt: { gte: now } },
          select: { startsAt: true },
        }),
        prisma.officeHourBooking.count({
          where: {
            trainerUserId: slot.trainerId,
            studentId: student.id,
            status: "booked",
            startsAt: { gte: now },
          },
        }),
      ])
    : [[], 0];
  const problem = bookingProblem({
    slot: slot as Slot | null,
    startsAt,
    now,
    takenStarts: taken.map((t) => t.startsAt),
    studentActiveWithTrainer: active,
    topic: input.topic,
    trainerIsStudentsTrainer: !!slot && trainers.some((t) => t.userId === slot.trainerId),
  });
  if (problem) throw new BookingError(problem, 409);
  let booking;
  try {
    booking = await prisma.officeHourBooking.create({
      data: {
        slotId: slot!.id,
        trainerUserId: slot!.trainerId,
        studentId: student.id,
        startsAt,
        endsAt: new Date(startsAt.getTime() + 20 * 60_000),
        topic: input.topic.trim(),
      },
    });
  } catch (err) {
    if ((err as { code?: string }).code === "P2002")
      throw new BookingError("Someone else just booked that time. Pick another.", 409); // partial unique index
    throw err;
  }
  await tell(
    slot!.trainerId,
    "New consultation booked",
    `${student.fullName} booked ${when(startsAt)}: ${booking.topic}`,
  );
  return { ...booking, link: slot!.link };
}

export async function myBookings(actor: Actor) {
  const student = await studentOf(actor.id);
  const rows = await prisma.officeHourBooking.findMany({
    where: { studentId: student.id },
    orderBy: { startsAt: "desc" },
    take: 50,
  });
  const slots = await prisma.officeHourSlot.findMany({
    where: { id: { in: rows.map((r) => r.slotId) } },
    select: { id: true, link: true },
  });
  // User has no name column; the trainer's name is on Trainer (keyed by userId).
  const trainers = await prisma.trainer.findMany({
    where: { userId: { in: [...new Set(rows.map((r) => r.trainerUserId))] } },
    select: { userId: true, fullName: true },
  });
  return rows.map((r) => ({
    ...r,
    link: r.status === "booked" ? (slots.find((s) => s.id === r.slotId)?.link ?? null) : null,
    trainerName: trainers.find((t) => t.userId === r.trainerUserId)?.fullName ?? "Trainer",
  }));
}

/** Trainer's own diary: upcoming bookings first. Student fields narrowed to name and card id. */
export async function trainerBookings(actor: Actor) {
  const rows = await prisma.officeHourBooking.findMany({
    where: { trainerUserId: actor.id },
    orderBy: { startsAt: "desc" },
    take: 100,
  });
  const students = await prisma.student.findMany({
    where: { id: { in: [...new Set(rows.map((r) => r.studentId))] } },
    select: { id: true, fullName: true, cardId: true },
  });
  return rows.map((r) => ({ ...r, student: students.find((s) => s.id === r.studentId) ?? null }));
}

export async function cancelBooking(actor: Actor, id: string) {
  const b = await prisma.officeHourBooking.findUnique({ where: { id } });
  if (!b) throw new BookingError("Booking not found.", 404);
  const student = actor.role === "STUDENT" ? await studentOf(actor.id) : null;
  const isStudent = !!student && student.id === b.studentId;
  const isTrainer = b.trainerUserId === actor.id || actor.role === "SUPER_ADMIN";
  if (!isStudent && !isTrainer) throw new BookingError("Booking not found.", 404); // do not reveal other people's bookings
  const problem = cancelProblem({
    status: b.status,
    startsAt: b.startsAt,
    now: new Date(),
    by: isStudent ? "student" : "trainer",
  });
  if (problem) throw new BookingError(problem, 409);
  const updated = await prisma.officeHourBooking.update({
    where: { id },
    data: { status: "cancelled", cancelledById: actor.id, cancelledAt: new Date() },
  });
  if (isStudent)
    await tell(
      b.trainerUserId,
      "Consultation cancelled",
      `The student cancelled the booking for ${when(b.startsAt)}.`,
    );
  else {
    const owner = await prisma.student.findUnique({
      where: { id: b.studentId },
      select: { userId: true },
    });
    if (owner)
      await tell(
        owner.userId,
        "Consultation cancelled",
        `Your trainer cancelled the consultation planned for ${when(b.startsAt)}. Please book another time.`,
      );
  }
  return updated;
}

export async function recordOutcome(actor: Actor, id: string, to: string) {
  const b = await prisma.officeHourBooking.findUnique({ where: { id } });
  if (!b || (b.trainerUserId !== actor.id && actor.role !== "SUPER_ADMIN"))
    throw new BookingError("Booking not found.", 404);
  const problem = outcomeProblem({ status: b.status, to, startsAt: b.startsAt, now: new Date() });
  if (problem) throw new BookingError(problem, 409);
  return prisma.officeHourBooking.update({ where: { id }, data: { status: to } });
}
