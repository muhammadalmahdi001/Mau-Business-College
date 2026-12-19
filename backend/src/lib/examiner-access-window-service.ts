// A35 EXT003 — time-limited examiner access: shows the examiner (and the office) exactly when access starts and ends and why it would be refused right now, and lets the office extend an appointment — at most twice, 180 days each, with a stated reason — instead of creating a new one.
import { prisma } from "./prisma.js";
import { daysLeft, extensionProblem, MAX_EXTENSIONS } from "./a35-ext-rules.js";
import { mayManageExaminers } from "./examiner-rules.js";
import { gateFor } from "./examiner-access-gate.js";
import { audit, fail, notify } from "./a35-kit.js";

type Actor = { id: string; role: string };
export async function myAccessWindows(actor: Actor) {
  if (actor.role !== "EXTERNAL_EXAMINER")
    fail(403, "Only external examiners have an access window.");
  const rows = await prisma.examinerAssignment.findMany({
    where: { examinerUserId: actor.id, status: { in: ["invited", "active"] } },
    orderBy: { validTo: "asc" },
    take: 50,
  });
  const now = new Date();
  const metas = await prisma.examinerAppointmentMeta.findMany({
    where: { assignmentId: { in: rows.map((r) => r.id) } },
  });
  const m = new Map(metas.map((x) => [x.assignmentId, x]));
  return Promise.all(
    rows.map(async (r) => {
      const gate = await gateFor(r, actor.id, r.courseId, now);
      return {
        id: r.id,
        status: r.status,
        validFrom: r.validFrom,
        validTo: r.validTo,
        daysLeft: daysLeft(r.validTo, now),
        accessNow: gate.allowed,
        why: gate.reason,
        extensionsUsed: m.get(r.id)?.extendedCount ?? 0,
      };
    }),
  );
}
export async function extendAppointment(
  actor: Actor,
  assignmentId: string,
  newTo: Date,
  reason: string,
) {
  if (!mayManageExaminers(actor.role))
    fail(403, "Only the examination office can extend an appointment.");
  if (reason.trim().length < 10)
    fail(400, "Give a reason for the extension (at least 10 characters).");
  const a = await prisma.examinerAssignment.findUnique({ where: { id: assignmentId } });
  if (!a) return fail(404, "Appointment not found.");
  const meta = await prisma.examinerAppointmentMeta.findUnique({ where: { assignmentId } });
  const bad = extensionProblem(a, newTo, meta?.extendedCount ?? 0, new Date());
  if (bad) fail(409, bad);
  const overlap = await prisma.examinerAssignment.findFirst({
    where: {
      id: { not: a.id },
      examinerUserId: a.examinerUserId,
      status: { in: ["invited", "active"] },
      validFrom: { lte: newTo },
      validTo: { gte: a.validTo },
      ...(a.courseId ? { courseId: a.courseId } : { programmeId: a.programmeId }),
    },
    select: { id: true },
  });
  if (overlap) fail(409, "Another appointment for the same scope would overlap.");
  const row = await prisma.examinerAssignment.update({
    where: { id: a.id },
    data: { validTo: newTo },
  });
  await prisma.examinerAppointmentMeta.upsert({
    where: { assignmentId },
    create: { assignmentId, extendedCount: 1 },
    update: { extendedCount: { increment: 1 }, expiryWarnedAt: null, expiredAt: null },
  });
  await audit(actor.id, "EXAMINER_APPOINTMENT_EXTENDED", "ExaminerAssignment", assignmentId, {
    from: a.validTo,
    to: newTo,
    reason,
    left: MAX_EXTENSIONS - (meta?.extendedCount ?? 0) - 1,
  });
  await notify(
    a.examinerUserId,
    "Your appointment has been extended",
    `It now runs until ${newTo.toISOString().slice(0, 10)}.`,
  );
  return row;
}
