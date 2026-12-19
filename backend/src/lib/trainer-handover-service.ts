// A34 TRN046 — substitute-trainer handover: the lead hands a course to another trainer for a period with a handover note; during that period course-access.canTeachCourse treats the cover as a teacher of the course; the cover ends automatically (hourly sweep) or when the lead ends it.
import { prisma } from "./prisma.js";
import { handoverProblem, handoverShouldEnd } from "./a34-trn-rules.js";
import { audit, fail, notify, trainerOf } from "./a34-kit.js";

type Actor = { id: string; role: string };
export async function createHandover(
  courseId: string,
  input: { toUserId: string; startsAt: Date; endsAt: Date; note: string },
  actor: Actor,
) {
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: { id: true, title: true, trainer: { select: { userId: true } } },
  });
  if (!course) return fail(404, "Course not found.");
  const leadUserId = course.trainer?.userId ?? null;
  const fromIsLead =
    leadUserId === actor.id ||
    actor.role === "SUPER_ADMIN" ||
    ["PRINCIPAL", "DEPARTMENT_HEAD"].includes(actor.role);
  const to = await prisma.user.findUnique({
    where: { id: input.toUserId },
    select: { id: true, role: true, isActive: true },
  });
  const toTrainer = to ? await trainerOf(to.id) : null;
  const overlapping = !!(await prisma.trainerHandover.findFirst({
    where: {
      courseId,
      toUserId: input.toUserId,
      status: "scheduled",
      startsAt: { lt: input.endsAt },
      endsAt: { gt: input.startsAt },
    },
    select: { id: true },
  }));
  const bad = handoverProblem({
    fromUserId: leadUserId ?? actor.id,
    toUserId: input.toUserId,
    startsAt: input.startsAt,
    endsAt: input.endsAt,
    note: input.note,
    now: new Date(),
    coverIsTrainer: !!to && to.isActive && to.role === "TRAINER" && !!toTrainer,
    overlapping,
    fromIsLead,
  });
  if (bad) fail(409, bad);
  const row = await prisma.trainerHandover.create({
    data: {
      courseId,
      fromUserId: leadUserId ?? actor.id,
      toUserId: input.toUserId,
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      note: input.note.trim(),
      createdById: actor.id,
    },
  });
  await notify(
    input.toUserId,
    `You are covering: ${course.title}`,
    `From ${input.startsAt.toISOString().slice(0, 10)} to ${input.endsAt.toISOString().slice(0, 10)}. Read the handover note.`,
  );
  await audit(actor.id, "TRAINER_HANDOVER_CREATED", "TrainerHandover", row.id, {
    courseId,
    toUserId: input.toUserId,
  });
  return row;
}
export async function endHandover(id: string, actor: Actor) {
  const h = await prisma.trainerHandover.findUnique({ where: { id } });
  if (!h || h.status !== "scheduled") return fail(404, "Active handover not found.");
  if (
    ![h.fromUserId, h.createdById].includes(actor.id) &&
    !["SUPER_ADMIN", "PRINCIPAL", "DEPARTMENT_HEAD"].includes(actor.role)
  )
    fail(403, "Only the lead or an administrator can end a handover.");
  const row = await prisma.trainerHandover.update({
    where: { id },
    data: { status: "ended", endedAt: new Date() },
  });
  await notify(h.toUserId, "Cover ended", "Your cover for the course has ended.");
  await audit(actor.id, "TRAINER_HANDOVER_ENDED", "TrainerHandover", id);
  return row;
}
export async function handoversFor(courseId: string, actor: Actor) {
  const c = await prisma.course.findUnique({
    where: { id: courseId },
    select: { trainer: { select: { userId: true } } },
  });
  if (!c) return fail(404, "Course not found.");
  const rows = await prisma.trainerHandover.findMany({
    where: { courseId },
    orderBy: { startsAt: "desc" },
    take: 30,
  });
  return rows.filter(
    (r) =>
      r.toUserId === actor.id ||
      r.fromUserId === actor.id ||
      c.trainer?.userId === actor.id ||
      ["SUPER_ADMIN", "PRINCIPAL", "DEPARTMENT_HEAD", "QA_OFFICER"].includes(actor.role),
  );
}
export const myCover = (actor: Actor) =>
  prisma.trainerHandover.findMany({
    where: { toUserId: actor.id, status: "scheduled", endsAt: { gt: new Date() } },
    orderBy: { startsAt: "asc" },
    take: 20,
  });
/** Hourly: closes covers whose period is over and tells both trainers. */
export async function sweepHandovers(now = new Date()) {
  const due = (
    await prisma.trainerHandover.findMany({
      where: { status: "scheduled", endsAt: { lte: now } },
      take: 500,
    })
  ).filter((h) => handoverShouldEnd(h, now));
  for (const h of due) {
    await prisma.trainerHandover.update({
      where: { id: h.id },
      data: { status: "ended", endedAt: now },
    });
    await notify(
      h.fromUserId,
      "Cover period over",
      "Your substitute's cover has ended; the course is yours again.",
    );
    await notify(h.toUserId, "Cover ended", "Your cover period is over.");
  }
  return { ended: due.length };
}
let timer: NodeJS.Timeout | null = null;
export function startHandoverSweep(): boolean {
  if (timer || process.env.HANDOVER_SWEEP_ENABLED === "false") return false;
  timer = setInterval(
    () => void sweepHandovers().catch((e) => console.error("[handover-sweep]", e)),
    3_600_000,
  );
  timer.unref?.();
  return true;
}
export function stopHandoverSweep() {
  if (timer) clearInterval(timer);
  timer = null;
}
